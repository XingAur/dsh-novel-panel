/**
 * Host half of the Novel Writing Workbench (`dsh-novel-panel`).
 *
 * Primary transport: connection.fetch.register('/api/novel') so the plugin
 * works seamlessly across both DeepSeek Harness Desktop (Electron IPC carrier)
 * and Web (`dsh web`) without cookie/origin friction.
 *
 * Secondary transport: optional same-origin HTTP routes under `/api/novel/*`
 * when `webServer` is available.
 */
import { createWriter, packOptions } from './host/writer.ts'
import { loadCover, storeCover } from './host/covers.ts'
import { serialize } from './host/files.ts'
import { recycleChapter, revision, versionAction } from './host/versions.ts'
import { atChapter, recordState, tagThread } from './shared/continuity.ts'
import { writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
// Only the public Cordis services used by this overlay.
interface Context {
  connection: { requestRejection(req: IncomingMessage): number | undefined }
  get(name: string): unknown
  effect(fn: () => () => void | Promise<void>, label: string): unknown
  logger: { info(message: string): void; error(message: string): void }
}
import {
  BOOK_STATUSES,
  CHAPTER_STATUSES,
  assertSafeId,
  buildContextPack,
  chapterFileOf,
  createBook,
  deleteBook,
  detectEntitiesInText,
  exportBook,
  importTxtIntoBook,
  makeId,
  normalizeCharacter,
  normalizeThread,
  normalizeTimeline,
  normalizeWorld,
  nowIso,
  readBookBundle,
  readChapterContent,
  readLibrary,
  resolveDataDir,
  sanitizeStatus,
  saveChapterContent,
  seedDemoBook,
  shanghaiDate,
  writeBible,
  writeBookData,
  writeLibrary,
  writeThreads,
} from './host/storage.ts'
import type { ChapterMeta } from './shared/types.ts'

export const name = 'dsh-novel-panel'
export const inject = ['connection']

const MAX_BODY_BYTES = 10 * 1024 * 1024

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')
const rawStr = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown, fallback = 0): number => {
  const n = typeof v === 'number' ? v : Number(v)
  return Number.isFinite(n) ? n : fallback
}
const asObj = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {}

/* ------------------------------------------------------------ core dispatch */

const standaloneWriter = createWriter(() => undefined)
export async function dispatchNovelAction(endpoint: string, rawPayload: unknown): Promise<unknown> {
  if (endpoint.startsWith('writer.')) return standaloneWriter.call(endpoint, asObj(rawPayload))
  const run = () => dispatch(endpoint, asObj(rawPayload))
  return endpoint === 'search' ? run() : serialize(run)
}

