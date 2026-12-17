#!/usr/bin/env node
/**
 * End-to-end contract and API test for the built host bundle (`lib/index.js`).
 */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import test from 'node:test'

const tmpDataDir = mkdtempSync(join(tmpdir(), 'dsh-novel-test-'))
process.env.DSH_NOVEL_DATA_DIR = tmpDataDir

const hostMod = await import(new URL('../lib/index.js', import.meta.url))

const routes = new Map()
const fetchRoutes = new Map()
let mockRejection = undefined

const mockWebServer = {
  register({ path, handler }) {
    routes.set(path, handler)
    return () => routes.delete(path)
  },
}

const mockCtx = {
  logger: {
    info: () => {},
    error: () => {},
  },
  effect(fn) {
    return fn()
  },
  get(name) {
    return name === 'webServer' ? mockWebServer : undefined
  },
  connection: {
    requestRejection: () => mockRejection,
    fetch: {
      register(route) {
        fetchRoutes.set(route.path, route)
        return () => fetchRoutes.delete(route.path)
      },
    },
  },
  webServer: mockWebServer,
}

hostMod.apply(mockCtx)

async function callApi(method, pathWithQuery, body, headers = {}) {
  const url = new URL(pathWithQuery, 'http://127.0.0.1:3000')
  const handler = routes.get(url.pathname)
  assert.ok(handler, `route not registered: ${url.pathname}`)

  const payload = body === undefined ? '' : JSON.stringify(body)
  const req = Readable.from(payload ? [Buffer.from(payload, 'utf8')] : [])
  req.method = method
  req.url = pathWithQuery
  req.headers = { host: '127.0.0.1:3000', ...headers }

  let statusCode = 200
  let resHeaders = {}
  const chunks = []
  const res = {
    headersSent: false,
    writeHead(code, hdrs = {}) {
      statusCode = code
      resHeaders = hdrs
      this.headersSent = true
    },
    end(chunk) {
      if (chunk !== undefined) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)))
    },
  }

  await handler(req, res)
  const text = Buffer.concat(chunks).toString('utf8')
  const contentType = String(resHeaders['content-type'] ?? '')
  const json = contentType.includes('application/json') && text ? JSON.parse(text) : undefined
  return { status: statusCode, headers: resHeaders, text, json }
}

test('security gates: unauthorized and cross-origin mutating requests rejected', async () => {
  mockRejection = 401
  const r1 = await callApi('GET', '/api/novel/library')
  assert.equal(r1.status, 401)
  mockRejection = undefined

  const r2 = await callApi('POST', '/api/novel/books', { action: 'create', title: 'Bad' }, {
    origin: 'https://evil.example.com',
  })
  assert.equal(r2.status, 403)

  const r3 = await callApi('POST', '/api/novel/books', { action: 'create', title: 'Bad' }, {
    'sec-fetch-site': 'cross-site',
  })
  assert.equal(r3.status, 403)
})

