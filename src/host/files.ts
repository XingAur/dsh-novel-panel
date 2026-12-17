import { AsyncLocalStorage } from 'node:async_hooks'
import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

export const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex')
export const missing = (error: unknown) => (error as NodeJS.ErrnoException)?.code === 'ENOENT'
const reads = new AsyncLocalStorage<Map<string, string | null>>()

// Serialize mutations across books because they share library.json. Keep external
// file revisions per request, including a missing library on first initialization.
let tail = Promise.resolve()
export function serialize<T>(fn: () => Promise<T>) {
  const run = tail.then(() => reads.run(new Map(), fn))
  tail = run.then(
    () => {},
    () => {},
  )
  return run
}

export async function noLink(path: string) {
  try {
    if ((await lstat(path)).isSymbolicLink()) throw new Error('拒绝操作链接目录或文件 ' + path)
  } catch (error) {
    if (!missing(error)) throw error
  }
}

export async function readText(path: string): Promise<string> {
  try {
    await noLink(path)
    const bytes = await readFile(path)
    const raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    const token = hash(raw)
    const tracked = reads.getStore()
    if (tracked?.has(path) && tracked.get(path) !== token) throw new Error('CONFLICT 文件已被其他程序修改 ' + path)
    tracked?.set(path, token)
    return raw
  } catch (error) {
    if (missing(error)) {
      const tracked = reads.getStore()
      if (tracked?.get(path)) throw new Error('CONFLICT 文件已被移除 ' + path)
      tracked?.set(path, null)
    }
    throw error
  }
}

export async function readJsonFile<T>(path: string, fallback?: T): Promise<T> {
  const raw = await readText(path).catch((error) => {
    if (missing(error) && fallback !== undefined) return undefined
    throw error
  })
  if (raw === undefined) return fallback!
  try {
    return JSON.parse(raw.replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('JSON 解析失败，已停止写入 ' + path)
  }
}

export async function assertUnchanged(path: string) {
  const expected = reads.getStore()?.get(path)
  if (expected === undefined) return
  const current = await readFile(path, 'utf8')
    .then(hash)
    .catch((error) => {
      if (missing(error)) return null
      throw error
    })
  if (current !== expected) throw new Error('CONFLICT 文件已被其他程序修改 ' + path)
}

export async function atomic(path: string, text: string | Uint8Array) {
  await mkdir(dirname(path), { recursive: true })
  await noLink(dirname(path))
  await noLink(path)
  const tmp = path + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(tmp, text, { flag: 'wx', flush: true })
    await assertUnchanged(path)
    await rename(tmp, path)
    reads.getStore()?.set(path, hash(text))
  } finally {
    await rm(tmp, { force: true })
  }
}
export const writeJsonAtomic = (path: string, value: unknown) =>
  atomic(path, JSON.stringify(value, null, 2) + '\n')