async function dispatch(endpoint: string, body: Record<string, unknown>): Promise<unknown> {
  if (/^(trash|history|suggestion)\.|^search$/.test(endpoint))
    return versionAction(endpoint, str(body.bookId), str(body.chapterId), str(body.key), body.content)

  if (endpoint === 'library') {
    const library = await readLibrary()
    return {
      dataDir: resolveDataDir(),
      today: shanghaiDate(),
      todayWords: library.dailyWords[shanghaiDate()] ?? 0,
      library,
    }
  }

  if (endpoint === 'books') {
    const action = str(body.action)
    if (action === 'create') {
      const { book, library } = await createBook({
        title: str(body.title),
        genre: str(body.genre),
        blurb: rawStr(body.blurb),
        targetWords: num(body.targetWords, 500_000),
        styleGuide: rawStr(body.styleGuide),
      })
      return { ok: true, book, library }
    }
    if (action === 'seed-demo') {
      const { book, library } = await seedDemoBook()
      return { ok: true, book, library }
    }
    if (action === 'delete') {
      const bookId = assertSafeId(str(body.bookId), 'bookId')
      const library = await deleteBook(bookId)
      return { ok: true, library }
    }
    if (action === 'set-active') {
      const bookId = assertSafeId(str(body.bookId), 'bookId')
      const library = await readLibrary()
      if (!library.books.some((b) => b.id === bookId)) throw new Error('book not found')
      library.activeBookId = bookId
      await writeLibrary(library)
      return { ok: true, library }
    }
    if (action === 'set-daily-goal') {
      const goal = Math.max(100, Math.floor(num(body.dailyGoal, 3000)))
      const library = await readLibrary()
      library.dailyGoal = goal
      await writeLibrary(library)
      return { ok: true, library }
    }
    throw new Error(`invalid books action: ${action}`)
  }

  if (endpoint === 'book.get') {
    const bookId = assertSafeId(str(body.bookId || body.id), 'bookId')
    return await readBookBundle(bookId)
  }

  if (endpoint === 'cover.get') {
    const { book } = await readBookBundle(assertSafeId(str(body.bookId), 'bookId'))
    return await loadCover(book)
  }
  if (endpoint === 'book.mutate') {
    const bookId = assertSafeId(str(body.bookId), 'bookId')
    const action = str(body.action)
    await readLibrary()
    const { book } = await readBookBundle(bookId)

    if (action === 'update-identity') {
      const base = asObj(body.base)
      if (book.title !== base.title || book.cover !== base.cover)
        throw new Error('书名或封面已变更，请同步后重新编辑')
      if (!str(body.title)) throw new Error('书名不能为空')
      book.title = str(body.title)
      if (body.cover !== undefined) await storeCover(book, body.cover)
      await writeBookData(book)
      return { ok: true, book }
    }

    if (action === 'update-meta') {
      const base = asObj(body.base)
      if (
        body.base &&
        (['title', 'genre', 'status', 'targetWords', 'blurb', 'styleGuide'] as const).some(
          (field) => book[field] !== base[field],
        )
      )
        throw new Error('作品设置已被修改，请保留修改并重新同步')
      if (str(body.title) !== '') book.title = str(body.title)
      if (typeof body.genre === 'string') book.genre = body.genre.trim()
      if (typeof body.blurb === 'string') book.blurb = body.blurb.trim()
      if (typeof body.styleGuide === 'string') book.styleGuide = body.styleGuide
      if (body.status !== undefined) book.status = sanitizeStatus(body.status, BOOK_STATUSES, book.status)
      if (body.targetWords !== undefined) {
        const tw = Math.floor(num(body.targetWords, book.targetWords))
        if (tw > 0) book.targetWords = tw
      }
      await writeBookData(book)
      return { ok: true, book }
    }

    if (action === 'add-volume') {
      const title = str(body.title) || `第${book.volumes.length + 1}卷`
      const vol = { id: makeId('vol'), title, summary: rawStr(body.summary).trim() }
      book.volumes.push(vol)
      await writeBookData(book)
      return { ok: true, volume: vol, book }
    }

    if (action === 'update-volume') {
      const volId = str(body.volumeId)
      const vol = book.volumes.find((v) => v.id === volId)
      if (!vol) throw new Error('volume not found')
      if (body.base && asObj(body.base).title !== vol.title) throw new Error('卷名已变更，请同步后再试')
      if (body.title !== undefined && !str(body.title)) throw new Error('卷名不能为空')
      if (str(body.title) !== '') vol.title = str(body.title)
      if (typeof body.summary === 'string') vol.summary = body.summary.trim()
      await writeBookData(book)
      return { ok: true, book }
    }

    if (action === 'delete-volume') {
      const volId = str(body.volumeId)
      if (book.volumes.length <= 1) throw new Error('invalid: cannot delete last volume')
      const fallbackVol = book.volumes.find((v) => v.id !== volId)
      if (!fallbackVol) throw new Error('volume not found')
      book.volumes = book.volumes.filter((v) => v.id !== volId)
      for (const ch of book.chapters) {
        if (ch.volumeId === volId) ch.volumeId = fallbackVol.id
      }
      await writeBookData(book)
      return { ok: true, book }
    }

    if (action === 'add-chapter') {
      const volId = str(body.volumeId) || book.volumes[0]?.id
      if (!volId || !book.volumes.some((v) => v.id === volId)) {
        throw new Error('invalid volume')
      }
      const nextNum = book.chapters.length + 1
      const ch: ChapterMeta = {
        id: makeId('ch'),
        volumeId: volId,
        title: str(body.title) || `第${nextNum}章`,
        status: sanitizeStatus(body.status, CHAPTER_STATUSES, 'outline'),
        words: 0,
        goal: rawStr(body.goal).trim(),
        outline: rawStr(body.outline).trim(),
        hook: rawStr(body.hook).trim(),
        summary: '',
        characterIds: [],
        updatedAt: nowIso(),
      }
      book.chapters.push(ch)
      await writeFile(chapterFileOf(bookId, ch.id), '', { flag: 'wx' })
      await writeBookData(book)
      return { ok: true, chapter: ch, book }
    }

    if (action === 'delete-chapter') {
      const chapterId = assertSafeId(str(body.chapterId), 'chapterId')
      await recycleChapter(book, chapterId)
      return { ok: true, book }
    }

    if (action === 'move-chapter') {
      const chapterId = assertSafeId(str(body.chapterId), 'chapterId')
      const direction = str(body.direction)
      const idx = book.chapters.findIndex((c) => c.id === chapterId)
      if (idx < 0) throw new Error('chapter not found')
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1
      if (swapIdx >= 0 && swapIdx < book.chapters.length) {
        const tmp = book.chapters[idx]
        if (tmp.volumeId !== book.chapters[swapIdx].volumeId) {
          tmp.volumeId = book.chapters[swapIdx].volumeId
          await writeBookData(book)
          return { ok: true, book }
        }
        book.chapters[idx] = book.chapters[swapIdx]
        book.chapters[swapIdx] = tmp
        await writeBookData(book)
      }
      return { ok: true, book }
    }

    throw new Error(`invalid book action: ${action}`)
  }

  if (endpoint === 'chapter.get') {
    const bookId = assertSafeId(str(body.bookId || body.book), 'bookId')
    const chapterId = assertSafeId(str(body.chapterId || body.chapter), 'chapterId')
    const { book, bible, threads } = await readBookBundle(bookId)
    const chapter = book.chapters.find((c) => c.id === chapterId)
    if (!chapter) throw new Error('chapter not found')
    const content = await readChapterContent(bookId, chapterId)
    const scoped = atChapter(book, chapterId, bible, threads)
    const detected = detectEntitiesInText(content, chapter, scoped.bible, scoped.threads)
    return { chapter, content, detected, revision: revision(chapter, content) }
  }

  if (endpoint === 'chapter.save') {
    const bookId = assertSafeId(str(body.bookId), 'bookId')
    const chapterId = assertSafeId(str(body.chapterId), 'chapterId')
    if (typeof body.content !== 'string') throw new Error('invalid content')
    if (!str(body.revision)) throw new Error('revision required')
    const content = body.content
    const metaPatch =
      typeof body.meta === 'object' && body.meta !== null ? (body.meta as Record<string, unknown>) : undefined
    const result = await saveChapterContent(
      bookId,
      chapterId,
      content,
      str(body.revision),
      metaPatch
        ? {
            title: typeof metaPatch.title === 'string' ? metaPatch.title : undefined,
            status:
              metaPatch.status !== undefined
                ? sanitizeStatus(metaPatch.status, CHAPTER_STATUSES, 'draft')
                : undefined,
            goal: typeof metaPatch.goal === 'string' ? metaPatch.goal : undefined,
            outline: typeof metaPatch.outline === 'string' ? metaPatch.outline : undefined,
            hook: typeof metaPatch.hook === 'string' ? metaPatch.hook : undefined,
            summary: typeof metaPatch.summary === 'string' ? metaPatch.summary : undefined,
            characterIds: Array.isArray(metaPatch.characterIds)
              ? metaPatch.characterIds.map((v) => String(v))
              : undefined,
          }
        : undefined,
    )
    return { ok: true, ...result }
  }

  if (endpoint === 'bible') {
    const bookId = assertSafeId(str(body.bookId), 'bookId')
    const section = str(body.section)
    const action = str(body.action)
    const { book, bible } = await readBookBundle(bookId)
    if (body.base && JSON.stringify(body.base) !== JSON.stringify(bible))
      throw new Error('设定已变化，请保留编辑内容并同步')
    const item = asObj(body.item)
    const id = str(body.id) || str(item.id)

    if (section === 'characters') {
      if (action === 'delete') {
        bible.characters = bible.characters.filter((c) => c.id !== id)
      } else {
        const idx = bible.characters.findIndex((c) => c.id === id)
        const next = normalizeCharacter(item, idx >= 0 ? bible.characters[idx] : undefined)
        if (next.name === '') throw new Error('name is required')
        recordState(book, next, bible.characters[idx])
        if (idx >= 0) bible.characters[idx] = next
        else bible.characters.push(next)
      }
    } else if (section === 'world') {
      if (action === 'delete') {
        bible.world = bible.world.filter((w) => w.id !== id)
      } else {
        const idx = bible.world.findIndex((w) => w.id === id)
        const next = normalizeWorld(item, idx >= 0 ? bible.world[idx] : undefined)
        if (next.name === '') throw new Error('name is required')
        if (idx >= 0) bible.world[idx] = next
        else bible.world.push(next)
      }
    } else if (section === 'timeline') {
      if (action === 'delete') {
        bible.timeline = bible.timeline.filter((e) => e.id !== id)
      } else {
        const idx = bible.timeline.findIndex((e) => e.id === id)
        const next = normalizeTimeline(item, idx >= 0 ? bible.timeline[idx] : undefined)
        if (next.title === '') throw new Error('title is required')
        if (idx >= 0) bible.timeline[idx] = next
        else bible.timeline.push(next)
      }
    } else {
      throw new Error(`invalid section: ${section}`)
    }

    await writeBible(bookId, bible)
    return { ok: true, bible }
  }

  if (endpoint === 'threads') {
    const bookId = assertSafeId(str(body.bookId), 'bookId')
    const action = str(body.action)
    const { book, threads } = await readBookBundle(bookId)
    if (body.base && JSON.stringify(body.base) !== JSON.stringify(threads))
      throw new Error('伏笔已变化，请保留编辑内容并同步')
    const item = asObj(body.item)
    const id = str(body.id) || str(item.id)

    if (action === 'delete') {
      const next = threads.filter((t) => t.id !== id)
      await writeThreads(bookId, next)
      return { ok: true, threads: next }
    }

    const idx = threads.findIndex((t) => t.id === id)
    const nextItem = normalizeThread(item, idx >= 0 ? threads[idx] : undefined)
    tagThread(book, nextItem, threads[idx])
    if (nextItem.title === '') throw new Error('title is required')
    if (idx >= 0) threads[idx] = nextItem
    else threads.unshift(nextItem)
    await writeThreads(bookId, threads)
    return { ok: true, threads }
  }

  if (endpoint === 'context-pack') {
    const result = await buildContextPack(packOptions(body))
    return { ok: true, ...result }
  }

  if (endpoint === 'import-txt') {
    const bookId = assertSafeId(str(body.bookId), 'bookId')
    const rawText = rawStr(body.text)
    if (rawText.trim() === '') throw new Error('text is required')
    const result = await importTxtIntoBook(bookId, rawText, str(body.volumeId) || undefined)
    return { ok: true, ...result }
  }

  if (endpoint === 'export') {
    const bookId = assertSafeId(str(body.bookId || body.book), 'bookId')
    const format = str(body.format) === 'txt' ? 'txt' : 'md'
    return await exportBook(bookId, format)
  }

  throw new Error(`unknown endpoint: ${endpoint}`)
}

