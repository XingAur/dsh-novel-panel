import { mkdir, readdir, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { ChapterMeta, BookData } from '../shared/types.ts'
import { atomic, hash, missing, noLink, readJsonFile, readText, writeJsonAtomic } from './files.ts'
import {
  assertSafeId,
  bookDirOf,
  chapterFileOf,
  readBookBundle,
  readChapterContent,
  readLibrary,
  resolveDataDir,
  syncBookToLibrary,
  writeBookData,
} from './storage.ts'

export const revision = (chapter: ChapterMeta, content: string) => hash(JSON.stringify([chapter, content]))
type Snapshot = { chapter: ChapterMeta; content: string; index?: number; time: string }

async function names(dir: string) {
  await noLink(dir)
  try {
    return await readdir(dir)
  } catch (error) {
    if (missing(error)) return []
    throw error
  }
}

async function folder(bookId: string, kind: string, id?: string) {
  const base = join(bookDirOf(bookId), kind)
  await noLink(base)
  if (!id) return base
  const nested = join(base, assertSafeId(id, 'chapterId'))
  await noLink(nested)
  return nested
}

export async function archiveChapter(bookId: string, chapter: ChapterMeta, content: string, index?: number) {
  const deleted = index !== undefined
  const dir = deleted ? await folder(bookId, '.trash') : await folder(bookId, '.history', chapter.id)
  const key = deleted ? chapter.id : Date.now() + '-' + randomUUID()
  await writeJsonAtomic(join(dir, key + '.json'), { chapter, content, index, time: new Date().toISOString() })
  if (!deleted) {
    const old = (await names(dir))
      .filter((f) => /^\d{13}-[\da-f-]{36}\.json$/.test(f))
      .sort()
      .slice(0, -100)
    for (const f of old) await rm(join(dir, f), { force: true })
  }
}

export async function recycleChapter(book: BookData, id: string) {
  const index = book.chapters.findIndex((c) => c.id === id)
  if (index < 0) throw new Error('chapter not found')
  const chapter = book.chapters[index]
  const content = await readChapterContent(book.id, id)
  await archiveChapter(book.id, chapter, content, index)
  book.chapters.splice(index, 1)
  // Keep the original Markdown in the archive too, including any last external edit.
  const source = chapterFileOf(book.id, id)
  const dest = join(await folder(book.id, '.trash'), id + '.md')
  await rename(source, dest)
  try {
    await writeBookData(book)
  } catch (error) {
    await rename(dest, source)
    throw error
  }
}

export async function versionAction(
  endpoint: string,
  bookId: string,
  id: string,
  key: string,
  replacement?: unknown,
) {
  const bin = join(resolveDataDir(), '.trash')
  if (endpoint === 'trash.books') {
    const books = []
    for (const name of await names(bin)) {
      if (!/^[\w-]+$/.test(name)) continue
      await noLink(join(bin, name))
      const b = await readJsonFile<BookData>(join(bin, name, 'book.json'))
      if (b.id === name) books.push({ id: name, title: b.title })
    }
    return books
  }
  assertSafeId(bookId, 'bookId')
  if (endpoint === 'trash.restore-book') {
    await noLink(bin)
    const source = join(bin, bookId)
    await noLink(source)
    if (
      (await readLibrary()).books.some((b) => b.id === bookId) ||
      (await names(resolveDataDir())).some((n) => n.toLowerCase() === bookId.toLowerCase())
    )
      throw new Error('同名作品已存在')
    await rename(source, bookDirOf(bookId))
    try {
      const { book } = await readBookBundle(bookId)
      return await syncBookToLibrary(book)
    } catch (error) {
      await rename(bookDirOf(bookId), source)
      throw error
    }
  }
  const { book } = await readBookBundle(bookId)
  if (endpoint === 'trash.chapters') {
    const dir = await folder(bookId, '.trash')
    const result = []
    for (const f of await names(dir)) {
      if (!/^[\w-]+\.json$/.test(f)) continue
      const { chapter, time } = await readJsonFile<Snapshot>(join(dir, f))
      if (!book.chapters.some((c) => c.id === chapter.id))
        result.push({ id: chapter.id, title: chapter.title, time })
    }
    return result
  }
  if (endpoint === 'search') {
    const query = key.trim().toLowerCase()
    if (!query) return []
    const hits = []
    for (let offset = 0; offset < book.chapters.length && hits.length < 100; offset += 8) {
      const group = book.chapters.slice(offset, offset + 8)
      const bodies = await Promise.all(group.map((c) => readChapterContent(bookId, c.id)))
      for (const [i, c] of group.entries()) {
        const body = [c.title, c.outline, c.summary, bodies[i]].join('\n')
        const start = body.toLowerCase().indexOf(query)
        if (start >= 0)
          hits.push({
            id: c.id,
            title: c.title,
            excerpt: body.slice(Math.max(0, start - 28), start + query.length + 55),
          })
        if (hits.length === 100) break
      }
    }
    return hits
  }
  assertSafeId(id, 'chapterId')
  if (endpoint === 'trash.restore-chapter') {
    const dir = await folder(bookId, '.trash')
    const file = join(dir, id + '.json')
    const { chapter, index, content } = await readJsonFile<Snapshot>(file)
    if (typeof content !== 'string' || !chapter?.title) throw new Error('invalid 回收站快照')
    if (chapter.id !== id || book.chapters.some((c) => c.id === id)) throw new Error('invalid chapter')
    if (!book.volumes.some((v) => v.id === chapter.volumeId)) chapter.volumeId = book.volumes[0].id
    book.chapters.splice(index ?? book.chapters.length, 0, chapter)
    const path = chapterFileOf(bookId, id)
    if (
      (await names(join(bookDirOf(bookId), 'chapters'))).some(
        (n) => n.toLowerCase() === (id + '.md').toLowerCase(),
      )
    )
      throw new Error('同名正文已存在')
    const from = join(dir, id + '.md')
    await noLink(from)
    await rename(from, path)
    try {
      await writeBookData(book)
    } catch (error) {
      await rename(path, from)
      throw error
    }
    await rm(file)
    return book
  }
  if (!book.chapters.some((c) => c.id === id)) throw new Error('chapter not found')
  if (endpoint === 'history.list' || endpoint === 'history.get') {
    const dir = await folder(bookId, '.history', id)
    const entries = (await names(dir))
      .filter((f) => /^\d{13}-[\da-f-]{36}\.json$/.test(f))
      .sort()
      .reverse()
    if (endpoint === 'history.list')
      return entries.map((f) => ({ id: f.slice(0, -5), title: new Date(+f.slice(0, 13)).toLocaleString('zh-CN') }))
    if (!entries.includes(key + '.json')) throw new Error('version not found')
    return readJsonFile<Snapshot>(join(dir, key + '.json'))
  }
  const dir = await folder(bookId, 'suggestions')
  const file = join(dir, id + '.md')
  if (endpoint === 'suggestion.get' || endpoint === 'suggestion.save') {
    await mkdir(dir, { recursive: true })
    const content = await readText(file).catch((error) => {
      if (!missing(error)) throw error
      return null
    })
    const currentHash = content === null ? '' : hash(content)
    if (endpoint === 'suggestion.save') {
      if (typeof replacement !== 'string' || !replacement.trim() || replacement.length > 200000)
        throw new Error('候选稿不能为空或超过 20 万字符')
      if (currentHash !== key)
        throw new Error('候选稿已被其他窗口或 Agent 修改。请复制当前修改后重新打开，原文件未覆盖。')
      if (content !== replacement) {
        if (content !== null) await atomic(join(dir, id + '.' + randomUUID() + '.archived.md'), content)
        await atomic(file, replacement)
      }
      return { file, hash: hash(replacement) }
    }
    return { file, content, hash: currentHash }
  }
  if (endpoint === 'suggestion.discard') {
    if (hash(await readText(file)) !== key) throw new Error('候选稿已变化，请重新打开')
    await rename(file, join(dir, id + '.' + randomUUID() + '.archived.md'))
    return { ok: true }
  }
  throw new Error('invalid action')
}
