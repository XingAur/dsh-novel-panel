import test from 'node:test'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import React from 'react'
import { create, act } from 'react-test-renderer'
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { apply as applyHost, dispatchNovelAction as dispatch } from '../lib/index.js'
import { setTimeout as wait } from 'node:timers/promises'
const dir = (process.env.DSH_NOVEL_DATA_DIR = mkdtempSync(join(tmpdir(), 'novel-ui-')))
const { book } = await dispatch('books', { action: 'seed-demo' })
const bookId = book.id,
  chapterId = book.chapters[0].id,
  chapterFile = join(dir, bookId, 'chapters', chapterId + '.md')
const read = () => readFileSync(chapterFile, 'utf8')
let writerRoute
let hasModel = false
applyHost({
  effect: (f) => f(),
  logger: { info() {}, error() {} },
  connection: {
    fetch: {
      register: (route) => {
        writerRoute = route
        return () => {}
      },
    },
  },
  get: (key) =>
    hasModel
      ? {
          agentDefaultModel: { currentSelection: () => ({ model: 'sample', provider: 'fixture' }) },
          llm: {
            async *stream() {
              yield { type: 'text-delta', index: 0, text: 'AI 初稿。' }
              yield { type: 'finish', reason: { kind: 'stop' } }
            },
          },
        }[key]
      : undefined,
})
let client,
  Page,
  mode = '',
  release,
  keys = {},
  saves = []