/* ------------------------------------------------------------ optional HTTP bridge */

function sendJson(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(value))
}

async function readHttpBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    const buf = chunk as Buffer
    total += buf.length
    if (total > MAX_BODY_BYTES) throw new Error('payload too large')
    chunks.push(buf)
  }
  const text = Buffer.concat(chunks).toString('utf8')
  if (text === '') return {}
  return asObj(JSON.parse(text))
}

function isSameOriginMutatingRequest(req: IncomingMessage): boolean {
  const secFetchSite = req.headers['sec-fetch-site']
  if (
    typeof secFetchSite === 'string' &&
    secFetchSite !== '' &&
    secFetchSite !== 'same-origin' &&
    secFetchSite !== 'none'
  ) {
    return false
  }
  const host = req.headers.host
  const origin = req.headers.origin
  if (typeof origin === 'string' && origin !== '' && typeof host === 'string' && host !== '') {
    try {
      if (new URL(origin).host !== host) return false
    } catch {
      return false
    }
  }
  return true
}

function mountOptionalHttpRoutes(ctx: Context): void {
  const webServer = ctx.get('webServer') as
    | {
        register: (route: {
          kind: 'exact'
          path: string
          handler: (req: IncomingMessage, res: ServerResponse) => unknown
        }) => () => void
      }
    | undefined
  if (!webServer) return

  const bind = (
    path: string,
    fn: (req: IncomingMessage, res: ServerResponse, url: URL) => Promise<void>,
  ): void => {
    ctx.effect(
      () =>
        webServer.register({
          kind: 'exact',
          path,
          handler: (req, res) => {
            const rejection = ctx.connection.requestRejection(req)
            if (rejection !== undefined) {
              res.writeHead(rejection, { 'cache-control': 'no-store' })
              res.end(rejection === 401 ? 'unauthorized' : 'forbidden')
              return
            }
            if (req.method !== 'GET' && req.method !== 'HEAD' && !isSameOriginMutatingRequest(req)) {
              res.writeHead(403, { 'cache-control': 'no-store' })
              res.end('cross-origin mutating request rejected')
              return
            }
            const url = new URL(req.url ?? path, 'http://127.0.0.1')
            return fn(req, res, url).catch((cause: unknown) => {
              const message = cause instanceof Error ? cause.message : String(cause)
              const status =
                message.startsWith('invalid') || message.includes('required')
                  ? 400
                  : message.includes('not found')
                    ? 404
                    : 500
              if (!res.headersSent) sendJson(res, status, { error: 'request_failed', message })
              else res.end()
            })
          },
        }),
      `dsh-novel-panel: http ${path}`,
    )
  }

  bind('/api/novel/library', async (req, res) => {
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'method' })
    sendJson(res, 200, await dispatchNovelAction('library', {}))
  })
  bind('/api/novel/books', async (req, res) => {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'method' })
    sendJson(res, 200, await dispatchNovelAction('books', await readHttpBody(req)))
  })
  bind('/api/novel/book', async (req, res, url) => {
    if (req.method === 'GET') {
      return sendJson(res, 200, await dispatchNovelAction('book.get', { id: url.searchParams.get('id') ?? '' }))
    }
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'method' })
    sendJson(res, 200, await dispatchNovelAction('book.mutate', await readHttpBody(req)))
  })
  bind('/api/novel/chapter', async (req, res, url) => {
    if (req.method === 'GET') {
      return sendJson(
        res,
        200,
        await dispatchNovelAction('chapter.get', {
          book: url.searchParams.get('book') ?? '',
          chapter: url.searchParams.get('chapter') ?? '',
        }),
      )
    }
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'method' })
    sendJson(res, 200, await dispatchNovelAction('chapter.save', await readHttpBody(req)))
  })
  bind('/api/novel/bible', async (req, res) => {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'method' })
    sendJson(res, 200, await dispatchNovelAction('bible', await readHttpBody(req)))
  })
  bind('/api/novel/threads', async (req, res) => {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'method' })
    sendJson(res, 200, await dispatchNovelAction('threads', await readHttpBody(req)))
  })
  bind('/api/novel/context-pack', async (req, res) => {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'method' })
    sendJson(res, 200, await dispatchNovelAction('context-pack', await readHttpBody(req)))
  })
  bind('/api/novel/import-txt', async (req, res) => {
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'method' })
    sendJson(res, 200, await dispatchNovelAction('import-txt', await readHttpBody(req)))
  })
  bind('/api/novel/export', async (req, res, url) => {
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'method' })
    const out = (await dispatchNovelAction('export', {
      book: url.searchParams.get('book') ?? '',
      format: url.searchParams.get('format') ?? 'md',
    })) as { filename: string; content: string }
    const encoded = encodeURIComponent(out.filename)
    res.writeHead(200, {
      'content-type': 'text/plain; charset=utf-8',
      'content-disposition': `attachment; filename*=UTF-8''${encoded}`,
      'cache-control': 'no-store',
    })
    res.end(out.content)
  })
}

