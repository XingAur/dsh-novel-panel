import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Bookmark, FileText, Search, UserRound, BookOpen } from 'lucide-react'
import type { StoryBible, PlotThread, BookData } from '../shared/types.ts'
import { rpcCall } from './api.ts'
import { StudioDialog } from './StudioDialog.tsx'

type Hit = { id: string; title: string; excerpt: string }
type Info = { title: string; details: string[]; source?: string }
type Props = {
  book: BookData
  bible: StoryBible
  threads: PlotThread[]
  seed: string
  close: () => void
  jump: (id: string, query?: string) => void
}

export function QuickFind({ book, bible, threads, seed, close, jump }: Props) {
  const [query, type] = useState(seed)
  const [index, select] = useState(0)
  const [list, setList] = useState<Hit[]>([])
  const [pending, wait] = useState(false)
  const [error, warn] = useState('')
  const [info, inspect] = useState<Info>()
  const queued = useRef<string>()
  const input = useRef<HTMLInputElement>(null)
  const rows = useRef<HTMLDivElement>(null)
  const raw = query.trim()
  const key = raw.replace(/^[@#]/, '').trim().toLowerCase()
  const person = raw.startsWith('@'),
    clue = raw.startsWith('#')
  const full = !!key && !person && !clue
  useEffect(() => {
    let active = true
    wait(full)
    warn('')
    setList([])
    select(0)
    if (!full) return
    const t = setTimeout(
      () =>
        void rpcCall<Hit[]>('search', { bookId: book.id, key })
          .then((result) => {
            if (!active) return
            setList(result)
            if (queued.current === raw && result[0]) {
              queued.current = undefined
              jump(result[0].id, raw)
            }
          })
          .catch((e) => {
            if (active) warn(String(e))
          })
          .finally(() => {
            if (active) wait(false)
          }),
      seed && raw === seed ? 0 : 220,
    )
    return () => {
      active = false
      clearTimeout(t)
    }
  }, [raw, book.id])
  useEffect(() => {
    rows.current?.children[index]?.scrollIntoView({ block: 'nearest' })
  }, [index])
  useEffect(() => {
    if (!info) input.current?.focus()
  }, [info])
  const items: { title: string; label: string; icon: typeof FileText; run: () => void }[] = []
  const matches = (...values: string[]) => values.some((x) => x?.toLowerCase().includes(key))
  if (!clue)
    for (const c of bible.characters) {
      if (!matches(c.name, ...c.aliases)) continue
      const s = c.state
      items.push({
        title: c.name,
        label: ['人物', c.faction, c.aliases.join('、')].filter(Boolean).join(' · '),
        icon: UserRound,
        run: () =>
          inspect({
            title: c.name,
            details: [
              c.profile,
              s.location && '位置 · ' + s.location,
              s.levelOrStatus && '状态 · ' + s.levelOrStatus,
              s.inventory && '随身物品 · ' + s.inventory,
              s.relationships && '关系 · ' + s.relationships,
              c.voiceStyle && '口吻 · ' + c.voiceStyle,
            ].filter(Boolean),
          }),
      })
    }
  if (!person)
    for (const t of threads) {
      if (!matches(t.title, t.detail)) continue
      items.push({
        title: t.title,
        label: '伏笔 · ' + (t.plantedAt || '未标注章节'),
        icon: Bookmark,
        run: () =>
          inspect({
            title: t.title,
            details: [t.detail, '埋设于 ' + (t.plantedAt || '未标注'), '预计回收 ' + (t.targetAt || '未定')],
            source: t.plantedChapterId,
          }),
      })
    }
  if (!person && !clue)
    for (const w of bible.world) {
      if (!matches(w.name)) continue
      items.push({
        title: w.name,
        label: '世界设定',
        icon: BookOpen,
        run: () => inspect({ title: w.name, details: [w.summary, w.details].filter(Boolean) }),
      })
    }
  if (!person && !clue) {
    const chapters = full
      ? list
      : book.chapters.slice(0, 10).map((c) => ({ id: c.id, title: c.title, excerpt: c.summary }))
    const hits = chapters.map((c) => ({
      title: c.title,
      label: c.excerpt || '章节',
      icon: FileText,
      run: () => jump(c.id, raw || undefined),
    }))
    if (!key) items.unshift(...hits)
    else items.push(...hits)
  }
  useEffect(() => {
    // A click on a named reference should not require choosing the same card twice.
    const exact = items.filter((item) => item.icon !== FileText && item.title.toLowerCase() === key)
    if (seed && exact.length === 1) exact[0].run()
  }, [])
  return (
    <StudioDialog title="快速查找" close={close} icon={<Search size={18} />}>
      <div className="ns-write-body ns-quick">
        {info ? (
          <>
            <button className="ns-link" onClick={() => inspect(undefined)}>
              <ArrowLeft size={15} />
              返回结果
            </button>
            <h3>{info.title}</h3>
            {info.details.length ? info.details.map((s, i) => <p key={i}>{s}</p>) : <p>还没有详细资料</p>}
            {info.source && book.chapters.some((c) => c.id === info.source) && (
              <button className="dnp-btn" onClick={() => jump(info.source!)}>
                前往埋设章节
              </button>
            )}
            <button className="dnp-btn dnp-btn-primary" onClick={close}>
              回到原文
            </button>
          </>
        ) : (
          <>
            <input
              className="dnp-input"
              ref={input}
              data-select=""
              aria-label="快速查找"
              maxLength={200}
              placeholder="搜章节、正文、设定、@人物、#伏笔"
              value={query}
              onChange={(e) => {
                queued.current = undefined
                type(e.target.value)
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (!items.length) {
                  if (e.key === 'Enter' && pending) {
                    e.preventDefault()
                    queued.current = raw
                  }
                  return
                }
                if (e.key === 'Enter') {
                  e.preventDefault()
                  items[index]?.run()
                }
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault()
                  select((index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length)
                }
              }}
            />
            <div className="ns-quick-results dnp-scroll" ref={rows}>
              {items.map(({ title, label, icon: Icon, run }, i) => (
                <button className="ns-line" aria-current={index === i} key={i} onClick={run}>
                  <Icon size={17} />
                  <span>
                    {title}
                    <small className="ns-truncate">{label}</small>
                  </span>
                </button>
              ))}
            </div>
            {pending ? (
              <small>正在搜索全书…</small>
            ) : error ? (
              <p role="alert">{error}</p>
            ) : !items.length ? (
              <p>没有找到，试试其他关键词</p>
            ) : null}
            <small>↑ ↓ 选择　Enter 打开　Esc 返回　·　人物与伏笔按本章进度显示</small>
          </>
        )}
      </div>
    </StudioDialog>
  )
}
