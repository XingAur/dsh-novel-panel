import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { apply, dispatchNovelAction as dispatch } from '../lib/index.js'

const root = (process.env.DSH_NOVEL_DATA_DIR = mkdtempSync(join(tmpdir(), 'novel-writer-')))
const disposers = []
let model = 'test-chat',
  stream,
  route
apply({
  connection: {
    fetch: {
      register: (r) => {
        route = r
        return () => {}
      },
    },
  },
  logger: { info() {}, error() {} },
  get: (key) =>
    ({
      llm: { stream: (options) => stream(options) },
      agentDefaultModel: { currentSelection: () => ({ provider: 'local', model }) },
    })[key],
  effect: (f) => disposers.push(f()),
})
test.after(() => {
  for (const fn of disposers) fn()
  rmSync(root, { recursive: true, force: true })
})
async function rpc(endpoint, payload) {
  const req = new Request('http://127.0.0.1/api/novel', {
    method: 'POST',
    body: JSON.stringify({ rpcId: 'test', payload: { endpoint, payload } }),
  })
  const { result } = await (await route.fetch(req)).json()
  if (!result.ok) throw new Error(result.error.message)
  return result.value
}
async function fixture(index = 0) {
  const { book } = await dispatch('books', { action: 'seed-demo' })
  const ids = { bookId: book.id, chapterId: book.chapters[index].id }
  const chapter = await rpc('chapter.get', ids)
  const base = { ...ids, revision: chapter.revision, words: 1800, notes: '以疑问收尾', includeWorld: false }
  const plan = await rpc('writer.prepare', base)
  return { base: { ...base, fingerprint: plan.fingerprint }, plan, ids, book, chapter }
}
async function finish(job) {
  for (let n = 0; n < 30; n++) {
    const state = await rpc('writer.status', job)
    if (state.status !== 'writing') {
      await rpc('writer.cancel', job)
      return state
    }
    await wait(8)
  }
  throw new Error('stream did not finish')
}

test('one-shot DSH generation carries author instructions and excludes reasoning, metadata, and tools', async () => {
  let calls = 0
  stream = async function* (opts) {
    calls++
    assert.equal(opts.provider, 'local')
    assert.equal(opts.model, 'test-chat')
    assert.equal(opts.tools, undefined)
    assert.equal(opts.messages.length, 1)
    const prompt = opts.messages[0].content[0].text
    for (const piece of ['1800', '以疑问收尾', '秋雨连绵', '本章蓝图', '人物与当前状态'])
      assert.ok(prompt.includes(piece))
    assert.doesNotMatch(prompt, /<!-- book=|关联世界观与设定/)
    yield { type: 'reasoning-delta', index: 0, text: 'private' }
    yield { type: 'block-end', index: 0, block: { type: 'reasoning', text: 'private' } }
    yield { type: 'text-delta', index: 1, text: '新章' }
    yield { type: 'block-end', index: 1, block: { type: 'text', text: '新章' } }
    yield { type: 'block-end', index: 2, block: { type: 'text', text: '正文' } }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  const { base, ids, chapter } = await fixture()
  assert.equal(calls, 0)
  const out = await finish(await rpc('writer.start', base))
  assert.deepEqual(out, { status: 'done', text: '新章正文' })
  assert.equal(calls, 1)
  assert.equal((await rpc('chapter.get', ids)).revision, chapter.revision)
})

test('empty chapter uses a blueprint and previous chapter, standalone never sends, stale previews rejected', async () => {
  const { base, plan, ids, chapter } = await fixture(2)
  assert.equal(chapter.content, '')
  assert.match(plan.materials, /本章尚无正文/)
  assert.match(plan.materials, /上一章结尾衔接/)
  assert.match(plan.materials, /本章蓝图/)
  assert.equal((await dispatch('writer.prepare', base)).model, '')
  await assert.rejects(dispatch('writer.start', base), /默认模型/)
  await assert.rejects(rpc('writer.start', { ...base, words: 0 }), /目标字数/)
  model = 'different'
  await assert.rejects(rpc('writer.start', base), /材料已变化/)
  model = 'test-chat'
  await rpc('chapter.save', { ...ids, content: '作者新写的文字', revision: base.revision })
  await assert.rejects(rpc('writer.start', base), /本章已变化/)
})

test('stream is cancellable, does not block saves, and rejects a second submission', async () => {
  let signal
  stream = async function* (opts) {
    signal = opts.signal
    yield { type: 'text-delta', index: 0, text: '半章' }
    await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }))
  }
  const { base, ids } = await fixture()
  const job = await rpc('writer.start', base)
  await wait(5)
  assert.equal((await rpc('writer.status', job)).text, '半章')
  await assert.rejects(rpc('writer.start', base), /重复提交/)
  await rpc('chapter.save', { ...ids, revision: base.revision, content: '作者自己改稿' })
  await rpc('writer.cancel', job)
  assert.ok(signal.aborted)
  await assert.rejects(rpc('writer.status', job), /停止/)
  assert.equal((await rpc('suggestion.get', ids)).content, null)
  assert.equal((await rpc('chapter.get', ids)).content, '作者自己改稿')
})

