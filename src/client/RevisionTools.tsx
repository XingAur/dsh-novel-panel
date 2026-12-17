import { label as translate } from './labels.ts'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { diffLines } from 'diff'
import MarkdownIt from 'markdown-it'
import type { ChapterMeta } from '../shared/types.ts'
import { rpcCall } from './api.ts'
import { fields, type Meta, type BufferState } from './useDraft.ts'

const md = new MarkdownIt({ html: false, breaks: true, linkify: false })
md.disable(['image', 'link', 'autolink'])
export function Preview({ text }: { text: string }) {
  return <div className="dnp-reading" dangerouslySetInnerHTML={{ __html: md.render(text) }} />
}

export function Dialog({ title, close, children }: { title: string; close?: () => void; children: ReactNode }) {
  return (
    <div className="dnp-veil">
      <section role="dialog" aria-modal="true" aria-label={title} className="dnp-dialog">
        <header>
          <strong>{title}</strong>
          {close && (
            <button className="dnp-btn" onClick={close}>
              {translate('关闭')}
            </button>
          )}
        </header>
        {children}
      </section>
    </div>
  )
}

export function changes(before: string, after: string) {
  const parts = diffLines(before, after, { timeout: 250, maxEditLength: 2500 })
  if (!parts) return [{ before, after, changed: true }]
  const spans: { before: string; after: string; changed: boolean }[] = []
  for (const part of parts) {
    if (!part.added && !part.removed) {
      spans.push({ before: part.value, after: part.value, changed: false })
      continue
    }
    // Adjacent replacements are separated into independently selectable lines.
    if (part.removed) spans.push({ before: part.value, after: '', changed: true })
    else if (spans.at(-1)?.changed && spans.at(-1)?.after === '') spans.at(-1)!.after = part.value
    else spans.push({ before: '', after: part.value, changed: true })
  }
  return spans.flatMap((span) => {
    if (!span.changed) return [span]
    const a = span.before.match(/[^\n]*\n|[^\n]+$/g) ?? []
    const b = span.after.match(/[^\n]*\n|[^\n]+$/g) ?? []
    if (Math.max(a.length, b.length) > 400) return [span]
    return Array.from({ length: Math.max(a.length, b.length) }, (_, i) => ({
      before: a[i] ?? '',
      after: b[i] ?? '',
      changed: true,
    }))
  })
}

type CompareProps = {
  draft: BufferState
  right: string
  meta?: Meta
  apply: (content: string, meta: Meta) => void
  conflict?: boolean
}
export function Compare({ draft, right, meta, apply, conflict }: CompareProps) {
  const spans = useMemo(() => changes(draft.content, right), [draft.content, right])
  const [picked, setPicked] = useState<number[]>([])
  const [useMeta, setUseMeta] = useState(false)
  const hasMeta = meta && JSON.stringify(meta) !== JSON.stringify(draft.meta)
  return (
    <>
      <div className="dnp-actions">
        <button className="dnp-btn" onClick={() => apply(draft.content, draft.meta)}>
          {conflict ? translate('保留本地草稿') : translate('保留原稿')}
        </button>
        <button className="dnp-btn" onClick={() => apply(right, meta ?? draft.meta)}>
          {conflict ? translate('采用磁盘版本') : translate('全部采用')}
        </button>
        <button
          className="dnp-btn dnp-btn-primary"
          disabled={!picked.length && !useMeta}
          onClick={() =>
            apply(
              spans.map((p, i) => (picked.includes(i) ? p.after : p.before)).join(''),
              useMeta && meta ? meta : draft.meta,
            )
          }
        >
          {translate('采用所选改动')} ({picked.length})
        </button>
      </div>
      <div className="dnp-compare">
        <b />
        <b>{translate('本地稿')}</b>
        <b>{conflict ? translate('磁盘稿') : translate('待采用稿')}</b>
      </div>
      {hasMeta && (
        <label className="dnp-compare">
          <input type="checkbox" checked={useMeta} onChange={(e) => setUseMeta(e.target.checked)} />
          <pre>{JSON.stringify(draft.meta, null, 2)}</pre>
          <pre>{JSON.stringify(meta, null, 2)}</pre>
        </label>
      )}
      {spans.map((p, i) =>
        p.changed ? (
          <label className="dnp-compare" key={i}>
            <input
              type="checkbox"
              checked={picked.includes(i)}
              onChange={(e) => setPicked(e.target.checked ? [...picked, i] : picked.filter((k) => k !== i))}
            />
            <pre>{p.before || '∅'}</pre>
            <pre>{p.after || '∅'}</pre>
          </label>
        ) : (
          <pre key={i}>{p.before}</pre>
        ),
      )}
    </>
  )
}
export function Conflict(props: CompareProps) {
  return (
    <Dialog title={translate('本地草稿与磁盘版本不同')}>
      <p>已暂停自动保存。勾选要从右侧采用的改动，放弃本地稿前请确认内容。</p>
      <Compare {...props} conflict />
    </Dialog>
  )
}

