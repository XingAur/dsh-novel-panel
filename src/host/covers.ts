import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { atomic, hash, noLink } from './files.ts'
import { bookDirOf } from './storage.ts'
import type { BookData } from '../shared/types.ts'

const limit = 3 * 1024 * 1024
function identify(bytes: Buffer) {
  if (bytes.length > limit || bytes.length < 24) throw new Error('封面文件无效或超过 3 MB')
  if (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' && bytes.toString('latin1', 12, 16) === 'IHDR')
    return 'png'
  if (bytes.subarray(0, 3).toString('hex') === 'ffd8ff') return 'jpeg'
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'webp'
  throw new Error('请使用 JPG、PNG 或 WebP 封面')
}

export async function storeCover(book: BookData, value: unknown) {
  if (value === null) {
    delete book.cover
    return
  }
  if (typeof value !== 'string' || value.length > 4 * 1024 * 1024 + 32) throw new Error('封面不能超过 3 MB')
  const bytes = Buffer.from(value.slice(value.indexOf(',') + 1), 'base64')
  const format = identify(bytes)
  if (value !== 'data:image/' + format + ';base64,' + bytes.toString('base64'))
    throw new Error('封面格式与内容不一致')
  const name = 'cover-' + hash(bytes) + '.' + format
  // Write the image before publishing the reference so a failed edit leaves the previous cover usable.
  await atomic(join(bookDirOf(book.id), name), bytes)
  book.cover = name
}

export async function loadCover(book: BookData) {
  const name = book.cover
  if (!name) return null
  if (!/^cover-[a-f0-9]{64}\.(jpeg|png|webp)$/.test(name)) throw new Error('封面文件名无效')
  const path = join(bookDirOf(book.id), name)
  await noLink(path)
  const info = await stat(path)
  if (!info.isFile() || info.size > limit) throw new Error('封面文件无效')
  const bytes = await readFile(path)
  const format = identify(bytes)
  if ('cover-' + hash(bytes) + '.' + format !== name) throw new Error('封面文件已更改，请重新上传')
  return 'data:image/' + format + ';base64,' + bytes.toString('base64')
}