test('incomplete, truncated, empty and failed streams never replace an existing candidate', async () => {
  const { base, ids } = await fixture()
  await rpc('suggestion.save', { ...ids, key: '', content: '之前的手稿' })
  for (const kind of ['max-tokens', 'error', 'aborted', 'missing', 'throw', 'empty']) {
    stream = async function* () {
      if (kind !== 'empty') yield { type: 'text-delta', index: 0, text: '片段' }
      if (kind === 'throw') throw new Error('secret-marker')
      if (kind !== 'missing')
        yield {
          type: 'finish',
          reason: { kind: kind === 'empty' ? 'stop' : kind, failure: { message: 'secret-marker' } },
        }
    }
    const state = await finish(await rpc('writer.start', base))
    assert.equal(state.status, 'error')
    assert.equal(state.text, '')
    assert.doesNotMatch(state.error, /secret-marker/)
  }
  assert.equal((await rpc('suggestion.get', ids)).content, '之前的手稿')
})

test('manual candidate edits archive prior text and never overwrite an external edit', async () => {
  const { ids, chapter } = await fixture()
  const { file, hash } = await rpc('suggestion.save', { ...ids, key: '', content: 'AI 初稿' })
  const saved = await rpc('suggestion.save', { ...ids, key: hash, content: '作者修改' })
  assert.equal(readFileSync(file, 'utf8'), '作者修改')
  const archive = readdirSync(dirname(file)).find((n) => n.endsWith('.archived.md'))
  assert.equal(readFileSync(join(dirname(file), archive), 'utf8'), 'AI 初稿')
  writeFileSync(file, '其他窗口的修改')
  await assert.rejects(rpc('suggestion.save', { ...ids, key: saved.hash, content: '旧版本' }), /已被其他/)
  assert.equal(readFileSync(file, 'utf8'), '其他窗口的修改')
  assert.equal((await rpc('chapter.get', ids)).content, chapter.content)
  await assert.rejects(rpc('suggestion.save', { ...ids, chapterId: '../bad', content: 'x' }))
})

test('selected passage limits the prompt, checks offsets, preserves candidate and source', async () => {
  const { base, ids } = await fixture()
  const source = '别泄露前文。\r\n  看见一只白鹭。\r\n别泄露后文。'
  const saved = await rpc('chapter.save', { ...ids, revision: base.revision, content: source })
  await rpc('suggestion.save', { ...ids, key: '', content: '独立整章候选稿' })
  const fragment = '看见一只白鹭。'
  const start = source.replace(/\r\n/g, '\n').indexOf(fragment)
  const req = { ...ids, revision: saved.revision, start, end: start + fragment.length }
  const plan = await rpc('writer.excerpt.prepare', req)
  assert.equal(plan.materials, fragment)
  const startReq = { ...req, fingerprint: plan.fingerprint, notes: '保留白鹭', mode: 'polish' }
  await assert.rejects(rpc('writer.excerpt.start', { ...startReq, mode: 'unknown' }), /改稿方式/)
  await assert.rejects(rpc('writer.excerpt.start', { ...startReq, start: start + 1 }), /材料已变化/)
  for (const end of [start - 1, start, 999999, 0.1])
    await assert.rejects(rpc('writer.excerpt.prepare', { ...req, end }), /请选择/)
  let prompt
  stream = async function* (opts) {
    prompt = opts.messages[0].content[0].text
    yield { type: 'text-delta', text: '白鹭振翅。' }
    yield { type: 'finish', reason: { kind: 'stop' } }
  }
  const state = await finish(await rpc('writer.excerpt.start', startReq))
  assert.equal(state.text, '白鹭振翅。')
  assert.match(prompt, /保留白鹭/)
  assert.match(prompt, /看见一只白鹭/)
  assert.doesNotMatch(prompt, /别泄露|本章蓝图|独立整章/)
  assert.equal((await rpc('suggestion.get', ids)).content, '独立整章候选稿')
  assert.equal((await rpc('chapter.get', ids)).content, source)
  await rpc('chapter.save', { ...ids, revision: saved.revision, content: '更新后的稿件' })
  await assert.rejects(rpc('writer.excerpt.start', startReq), /本章已变化/)
})