test('full novel workflow: book, bible, threads, entity detection, context pack, import/export', async () => {
  // 1. Create book
  const created = await callApi('POST', '/api/novel/books', {
    action: 'create',
    title: '青冥问道',
    genre: '仙侠',
    blurb: '少年持残玉入青冥。',
    targetWords: 300000,
  })
  assert.equal(created.status, 200)
  const bookId = created.json.book.id
  const ch1Id = created.json.book.chapters[0].id

  // 2. Add character with alias + dynamic state ledger, world entry, and plot thread
  const cRes = await callApi('POST', '/api/novel/bible', {
    bookId,
    section: 'characters',
    action: 'upsert',
    item: {
      name: '林渊',
      aliases: '林师兄, 渊儿',
      role: 'protagonist',
      faction: '青云宗',
      profile: '出身寒微，心性沉稳。',
      voiceStyle: '寡言克制，言简意赅',
      state: {
        location: '外门后山',
        levelOrStatus: '炼气七层，左臂轻伤',
        inventory: '裂纹玉佩',
        relationships: '与苏清初识',
      },
    },
  })
  assert.equal(cRes.status, 200)
  assert.equal(cRes.json.bible.characters.length, 1)

  const wRes = await callApi('POST', '/api/novel/bible', {
    bookId,
    section: 'world',
    action: 'upsert',
    item: {
      category: 'item',
      name: '青冥玉佩',
      aliases: '裂纹玉佩',
      summary: '蕴含古修神念的残缺法宝',
    },
  })
  assert.equal(wRes.status, 200)

  const tRes = await callApi('POST', '/api/novel/threads', {
    bookId,
    action: 'upsert',
    item: {
      title: '玉佩裂纹异响',
      detail: '每逢月圆裂纹会渗出寒气',
      plantedAt: '第一章',
      targetAt: '第二章',
      relatedCharacters: '林渊',
    },
  })
  assert.equal(tRes.status, 200)

  // 3. Save chapter 1 prose mentioning alias "林师兄" and "裂纹玉佩"
  const save1 = await callApi('POST', '/api/novel/chapter', {
    bookId,
    chapterId: ch1Id,
    revision: (await callApi('GET','/api/novel/chapter?book='+bookId+'&chapter='+ch1Id)).json.revision,
    content: '夜雨初歇，林师兄握紧怀中那枚裂纹玉佩，望向山门之外的云海。',
    meta: {
      title: '第一章 雨夜启程',
      status: 'done',
      goal: '展示主角处境并引出玉佩异象',
      outline: '后山练剑 -> 玉佩震动 -> 决定下山',
      hook: '山道尽头出现陌生黑衣人',
      summary: '林渊在后山发现裂纹玉佩异动，遂决定下山查明真相。',
    },
  })
  assert.equal(save1.status, 200)
  assert.ok(save1.json.chapter.words > 20)
  assert.equal(save1.json.detected.characterIds.length, 1)
  assert.equal(save1.json.detected.worldIds.length, 1)
  assert.equal(save1.json.detected.threadIds.length, 1)

  // 4. Add chapter 2 and generate AI context pack (also write to file)
  const addCh2 = await callApi('POST', '/api/novel/book', {
    bookId,
    action: 'add-chapter',
    title: '第二章 山道遇袭',
    goal: '首次实战检验炼气七层实力',
    outline: '遭遇黑衣人拦截 -> 借地形反杀',
    hook: '黑衣人遗落一枚青云宗令牌',
  })
  assert.equal(addCh2.status, 200)
  const ch2Id = addCh2.json.chapter.id

  const pack = await callApi('POST', '/api/novel/context-pack', {
    bookId,
    chapterId: ch2Id,
    includeStyleGuide: true,
    prevSummariesCount: 3,
    includePrevTailChars: 200,
    includeOutline: true,
    includeCharacters: true,
    includeWorld: true,
    includeOpenThreads: true,
    writeToFile: true,
  })
  assert.equal(pack.status, 200)
  assert.ok(pack.json.markdown.includes('第一章 雨夜启程'))
  assert.ok(pack.json.markdown.includes('炼气七层，左臂轻伤'))
  assert.ok(pack.json.markdown.includes('玉佩裂纹异响'))
  assert.ok(pack.json.writtenPath)
  assert.equal(readFileSync(pack.json.writtenPath, 'utf8'), pack.json.markdown)

  // 5. Import TXT with automatic chapter splitting
  const imp = await callApi('POST', '/api/novel/import-txt', {
    bookId,
    text: '第三章 古镇客栈\n风雪夜归人。\n\n第四章 暗流涌动\n酒楼之中杀机四伏。',
  })
  assert.equal(imp.status, 200)
  assert.equal(imp.json.importedCount, 2)
  assert.equal(imp.json.book.chapters.length, 4)

  // 6. Export Markdown & TXT
  const expMd = await callApi('GET', `/api/novel/export?book=${bookId}&format=md`)
  assert.equal(expMd.status, 200)
  assert.ok(expMd.text.includes('# 青冥问道'))
  assert.ok(expMd.text.includes('### 第三章 古镇客栈'))

  // 7. Reject path traversal IDs
  const bad = await callApi('GET', '/api/novel/book?id=../evil')
  assert.equal(bad.status, 400)

  // 8. Seed demo book via HTTP and verify shared /api/novel fetch route (Electron IPC envelope)
  const demo = await callApi('POST', '/api/novel/books', { action: 'seed-demo' })
  assert.equal(demo.status, 200)
  assert.equal(demo.json.book.chapters.length, 3)

  const sharedRoute = fetchRoutes.get('/api/novel')
  assert.ok(sharedRoute, '/api/novel shared fetch route not registered')
  const callShared = async (endpoint, payload = {}) => {
    const req = new Request('http://127.0.0.1/api/novel', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        type: 'client-request',
        rpcId: 'rpc-test-1',
        method: 'novel',
        payload: { endpoint, payload },
      }),
    })
    const res = await sharedRoute.fetch(req)
    assert.equal(res.status, 200)
    return await res.json()
  }

  const rpcLib = await callShared('library')
  assert.equal(rpcLib.type, 'server-response')
  assert.equal(rpcLib.rpcId, 'rpc-test-1')
  assert.equal(rpcLib.result.ok, true)
  assert.ok(rpcLib.result.value.library.books.length >= 2)

  const rpcExp = await callShared('export', { bookId: demo.json.book.id, format: 'md' })
  assert.equal(rpcExp.result.ok, true)
  assert.ok(rpcExp.result.value.content.includes('# 青冥问道（示例）'))
})

test.after(() => {
  rmSync(tmpDataDir, { recursive: true, force: true })
})