type Row = { id: string; title: string; excerpt?: string }
type ToolProps = {
  initialQuery?: string
  mode: 'history' | 'suggestion' | 'trash' | 'search'
  bookId?: string
  draft: BufferState | null
  close: () => void
  apply: CompareProps['apply']
  reload: () => void
  jump: (id: string) => void
}
export function RevisionTools({ mode, initialQuery = '', bookId, draft, close, apply, reload, jump }: ToolProps) {
  const [rows, list] = useState<Row[]>([])
  const [books, bookList] = useState<Row[]>([])
  const [candidate, set] = useState<{
    content: string | null
    chapter?: ChapterMeta
    file?: string
    hash?: string
  }>()
  const [query, change] = useState(initialQuery)
  const [searched, setSearched] = useState(false)
  const [busy, lock] = useState(false)
  const [error, warn] = useState('')
  const payload = { bookId, chapterId: draft?.chapterId }
  async function run(fn: () => Promise<void>) {
    if (busy) return
    lock(true)
    warn('')
    try {
      await fn()
    } catch (e) {
      warn(String(e))
    } finally {
      lock(false)
    }
  }
  async function search() {
    list(await rpcCall('search', { bookId, key: query }))
    setSearched(true)
  }
  useEffect(() => {
    void run(async () => {
      if (mode === 'search' && initialQuery) await search()
      else if (mode === 'trash') {
        bookList(await rpcCall('trash.books'))
        if (bookId) list(await rpcCall('trash.chapters', payload))
      } else if (mode === 'history') list(await rpcCall('history.list', payload))
      else if (mode === 'suggestion') set(await rpcCall('suggestion.get', payload))
    })
  }, [])
  return (
    <Dialog
      title={
        {
          history: translate('章节历史 · 最近 100 次'),
          suggestion: translate('AI 候选稿'),
          trash: translate('回收站'),
          search: translate('全书搜索'),
        }[mode]
      }
      close={close}
    >
      {mode === 'search' && (
        <form
          className="dnp-actions"
          onSubmit={(e) => {
            e.preventDefault()
            void run(search)
          }}
        >
          <input
            autoFocus
            className="dnp-input"
            style={{ flex: 1 }}
            value={query}
            disabled={busy}
            onChange={(e) => {
              change(e.target.value)
              setSearched(false)
              list([])
            }}
            placeholder="搜索正文、标题、细纲和摘要，最多显示 100 章"
          />
          <button disabled={busy} className="dnp-btn">
            {translate('搜索')}
          </button>
        </form>
      )}
      {mode === 'search' && !busy && !error && searched && rows.length === 0 && <p>没有找到匹配的章节</p>}
      {mode === 'history' && rows.length > 0 && (
        <select
          className="dnp-select"
          disabled={busy}
          defaultValue=""
          onChange={(e) => {
            const key = e.target.value
            set(undefined)
            if (key) void run(async () => set(await rpcCall('history.get', { ...payload, key })))
          }}
        >
          <option value="">{translate('选择历史版本进行对比')}</option>
          {rows.map((r) => (
            <option key={r.id} value={r.id}>
              {r.title}
            </option>
          ))}
        </select>
      )}
      {mode === 'trash' &&
        books.map((b) => (
          <button
            className="dnp-btn"
            disabled={busy}
            key={b.id}
            onClick={() =>
              void run(async () => {
                await rpcCall('trash.restore-book', { bookId: b.id })
                reload()
              })
            }
          >
            恢复作品《{b.title}》
          </button>
        ))}
      {(mode === 'trash' || mode === 'search') &&
        rows.map((r) => (
          <button
            className="dnp-btn"
            style={{ whiteSpace: 'normal', textAlign: 'left' }}
            disabled={busy}
            key={r.id}
            onClick={() =>
              mode === 'search'
                ? jump(r.id)
                : void run(async () => {
                    await rpcCall('trash.restore-chapter', { bookId, chapterId: r.id })
                    reload()
                  })
            }
          >
            {mode === 'trash' ? '恢复本书章节 · ' : ''}
            {r.title} {r.excerpt}
          </button>
        ))}
      {candidate?.file && (
        <>
          <p>
            {candidate.content == null
              ? '暂无候选稿。可在 AI 助手中选择「自动写本章」，也可以让 Agent 将完整候选稿写入下方路径。'
              : '左侧为原稿，右侧为候选稿。可逐段勾选，也可回到「自动写本章」继续修改候选稿。'}
          </p>
          <code style={{ overflowWrap: 'anywhere' }}>{candidate.file}</code>
          {candidate.hash && (
            <button
              className="dnp-btn"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await rpcCall('suggestion.discard', { ...payload, key: candidate.hash })
                  close()
                })
              }
            >
              {translate('归档候选稿')}
            </button>
          )}
        </>
      )}
      {candidate?.content != null && draft && (
        <Compare
          key={candidate.chapter?.updatedAt ?? candidate.hash}
          draft={draft}
          right={candidate.content}
          meta={candidate.chapter && fields(candidate.chapter)}
          apply={apply}
        />
      )}
      {busy ? '正在读取…' : error || (!rows.length && !books.length && !candidate ? translate('暂无记录') : '')}
    </Dialog>
  )
}
