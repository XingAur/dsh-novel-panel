import test from 'node:test'
import { persist, position, replacePassage } from '../src/client/reading.ts'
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
test('resume only restores positions for the matching workspace and text without caching the prose', () => {
  const value = '风过长街，雨停了。'
  const editor = { value, selectionStart: 1, selectionEnd: 3, scrollTop: 112 }
  persist('scope:book:chapter', editor)
  assert.doesNotMatch(cache.get('novel:position:scope:book:chapter'), /风过/)
  assert.equal(position('scope:book:chapter', value).scroll, 112)
  assert.equal(position('scope:book:chapter', '雨过长街，雨停了。'), undefined)
  assert.equal(position('another:book:chapter', value), undefined)
  for (let i = 0; i < 102; i++) persist('other:' + i, editor)
  assert.equal(position('scope:book:chapter', value).start, 1)
})
test('range replacement preserves surrounding CRLF, handles surrogate pairs and rejects stale ranges', () => {
  const original = '甲\r\n🌊雨\r\n风\r\n乙'
  assert.equal(replacePassage(original, 4, 7, '雨\n风', '云\n雷'), '甲\r\n🌊云\r\n雷\r\n乙')
  assert.equal(replacePassage(original, 4, 7, '雨\n光', '替换'), undefined)
  assert.equal(replacePassage(original, 4, 7, '雨\n风', '  '), undefined)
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
  const dialog = root.root.findByType('dialog')
  assert.equal(dialog.findByType('input').props.value, key)
  assert.ok(
    dialog
      .findAllByType('button')
      .some((x) => x.findAllByType('span').some((s) => s.children.includes(book.chapters[0].title))),
  )
  await press('关闭快速查找')
  act(() => input().props.onChange({ target: { value: '' } }))
})

test('chapter board filters and navigates, then returns to the saved chapter', async () => {
  await press('章节看板')
  const input = root.root.findByProps({ 'aria-label': '筛选看板' })
  act(() => input.props.onChange({ target: { value: book.chapters[1].title } }))
  const cards = root.root.findByProps({ className: 'ns-lanes' }).findAllByType('button')
  assert.equal(cards.length, 1)
  act(() => cards[0].props.onClick())
  await settle()
  assert.equal(root.root.findByProps({ 'aria-label': '章节标题' }).props.value, book.chapters[1].title)
  assert.ok(btn('上章末尾'))
  act(() => root.root.findByProps({ title: '返回原处 Esc' }).props.onClick())
  await settle()
  assert.equal(prose().value, read())
})
test('scene tasks are stored only in the outline and publication checks do not change the draft', async () => {
  const before = read()
  const tasks = () => root.root.findByProps({ className: 'ns-tasks' }).findAllByType('button')
  act(() => tasks()[0].props.onClick())
  clickSave()
  await settle()
  assert.match((await dispatch('chapter.get', { bookId, chapterId })).chapter.outline, /^\[x\] /)
  assert.equal(read(), before)
  await press('发布')
  const check = root.root.findByProps({ className: 'dnp-card ns-checklist' })
  assert.ok(check.findAllByType('button').some((b) => b.children.includes('2 个场景未勾选')))
  assert.equal(root.root.findByProps({ 'aria-label': '发布正文预览' }).props.value, before)
  await press('返回写作')
  assert.equal(tasks()[0].props['aria-pressed'], true)
  assert.equal(prose().value, before)
})
test('quick lookup opens a scoped character card and returns without touching prose', async () => {
  const before = read()
  await press('查资料')
  const query = root.root.findByProps({ 'aria-label': '快速查找', className: 'dnp-input' })
  act(() => query.props.onChange({ target: { value: '@林渊' } }))
  act(() => query.props.onKeyDown({ key: 'Enter', nativeEvent: {}, preventDefault() {} }))
  assert.equal(root.root.findByType('dialog').findByType('h3').children[0], '林渊')
  await press('回到原文')
  assert.equal(prose().value, before)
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
  assert.equal(
    root.root.findByProps({ role: 'combobox', 'aria-label': '埋设章节' }).props.value,
    book.chapters[0].title,
  )
  await press('取消')
  await press('写作')
})

test('appearance is scoped to this panel and keeps all five modes across renders', async () => {
  const theme = () => root.root.findByProps({ className: 'dnp-root' }).props['data-novel-theme']
  const before = read()
  const count = saves.length
  assert.equal(theme(), 'light')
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
  await press('本地提醒时间')
  const field = (name, value) =>
    act(() => root.root.findByProps({ 'aria-label': name }).props.onChange({ target: { value } }))
  field('提醒日期', '2099-02-29')
  assert.equal(btn('确认时间').props.disabled, true)
  field('提醒日期', '2099-11-11')
  field('提醒小时', '24')
  assert.equal(btn('确认时间').props.disabled, true)
  field('提醒小时', '12')
  field('提醒分钟', '00')
  assert.equal(btn('确认时间').props.disabled, false)
  act(() => root.root.findByType('form').props.onSubmit({ preventDefault() {} }))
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
  const reminder = root.root
    .findAllByType('button')
    .find((x) => x.props['aria-label']?.startsWith('查看提醒 '))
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
  await press('发布作品')
  const selected = root.root.findByProps({ role: 'option', 'aria-selected': true })
  assert.equal(selected.props['aria-label'], '书架新标题')
  act(() => root.root.findByProps({ role: 'option', 'aria-label': second.book.title }).props.onClick())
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
  await press('发布作品')
  act(() => root.root.findByProps({ role: 'option', 'aria-label': '书架新标题' }).props.onClick())
  await settle()
  mode = ''
  assert.equal(bookSelect().value, active)
  assert.equal(preview(), original)
})

test('theme pickers support grouped options, keyboard selection and escape without committing', async () => {
  assert.equal(root.root.findAllByType('select').length, 0)
  await press('发布作品')
  const key = (key) =>
    act(() =>
      btn('发布作品').parent.props.onKeyDown({
        key,
        nativeEvent: {},
        preventDefault() {},
        stopPropagation() {},
      }),
    )
  const before = btn('发布作品').props.value
  const options = root.root.findAllByProps({ role: 'option' })
  assert.equal(options.length, 2)
  const move = options[0].props['aria-selected'] ? 'End' : 'Home'
  key(move)
  key('Escape')
  assert.equal(btn('发布作品').props.value, before)
  assert.equal(btn('发布作品').props['aria-expanded'], false)
  await press('发布作品')
  key(move)
  key('Enter')
  await settle()
  assert.equal(btn('发布作品').props.value, bookId)
  await press('发布章节')
  assert.equal(root.root.findAllByProps({ className: 'ns-group-title' }).length, 2)
  assert.equal(root.root.findAllByProps({ role: 'option', 'aria-selected': true }).length, 1)
  assert.equal(root.root.findAllByProps({ role: 'option' }).length, 3)
})