export function apply(ctx: Context): void {
  // Primary transport-independent route on the shared `/api` channel.
  // Works identically in Electron Desktop (__DSH_TRANSPORT__ IPC) and Web.
  const connFetch = (
    ctx.connection as unknown as {
      fetch?: {
        register: (route: {
          path: string
          methods: readonly ('GET' | 'HEAD' | 'POST')[]
          requestBody: 'buffered' | 'streaming'
          fetch: (request: Request) => Promise<Response>
        }) => () => Promise<void> | void
      }
    }
  ).fetch

  if (connFetch) {
    const writer = createWriter((name) => ctx.get(name))
    ctx.effect(() => writer.dispose, 'dsh-novel-panel: stop writing jobs')
    ctx.effect(
      () =>
        connFetch.register({
          path: '/api/novel',
          methods: ['POST'],
          requestBody: 'buffered',
          fetch: async (request: Request) => {
            const envelope = asObj(await request.json().catch(() => ({})))
            const rpcId = typeof envelope.rpcId === 'string' ? envelope.rpcId : ''
            const inner = asObj(envelope.payload)
            const endpoint = str(inner.endpoint)
            try {
              const value = endpoint.startsWith('writer.')
                ? await writer.call(endpoint, asObj(inner.payload))
                : await dispatchNovelAction(endpoint, inner.payload)
              return Response.json({
                type: 'server-response',
                rpcId,
                result: { ok: true, value },
              })
            } catch (cause: unknown) {
              const message = cause instanceof Error ? cause.message : String(cause)
              ctx.logger.error(`dsh-novel-panel: /api/novel (${endpoint}): ${message}`)
              return Response.json({
                type: 'server-response',
                rpcId,
                result: {
                  ok: false,
                  error: { code: 'novel/error', message, details: {} },
                },
              })
            }
          },
        }),
      'dsh-novel-panel: fetch /api/novel',
    )
  }

  // Optional HTTP bridge for direct browser downloads / standalone web access.
  mountOptionalHttpRoutes(ctx)

  ctx.logger.info(`dsh-novel-panel host mounted (route: /api/novel, data: ${resolveDataDir()})`)
}
