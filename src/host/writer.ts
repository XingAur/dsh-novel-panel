import { randomUUID } from 'node:crypto'
import { hash, serialize } from './files.ts'
import { assertSafeId, readChapterContent, readBookBundle, buildContextPack } from './storage.ts'
import { revision } from './versions.ts'
import {
  excerptActions,
  excerptLimit,
  excerptPrompt,
  excerptSystem,
  type ExcerptMode,
  writingPrompt,
  writingSystem,
  type WriterPlan,
  type WriterState,
} from '../shared/writing.ts'
import type { ContextPackOptions } from '../shared/types.ts'

type Selection = { provider: string; model: string; reasoningEffort?: string }
type Chunk = {
  type: string
  index?: number
  text?: string
  block?: { type: string; text?: string }
  reason?: { kind: string }
}
type Llm = {
  stream(
    options: Selection & {
      signal: AbortSignal
      system: string
      messages: { role: 'user'; content: { type: 'text'; text: string }[] }[]
    },
  ): AsyncIterable<Chunk>
}
type RequestBody = Record<string, unknown>
type Job = {
  key: string
  state: WriterState
  controller: AbortController
  expiry: ReturnType<typeof setTimeout>
}
const text = (value: unknown) => (typeof value === 'string' ? value : '')
const count = (n: unknown, fallback: number, min: number, max: number) =>
  Number.isFinite(Number(n)) ? Math.max(min, Math.min(max, Math.floor(Number(n)))) : fallback
export function packOptions(body: RequestBody): ContextPackOptions {
  return {
    bookId: assertSafeId(text(body.bookId).trim(), 'bookId'),
    chapterId: assertSafeId(text(body.chapterId).trim(), 'chapterId'),
    includeStyleGuide: body.includeStyleGuide !== false,
    prevSummariesCount: count(body.prevSummariesCount, 5, 0, 20),
    includePrevTailChars: count(body.includePrevTailChars, 600, 0, 4000),
    includeOutline: body.includeOutline !== false,
    includeCharacters: body.includeCharacters !== false,
    includeWorld: body.includeWorld !== false,
    includeOpenThreads: body.includeOpenThreads !== false,
    tokenBudget: count(body.tokenBudget, 8000, 256, 128000),
    writeToFile: body.writeToFile === true,
  }
}

async function prepare(body: RequestBody, route?: Selection, excerpt = false): Promise<WriterPlan> {
  const options = packOptions(body)
  const { bookId, chapterId } = options
  const { book } = await readBookBundle(bookId)
  const chapter = book.chapters.find((c) => c.id === chapterId)
  if (!chapter) throw new Error('找不到当前章节')
  const source = await readChapterContent(bookId, chapterId)
  if (revision(chapter, source) !== body.revision) throw new Error('本章已变化，请关闭窗口并同步后再生成。')
  const provider = route?.provider ?? '',
    model = route?.model ?? ''
  if (excerpt) {
    const { start, end } = body
    // textarea offsets use LF and UTF-16 code units, including on Windows.
    const normalized = source.replace(/\r\n?/g, '\n')
    if (
      typeof start !== 'number' ||
      typeof end !== 'number' ||
      !Number.isInteger(start) ||
      !Number.isInteger(end) ||
      start < 0 ||
      end <= start ||
      end > normalized.length ||
      end - start > excerptLimit ||
      !normalized.slice(start, end).trim()
    )
      throw new Error('请选择 1–' + excerptLimit + ' 个字符的正文。')
    const materials = normalized.slice(start, end)
    return {
      materials,
      provider,
      model,
      omissions: [],
      fingerprint: hash(
        JSON.stringify(['excerpt', bookId, chapterId, start, end, materials, provider, model]),
      ),
    }
  }
  const pack = await buildContextPack({ ...options, writeToFile: false })
  // Internal source hashes and IDs are for local interoperability only.
  const materials = [
    '当前作品《' + book.title + '》 · ' + book.genre + ' · ' + chapter.title,
    pack.markdown.replace(/^<!--.*?-->\r?\n/, '').trim(),
    source.trim() ? '本章已有正文\n' + source : '本章尚无正文，请从开篇写起。',
  ]
    .filter(Boolean)
    .join('\n\n')
  return {
    materials,
    omissions: pack.omissions,
    provider,
    model,
    fingerprint: hash(JSON.stringify([materials, provider, model])),
  }
}

