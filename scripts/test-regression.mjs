import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, existsSync, rmSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { dispatchNovelAction as call } from '../lib/index.js'
const dir = (process.env.DSH_NOVEL_DATA_DIR = mkdtempSync(join(tmpdir(), 'novel-regression-')))
test.after(() => rmSync(dir, { recursive: true, force: true }))
async function fixture() {
  const { book } = await call('books', { action: 'seed-demo' })
  const bookId = book.id,
    chapterId = book.chapters[0].id
  const args = { bookId, chapterId }
  const get = () => call('chapter.get', args)
  const save = (res, text) => call('chapter.save', { ...args, revision: res.revision, content: text })
  return { args, get, save, book, root: join(dir, bookId), file: join(dir, bookId, 'chapters', chapterId + '.md') }
}
test('missing content, missing revision, stale text and stale metadata never overwrite', async () => {
  const { args, get, save, file, root } = await fixture()
  const a = await get()
  await assert.rejects(call('chapter.save', { ...args, revision: a.revision, meta: { title: 'only' } }))
  await assert.rejects(call('chapter.save', { ...args, content: 'bad' }))
  assert.equal((await get()).content, a.content)
  writeFileSync(file, 'agent')
  await assert.rejects(save(a, 'user'), /CONFLICT/)
  const b = await get()
  const path = join(root, 'book.json'),
    obj = JSON.parse(readFileSync(path))
  obj.chapters[0].summary = 'agent summary'
  writeFileSync(path, JSON.stringify(obj))
  await assert.rejects(save(b, 'user'), /CONFLICT/)
  assert.equal(readFileSync(file, 'utf8'), 'agent')
  await save(await get(), '')
  assert.equal((await get()).content, '')
})
test('concurrent edits serialized and history contains pre-save full snapshot', async () => {
  const { args, get, save } = await fixture()
  const a = await get()
  const result = await Promise.allSettled([save(a, '甲'), save(a, '乙')])
  assert.deepEqual(
    result.map((r) => r.status),
    ['fulfilled', 'rejected'],
  )
  const [entry] = await call('history.list', args)
  const old = await call('history.get', { ...args, key: entry.id })
  assert.equal(old.content, a.content)
  assert.deepEqual(old.chapter, a.chapter)
  assert.equal((await get()).content, '甲')
})
test('BOM, malformed or missing files and failed export', async () => {
  const { args, root, file } = await fixture()
  const path = join(root, 'bible.json'),
    original = readFileSync(path, 'utf8')
  const add = () => call('bible', { ...args, action: 'upsert', section: 'characters', item: { name: '新人物' } })
  writeFileSync(path, '\uFEFF' + original)
  assert.equal((await add()).bible.characters.length, 4)
  for (const bad of ['{', '{}', 'null']) {
    writeFileSync(path, bad)
    await assert.rejects(add())
    assert.equal(readFileSync(path, 'utf8'), bad)
  }
  writeFileSync(path, original)
  renameSync(file, file + '.bak')
  await assert.rejects(call('export', args), /ENOENT/)
  renameSync(path, path + '.bak')
  await assert.rejects(add(), /ENOENT/)
  assert.equal(existsSync(path), false)
})
test('registered books and chapters are restorable, unrelated directories stay untouched', async () => {
  const { args, get, root } = await fixture(),
    a = await get()
  mkdirSync(join(dir, 'backup'))
  await assert.rejects(call('books', { action: 'delete', bookId: 'backup' }))
  assert.ok(existsSync(join(dir, 'backup')))
  await assert.rejects(call('book.mutate', { ...args, chapterId: 'other', action: 'delete-chapter' }))
  await call('book.mutate', { ...args, action: 'delete-chapter' })
  assert.equal((await call('trash.chapters', args))[0].id, args.chapterId)
  await call('trash.restore-chapter', args)
  assert.deepEqual(await get(), a)
  await call('books', { ...args, action: 'delete' })
  assert.ok(!existsSync(root))
  assert.equal((await call('trash.books', {}))[0].id, args.bookId)
  await call('trash.restore-book', args)
  assert.deepEqual(await get(), a)
})
test('book order matches tree, export, import, context and cross-volume moves', async () => {
  const { args, book } = await fixture()
  const inserted = await call('book.mutate', {
    ...args,
    action: 'add-chapter',
    volumeId: book.volumes[0].id,
    title: '补章',
  })
  assert.equal(inserted.book.chapters[2].title, '补章')
  const query = { ...args, chapterId: inserted.chapter.id }
  const pack = await call('context-pack', query)
  assert.doesNotMatch(pack.markdown, /第三章 破庙反杀/)
  assert.match(pack.markdown, /第二章 山道截杀/)
  await call('import-txt', { ...args, text: '补章正文' })
  const result = await call('export', args)
  assert.equal(result.content.match(/^## 第一卷/gm).length, 1)
  assert.ok(result.content.indexOf('补章正文') < result.content.indexOf('## 第二卷'))
  const moved = await call('book.mutate', {
    ...args,
    action: 'move-chapter',
    chapterId: book.chapters[2].id,
    direction: 'up',
  })
  assert.equal(moved.book.chapters.at(-1).volumeId, book.volumes[0].id)
})
test('context uses historical state and scope, bounded estimated token count', async () => {
  const { args, book } = await fixture()
  const pack = await call('context-pack', args)
  assert.match(pack.markdown, /位置：青云宗后山/)
  assert.doesNotMatch(pack.markdown, /山门外三十里·破庙|青云宗执事堂内鬼身份/)
  const later = await call('context-pack', { ...args, chapterId: book.chapters[1].id })
  assert.match(later.markdown, /位置：山门外三十里·破庙/)
  const small = await call('context-pack', { ...args, tokenBudget: 256 })
  assert.ok(small.estimatedTokens <= 256 && small.omissions.length > 0)
  const { bible } = await call('book.get', args)
  const c = bible.characters[0]
  const update = await call('bible', {
    ...args,
    base: bible,
    section: 'characters',
    action: 'upsert',
    item: { ...c, state: { ...c.state, lastUpdatedChapter: args.chapterId, location: '山顶' } },
  })
  assert.equal(update.bible.characters[0].history[args.chapterId].location, '山顶')
  assert.match((await call('context-pack', args)).markdown, /位置：山顶/)
  await assert.rejects(call('bible', { ...args, base: bible, action: 'delete', section: 'characters', id: c.id }))
})
test('search and candidate archive leave the original untouched', async () => {
  const { args, get } = await fixture(),
    a = await get()
  assert.equal((await call('search', { ...args, key: '石阶' }))[0].id, args.chapterId)
  const empty = await call('suggestion.get', args)
  assert.equal(empty.content, null)
  writeFileSync(empty.file, '候选文本')
  const proposal = await call('suggestion.get', args)
  await assert.rejects(call('suggestion.discard', { ...args, key: 'wrong' }))
  await call('suggestion.discard', { ...args, key: proposal.hash })
  assert.deepEqual(await get(), a)
})

test('book and volume rename preserve manuscript. Cover files are validated, indexed and removable', async () => {
  const { args, root, book, get } = await fixture()
  const old = await get()
  const image =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
  const edit = (base, cover, title = '新书名') =>
    call('book.mutate', { ...args, action: 'update-identity', title, base, cover })
  await assert.rejects(edit(book, 'data:image/svg+xml;base64,AAAA'))
  await assert.rejects(edit(book, image.replace('png', 'jpeg')))
  await assert.rejects(edit(book, 'x'.repeat(4 * 1024 * 1024 + 33)))
  await assert.rejects(edit(book, image, '   '))
  const { book: updated } = await edit(book, image)
  assert.equal(updated.title, '新书名')
  assert.equal((await call('library', {})).library.books.find((b) => b.id === book.id).cover, updated.cover)
  assert.equal(await call('cover.get', args), image)
  assert.equal(readFileSync(join(root, updated.cover)).toString('base64'), image.split(',')[1])
  await assert.rejects(edit(book, null), /变更/)
  const base = updated.volumes[0]
  const change = () =>
    call('book.mutate', { ...args, action: 'update-volume', base, volumeId: base.id, title: '新卷名' })
  const { book: renamed } = await change()
  assert.equal(renamed.volumes[0].summary, base.summary)
  assert.equal(renamed.volumes[0].title, '新卷名')
  await assert.rejects(change(), /变更/)
  await edit(renamed, null)
  assert.equal(await call('cover.get', args), null)
  assert.equal((await get()).content, old.content)
  writeFileSync(join(root, 'book.json'), JSON.stringify({ ...renamed, cover: '../library.json' }))
  await assert.rejects(call('cover.get', args), /封面文件名/)
})