globalThis.window = {
  __ModuleLoader__: {
    load: ({ factory }) => {
      client = factory(createRequire(import.meta.url))
    },
  },
  addEventListener: (k, v) => (keys[k] = v),
  removeEventListener: (k) => delete keys[k],
}
eval(readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8'))
client.apply({
  effect: (f) => f(),
  connection: {
    rpc: {
      call: async (c, m, { endpoint, payload }) => {
        if (mode === 'old' && endpoint === 'writer.prepare')
          return { ok: false, error: { message: 'unknown endpoint: writer.prepare' } }
        if (endpoint.startsWith('writer.')) {
          const res = await writerRoute.fetch(
            new Request('http://127.0.0.1/api/novel', {
              method: 'POST',
              body: JSON.stringify({ rpcId: 'UI', payload: { endpoint, payload } }),
            }),
          )
          return (await res.json()).result
        }
        if (mode === 'switch-failed' && endpoint === 'books' && payload.action === 'set-active')
          return { ok: false, error: { message: '书库写入失败' } }
        if (endpoint === 'chapter.save') {
          saves.push(payload.content)
          if (mode === 'fail') return { ok: false, error: { message: 'disk full' } }
          if (mode === 'delay') await new Promise((r) => (release = r))
        }
        return { ok: true, value: await dispatch(endpoint, payload) }
      },
    },
  },
  locale: { register() {}, bind: () => (k) => k },
  slots: {
    inject: (n, f) => f()?.next?.(),
    register: (opt, comp) => {
      if (opt.name === 'main') Page = comp
    },
  },
})
const cache = new Map()
globalThis.localStorage = {
  getItem: (k) => cache.get(k),
  setItem: (k, v) => cache.set(k, v),
  removeItem: (k) => cache.delete(k),
}
let root
await act(async () => {
  root = create(React.createElement(Page))
  await wait(450)
})
const prose = () => root.root.findByProps({ className: 'dnp-prose-textarea' }).props
const type = (value) => act(() => prose().onChange({ target: { value } }))
const clickSave = () =>
  act(() => {
    keys.keydown({ ctrlKey: true, key: 's', preventDefault() {} })
  })
const settle = (t = 380) =>
  act(async () => {
    await wait(t)
  })
const switchTo = (i) =>
  act(async () => {
    root.root.findAll((x) => x.props.className?.startsWith('dnp-chapter-row'))[i].props.onClick()
    await wait(120)
  })
const sync = () =>
  act(async () => {
    root.root.findAll((x) => x.props.title?.startsWith('从磁盘'))[0].props.onClick()
    await wait(380)
  })

const btn = (name) =>
  root.root
    .findAllByType('button')
    .find((x) => x.props['aria-label'] === name || x.children.includes(name) || x.children.join('') === name)
const press = async (name) => {
  assert.ok(btn(name), name)
  act(() => {
    btn(name).props.onClick({ stopPropagation() {} })
  })
  await settle()
}
test.after(() => {
  act(() => root.unmount())
  rmSync(dir, { recursive: true, force: true })
})
test('dirty sync persists before reload', async () => {
  type('new text before sync')
  await sync()
  assert.equal(read(), 'new text before sync')
  assert.equal(prose().value, read())
})
test('save failure prevents switching or creating chapters', async () => {
  mode = 'fail'
  type('failed draft')
  await switchTo(1)
  assert.equal(prose().value, 'failed draft')
  await press('+ 章')
  assert.equal(prose().value, 'failed draft')
  assert.equal(root.root.findAll((x) => x.props.className?.startsWith('dnp-chapter-row')).length, 3)
  mode = ''
})
test('edits during save queue a second save and only then mark saved', async () => {
  mode = 'delay'
  saves = []
  type('A')
  clickSave()
  type('AB')
  mode = ''
  release()
  await settle(1850)
  assert.equal(read(), 'AB')
  assert.deepEqual(saves, ['A', 'AB'])
  assert.ok(btn('已保存'))
})
test('clean save is inert, dirty external conflict offers a choice', async () => {
  writeFileSync(chapterFile, 'external Agent edit')
  clickSave()
  await settle()
  assert.equal(read(), 'external Agent edit')
  type('local change')
  clickSave()
  await settle()
  assert.equal(read(), 'external Agent edit')
  assert.equal(prose().value, 'local change')
  await press('采用磁盘版本')
  assert.equal(prose().value, read())
})
test('safe Markdown preview, proposal compare and partial acceptance', async () => {
  type('**甲**\n乙\n<script>bad()</script>')
  clickSave()
  await settle()
  await press('预览')
  const html = root.root.findByProps({ className: 'dnp-reading' }).props.dangerouslySetInnerHTML.__html
  assert.match(html, /<strong>甲<\/strong>/)
  assert.doesNotMatch(html, /<script>/)
  await press('编辑')
  const { file } = await dispatch('suggestion.get', { bookId, chapterId })
  writeFileSync(file, '丙\n丁\n<script>bad()</script>')
  await press('AI 对比')
  const dialog = root.root.findByProps({ role: 'dialog' })
  const checks = dialog.findAllByProps({ type: 'checkbox' })
  assert.equal(checks.length, 2)
  act(() => checks[0].props.onChange({ target: { checked: true } }))
  act(() =>
    dialog
      .findAllByType('button')
      .find((x) => x.children.join('').includes('采用所选'))
      .props.onClick(),
  )
  clickSave()
  await settle()
  assert.equal(read(), '丙\n乙\n<script>bad()</script>')
})

test('recover a failed draft on remount, retry, then autosave and clear temporary storage', async () => {
  mode = 'fail'
  type('restore after restart')
  act(() => root.unmount())
  await settle()
  assert.equal([...cache.keys()].filter((k) => k.startsWith('novel:pending:')).length, 1)
  mode = ''
  await act(async () => {
    root = create(React.createElement(Page))
    await wait(450)
  })
  assert.equal(prose().value, 'restore after restart')
  await press('保留本地草稿')
  await settle(1800)
  assert.equal(read(), 'restore after restart')
  assert.equal([...cache.keys()].filter((k) => k.startsWith('novel:pending:')).length, 0)
})

test('pin filter is local and preserves manuscript order', async () => {
  const rows = () => root.root.findAllByProps({ className: 'dnp-chapter-row' }).map((x) => x.props.title)
  const original = rows()
  await press(original[1] + ' 操作')
  act(() => root.root.findByProps({ className: 'ns-row-actions' }).findAllByType('button')[0].props.onClick())
  await press('置顶')
  assert.deepEqual(rows(), [original[1]])
  await press('全部')
  assert.deepEqual(rows(), original)
  assert.ok([...cache.keys()].some((k) => k.startsWith('novel:pins:') && k.endsWith(bookId)))
})

test('search text transfers from directory to full book results', async () => {
  const input = () => root.root.findByProps({ 'aria-label': '搜索章节标题' })
  const key = read().split(' ')[0]
  act(() => input().props.onChange({ target: { value: key } }))
  assert.equal(root.root.findAllByProps({ className: 'dnp-chapter-row' }).length, 0)
  await press('搜索全文')
  const dialog = root.root.findByProps({ role: 'dialog' })
  assert.equal(dialog.findByType('input').props.value, key)
  assert.ok(dialog.findAllByType('button').some((x) => x.children.includes(book.chapters[0].title)))
  await press('关闭')
  act(() => input().props.onChange({ target: { value: '' } }))
})

test('inline chapter plan edits persist without changing the prose', async () => {
  const before = read()
  act(() => root.root.findByProps({ title: '编辑本章目标' }).props.onClick())
  const goal = '追查玉佩的来历'
  act(() => root.root.findByProps({ 'aria-label': '本章目标' }).props.onChange({ target: { value: goal } }))
  clickSave()
  await settle()
  assert.equal((await dispatch('chapter.get', { bookId, chapterId })).chapter.goal, goal)
  assert.equal(read(), before)
})

test('AI file preview matches disk and skips selection prompts even when polish is active', async () => {
  await press('AI 创作助手')
  await press('润色段落')
  await press('写入上下文文件')
  const preview = () => root.root.findByProps({ 'aria-label': '上下文预览' }).props.value
  const file = readFileSync(join(dir, bookId, '_ai_context.md'), 'utf8')
  assert.equal(preview().trim(), file.trim())
  assert.doesNotMatch(file, /润色指定段落/)
  await press('资料')
  await press('AI 助手')
  assert.equal(preview().trim(), file.trim())
})

test('filter plot threads by related person and default new clues to the active chapter', async () => {
  await press('伏笔板')
  const search = () => root.root.findByProps({ 'aria-label': '搜索伏笔' })
  const cards = () => root.root.findAllByProps({ className: 'dnp-card dnp-card-hover' })
  const before = cards().length
  act(() => search().props.onChange({ target: { value: '苏清' } }))
  assert.ok(cards().length > 0 && cards().length < before)
  act(() => search().props.onChange({ target: { value: '' } }))
  assert.equal(cards().length, before)
  await press('+ 记录伏笔')
  assert.equal(root.root.findAllByProps({ list: 'dnp-chapters' })[0].props.value, book.chapters[0].title)
  await press('取消')
  await press('写作')
})

test('appearance is scoped to this panel and keeps all five modes across renders', async () => {
  const theme = () => root.root.findByProps({ className: 'dnp-root' }).props['data-novel-theme']
  const before = read()
  const count = saves.length
  assert.equal(theme(), 'default')
  for (const [label, id] of [
    ['晴空蓝', 'light'],
    ['OLED 真黑', 'oled'],
    ['跟随系统', 'system'],
    ['珊瑚红', 'default'],
    ['深色', 'dark'],
  ]) {
    act(() => btn('外观主题').props.onClick())
    act(() => btn(label).props.onClick())
    assert.equal(theme(), id)
    assert.equal(cache.get('novel:appearance:theme'), id)
    assert.equal(btn('外观主题').props['aria-expanded'], false)
  }
  act(() => root.unmount())
  await act(async () => {
    root = create(React.createElement(Page))
    await wait(450)
  })
  assert.equal(theme(), 'dark')
  assert.equal(read(), before)
  assert.equal(saves.length, count)
})

test('manuscript typography persists when leaving and reopening the writing tab', async () => {
  const menu = () => act(() => root.root.findByProps({ title: '排版与纸张' }).props.onClick())
  const range = (name) => root.root.findByProps({ 'aria-label': name }).props
  menu()
  assert.equal(btn('黑体').props['aria-pressed'], true)
  act(() => range('正文字号').onChange({ target: { value: '19' } }))
  act(() => range('正文行距').onChange({ target: { value: '1.8' } }))
  act(() => btn('宋体').props.onClick())
  await press('书架')
  await press('写作')
  menu()
  assert.equal(range('正文字号').value, 19)
  assert.equal(range('正文行距').value, 1.8)
  assert.equal(btn('宋体').props['aria-pressed'], true)
  menu()
})

test('no landscape or encoded bitmap is bundled into the plugin', () => {
  const code = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  assert.doesNotMatch(code, /MOUNTAIN_ASSET|mountains[.]jpg|data:image\/(?:png|jpe?g|webp);base64/i)
})

test('author can edit an automatically staged draft before explicitly accepting it', async () => {
  await switchTo(2)
  const ids = { bookId, chapterId: book.chapters[2].id }
  const get = async () => (await dispatch('chapter.get', ids)).content
  const saved = async () => (await dispatch('suggestion.get', ids)).content
  assert.equal(await get(), '')
  await press('AI 创作助手')
  await press('自动写本章')
  assert.ok(btn('生成本章初稿').props.disabled)
  assert.ok(btn('复制整章指令'))
  await press('关闭自动写本章')
  hasModel = true
  await press('自动写本章')
  assert.ok(!btn('生成本章初稿').props.disabled)
  await press('生成本章初稿')
  await settle(850)
  assert.equal(await get(), '')
  assert.equal(await saved(), 'AI 初稿。')
  const area = () => root.root.findByProps({ 'aria-label': '修改候选稿' }).props
  act(() => area().onChange({ target: { value: '作者修改的正文。' } }))
  await press('关闭自动写本章')
  assert.ok(btn('放弃并关闭'))
  await press('返回')
  assert.equal(area().value, '作者修改的正文。')
  await press('对比并采用')
  assert.equal(await saved(), '作者修改的正文。')
  assert.equal(await get(), '')
  await press('全部采用')
  clickSave()
  await settle()
  assert.equal(await get(), '作者修改的正文。')
})

test('old host returns actionable error and writer reconnects without replacing text', async () => {
  const before = prose().value
  mode = 'old'
  await press('自动写本章')
  assert.match(root.root.findByProps({ role: 'alert' }).children.join(''), /托盘/)
  mode = ''
  await press('重新连接')
  assert.ok(btn('重新生成初稿'))
  await press('关闭自动写本章')
  assert.equal(prose().value, before)
})
test('themed identity, volume, recycle and publish controls', async () => {
  const form = () => root.root.findByType('dialog').findByType('form')
  const submit = async (value) => {
    act(() => form().findByProps({ 'data-select': '' }).props.onChange({ target: { value } }))
    act(() => form().props.onSubmit({ preventDefault() {} }))
    await settle()
  }
  await press('修改卷名 ' + book.volumes[0].title)
  await submit('新的第一卷')
  assert.ok(btn('修改卷名 新的第一卷'))
  act(() => root.root.findByProps({ title: '切换作品' }).props.onClick())
  await press('修改书名与封面')
  assert.ok(btn('上传封面'))
  await submit('新的书名')
  assert.equal((await dispatch('book.get', { bookId })).book.title, '新的书名')
  const chapter = (await dispatch('book.get', { bookId })).book.chapters[2]
  await press(chapter.title + ' 操作')
  act(() => root.root.findByProps({ title: '移入回收站' }).props.onClick())
  assert.equal(root.root.findByType('dialog').props['aria-label'], '删除章节')
  await press('取消')
  const before = prose().value
  await press('发布')
  assert.equal(btn('发布').props['aria-current'], 'page')
  assert.equal(root.root.findAllByType('dialog').length, 0)
  const links = () =>
    root.root
      .findByProps({ 'aria-label': '发布助手' })
      .findAllByType('a')
      .map((x) => x.props.href)
  assert.equal(links()[0], 'https://write.qq.com/')
  await press('番茄小说')
  assert.equal(links()[0], 'https://fanqienovel.com/writer/zone')
  assert.equal(root.root.findByProps({ 'aria-label': '发布正文预览' }).props.value, before)
  act(() =>
    root.root
      .findByProps({ 'aria-label': '本地提醒时间' })
      .props.onChange({ target: { value: '2099-11-11T12:00' } }),
  )
  await press('添加提醒')
  await press('返回写作')
  await press('发布')
  assert.equal(root.root.findByProps({ 'aria-label': '本地提醒时间' }).props.value, '2099-11-11T12:00')
  act(() => root.root.findByProps({ title: '移除提醒' }).props.onClick())
  assert.ok(btn('添加提醒'))
  await press('返回写作')
  assert.equal(prose().value, before)
  await press('书架')
  await press('修改书名 新的书名')
  await submit('书架新标题')
  await press('修改封面 书架新标题')
  assert.ok(btn('上传封面'))
  await press('取消')
  await press('更多操作 书架新标题')
  await press('删除')
  assert.equal(root.root.findByType('dialog').props['aria-label'], '删除作品')
  await press('取消')
})

test('publish page follows selected chapter, preserves pending text, opens the right reminder and shelf book', async () => {
  await press('前往发布 书架新标题')
  const selectCh = () => root.root.findByProps({ 'aria-label': '发布章节' }).props
  const preview = () => root.root.findByProps({ 'aria-label': '发布正文预览' }).props.value
  assert.equal(selectCh().value, book.chapters[2].id)
  await press('上一章')
  assert.equal(selectCh().value, book.chapters[1].id)
  await press('返回写作')
  const text = '刚刚修改的待发布章节'
  type(text)
  await press('发布')
  assert.equal(preview(), text)
  assert.equal((await dispatch('chapter.get', { bookId, chapterId: book.chapters[1].id })).content, text)
  await press('番茄小说')
  await press('30 分钟后')
  await press('添加提醒')
  await press('起点中文网')
  await press('下一章')
  assert.notEqual(preview(), text)
  const reminder = root.root.findAllByType('button').find((x) => x.props['aria-label']?.startsWith('查看提醒 '))
  await press(reminder.props['aria-label'])
  assert.equal(preview(), text)
  assert.equal(btn('番茄小说').props['aria-pressed'], true)
  assert.ok(btn('更新提醒'))
  const second = await dispatch('books', { action: 'create', title: '另一部作品' })
  await sync()
  await press('书架')
  act(() => root.root.findByProps({ title: '列表视图' }).props.onClick())
  await press('前往发布 书架新标题')
  assert.equal(preview(), text)
  act(() =>
    root.root.findByProps({ 'aria-label': '发布作品' }).props.onChange({ target: { value: second.book.id } }),
  )
  await settle()
  assert.equal(preview(), '')
  assert.equal(selectCh().value, second.book.chapters[0].id)
  assert.equal(btn('发布').props['aria-current'], 'page')
  await press('书架')
  assert.equal(root.root.findByProps({ title: '列表视图' }).props['aria-pressed'], true)
})

test('a failed book switch keeps the publication preview attached to the original book', async () => {
  await press('发布')
  const bookSelect = () => root.root.findByProps({ 'aria-label': '发布作品' }).props
  const active = bookSelect().value
  const preview = () => root.root.findByProps({ 'aria-label': '发布正文预览' }).props.value
  const original = preview()
  assert.notEqual(active, bookId)
  mode = 'switch-failed'
  act(() => bookSelect().onChange({ target: { value: bookId } }))
  await settle()
  mode = ''
  assert.equal(bookSelect().value, active)
  assert.equal(preview(), original)
})