async function consume(job: Job, llm: Llm, route: Selection, prompt: string, system = writingSystem) {
  const { signal } = job.controller
  const deltas = new Set<number>()
  let finished = false
  try {
    const stream = llm.stream({
      ...route,
      signal,
      system,
      messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
    })
    for await (const event of stream) {
      if (signal.aborted) return
      if (finished) throw new Error()
      if (event.type === 'text-delta') {
        deltas.add(event.index ?? 0)
        job.state.text += event.text ?? ''
      } else if (
        event.type === 'block-end' &&
        event.block?.type === 'text' &&
        !deltas.has(event.index ?? 0)
      ) {
        job.state.text += event.block.text ?? ''
      } else if (event.type === 'finish') {
        if (event.reason?.kind === 'max-tokens') {
          job.state = { status: 'error', text: '', error: '模型输出达到上限，请缩短目标字数后重试。' }
          return
        }
        if (event.reason?.kind !== 'stop') throw new Error()
        finished = true
      }
      if (job.state.text.length > 100000) throw new Error()
    }
    if (!finished || !job.state.text.trim()) throw new Error()
    job.state = { status: 'done', text: job.state.text.trim() }
  } catch {
    // Never forward provider exceptions, credentials or reasoning to the panel.
    job.state = {
      status: 'error',
      text: '',
      error: '未收到完整初稿，请检查 DSH 模型连接、额度或上下文长度后重试。',
    }
  }
}

// A Cordis instance owns its jobs. Only reading the source snapshot takes the
// storage lock. A slow provider cannot block autosave in another window.
export function createWriter(get: (name: string) => unknown) {
  const jobs = new Map<string, Job>()
  function forget(id: string) {
    const job = jobs.get(id)
    if (!job) return
    clearTimeout(job.expiry)
    jobs.delete(id)
    job.controller.abort()
  }
  function selection() {
    const llm = get('llm') as Llm | undefined
    const defaults = get('agentDefaultModel') as { currentSelection?: () => Selection } | undefined
    let route: Selection | undefined
    try {
      route = defaults?.currentSelection?.()
    } catch {
      return undefined
    }
    return llm?.stream && route?.model && route.provider ? { llm, route } : undefined
  }
  async function call(endpoint: string, body: RequestBody) {
    if (endpoint === 'writer.status' || endpoint === 'writer.cancel') {
      const id = text(body.id)
      if (endpoint === 'writer.cancel') {
        forget(id)
        return { ok: true }
      }
      const job = jobs.get(id)
      if (!job) throw new Error('本次生成已停止或超时，请重试。')
      return { ...job.state }
    }
    const excerpt = endpoint === 'writer.excerpt.prepare' || endpoint === 'writer.excerpt.start'
    if (endpoint === 'writer.prepare' || endpoint === 'writer.excerpt.prepare')
      return serialize(() => prepare(body, selection()?.route, excerpt))
    if (endpoint !== 'writer.start' && endpoint !== 'writer.excerpt.start') throw new Error('未知写作请求')
    const target = selection()
    if (!target) throw new Error('当前环境未连接 DSH 默认模型。')
    const words = count(body.words, 0, 0, 10001)
    const notes = text(body.notes)
    const mode = text(body.mode)
    if (excerpt && !Object.hasOwn(excerptActions, mode)) throw new Error('请选择改稿方式。')
    if ((!excerpt && (words < 100 || words > 10000)) || notes.length > 2000)
      throw new Error('请检查目标字数及补充要求。')
    const plan = await serialize(() => prepare(body, target.route, excerpt))
    if (plan.fingerprint !== body.fingerprint) throw new Error('模型或写作材料已变化，请重新打开生成窗口。')
    if (plan.omissions.some((item) => item.startsWith('## 本章蓝图')))
      throw new Error('上下文预算不足以放入蓝图，请提高预算。')
    const key = JSON.stringify([text(body.bookId).trim(), text(body.chapterId).trim()])
    if ([...jobs.values()].some((j) => j.key === key && j.state.status === 'writing'))
      throw new Error('本章正在生成中，请勿重复提交。')
    if (jobs.size >= 16) throw new Error('生成任务较多，请稍后重试。')
    const id = randomUUID()
    const job: Job = {
      key,
      state: { status: 'writing', text: '' },
      controller: new AbortController(),
      expiry: setTimeout(() => forget(id), 600000),
    }
    job.expiry.unref()
    jobs.set(id, job)
    if (excerpt)
      void consume(
        job,
        target.llm,
        target.route,
        excerptPrompt(mode as ExcerptMode, plan.materials, notes),
        excerptSystem,
      )
    else void consume(job, target.llm, target.route, writingPrompt(plan.materials, words, notes))
    return { id }
  }
  return {
    call,
    dispose: () => {
      for (const id of jobs.keys()) forget(id)
    },
  }
}
