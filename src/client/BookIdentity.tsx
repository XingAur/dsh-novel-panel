import { useEffect, useRef, useState } from 'react'
import { BookImage, ImagePlus } from 'lucide-react'
import type { BookData, LibraryBookSummary } from '../shared/types.ts'
import { rpcCall } from './api.ts'
import { StudioDialog } from './StudioDialog.tsx'

type Entry = Pick<LibraryBookSummary, 'id' | 'title' | 'cover'>
function useCover(book: Entry) {
  const [image, show] = useState<string | null>(null)
  const [failed, fail] = useState(false)
  useEffect(() => {
    let active = true
    show(null)
    fail(false)
    if (book.cover)
      void rpcCall<string | null>('cover.get', { bookId: book.id })
        .then((value) => {
          if (active) show(value)
        })
        .catch(() => {
          if (active) fail(true)
        })
    return () => {
      active = false
    }
  }, [book.id, book.cover])
  return { image, failed }
}

export function BookCover({ book }: { book: Entry }) {
  const { image, failed } = useCover(book)
  return image ? (
    <img className="ns-book-cover" src={image} alt={book.title + '封面'} />
  ) : (
    <span className="ns-type-cover" aria-hidden="true">
      <strong>{book.title}</strong>
      <small>{failed ? '重新上传' : book.cover ? '加载中' : '上传封面'}</small>
    </span>
  )
}

async function fileData(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 3 * 1024 * 1024)
    throw new Error('请选择 3 MB 以内的 JPG、PNG 或 WebP 图片')
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('读取图片失败'))
    reader.readAsDataURL(file)
  })
  const preview = new Image()
  preview.src = url
  await preview.decode().catch(() => {
    throw new Error('无法识别这张图片，请换一张')
  })
  return url
}

export function BookIdentity({
  book,
  close,
  saved,
}: {
  book: Entry
  close: () => void
  saved: (book: BookData) => void
}) {
  const [name, rename] = useState(book.title)
  const { image, failed } = useCover(book)
  const [cover, setCover] = useState<string | null>()
  const [error, warn] = useState('')
  const [busy, lock] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const src = cover === undefined ? image : cover
  const exists = cover === undefined ? !!book.cover : !!cover
  async function choose(f: File) {
    warn('')
    lock(true)
    try {
      setCover(await fileData(f))
    } catch (e) {
      warn((e as Error).message)
    } finally {
      lock(false)
    }
  }
  async function submit() {
    if (busy || !name.trim()) return
    lock(true)
    warn('')
    try {
      const res = await rpcCall<{ book: BookData }>('book.mutate', {
        bookId: book.id,
        action: 'update-identity',
        base: { title: book.title, cover: book.cover },
        title: name.trim(),
        cover,
      })
      saved(res.book)
    } catch (e) {
      const msg = (e as Error).message
      warn(msg.includes('update-identity') ? '请先从托盘退出并重新启动 DSH，加载支持封面的小说服务。' : msg)
    } finally {
      lock(false)
    }
  }
  return (
    <StudioDialog title="书名与封面" icon={<BookImage size={19} />} close={close} busy={busy}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div className="ns-write-body ns-form-stack">
          <label>
            书名
            <input
              className="dnp-input"
              data-select=""
              value={name}
              disabled={busy}
              onChange={(e) => rename(e.target.value)}
            />
          </label>
          <div className="ns-line ns-cover-field">
            <button type="button" aria-label="选择封面文件" disabled={busy} onClick={() => file.current?.click()}>
              {src ? <img src={src} alt="封面预览" /> : <ImagePlus size={26} />}
            </button>
            <div>
              <strong>作品封面</strong>
              <p>
                {failed && cover === undefined
                  ? '原封面无法读取，可重新上传。'
                  : '建议使用 3:4 竖图，支持 JPG、PNG、WebP，最大 3 MB。'}
              </p>
              <input
                ref={file}
                hidden
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f) void choose(f)
                }}
              />
              <div className="dnp-actions">
                <button type="button" className="dnp-btn" disabled={busy} onClick={() => file.current?.click()}>
                  {exists ? '更换封面' : '上传封面'}
                </button>
                {exists && (
                  <button
                    type="button"
                    className="dnp-btn dnp-btn-danger"
                    disabled={busy}
                    onClick={() => {
                      setCover(null)
                      warn('')
                    }}
                  >
                    移除
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
        {error && (
          <p role="alert" className="ns-write-error">
            {error}
          </p>
        )}
        <footer className="dnp-actions">
          <button className="dnp-btn" type="button" disabled={busy} onClick={close}>
            取消
          </button>
          <button
            className="dnp-btn dnp-btn-primary"
            disabled={busy || !name.trim() || (name.trim() === book.title && cover === undefined)}
          >
            保存更改
          </button>
        </footer>
      </form>
    </StudioDialog>
  )
}
