import { useMemo, useState, useEffect } from 'react'
import {
  ArrowDown,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  Columns3,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  Ellipsis,
  FilePenLine,
  FileSearch,
  FolderPlus,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  ListTree,
  Trash2,
  X,
} from 'lucide-react'
import type { BookData, ChapterMeta } from '../shared/types.ts'
import { CHAPTER_STATUS_LABELS, fmtWords } from './api.ts'
import { label as t } from './labels.ts'

interface Props {
  book: BookData
  active: string
  scope: string
  today: number
  goal: number
  select: (id: string) => void
  search: (key: string) => void
  board: () => void
  add: (vol?: string) => void
  rename: (v: BookData['volumes'][number]) => void
  volume: () => void
  move: (id: string, dir: 'up' | 'down') => void
  remove: (c: ChapterMeta) => void
  close: () => void
  goalSettings: () => void
}
export function Directory({
  book,
  scope,
  active,
  today,
  goal,
  select,
  search,
  board,
  add,
  volume,
  rename,
  move,
  remove,
  close,
  goalSettings,
}: Props) {
  const key = 'novel:pins:' + scope + ':' + book.id
  const [pins, setPins] = useState<string[]>(() => {
    try {
      const ids = JSON.parse(localStorage.getItem(key) ?? '[]')
      return Array.isArray(ids) ? ids : []
    } catch {
      return []
    }
  })
  const [filter, setFilter] = useState<'all' | 'pin' | 'recent'>('all')
  const [query, setQuery] = useState('')
  const [collapsed, toggle] = useState<string[]>([])
  const [menu, show] = useState('')
  const pct = Math.min(100, Math.round((today / goal) * 100))
  useEffect(() => {
    if (!menu) return
    const clear = () => show('')
    window.addEventListener('click', clear)
    return () => window.removeEventListener('click', clear)
  }, [menu])
  useEffect(() => {
    const vol = book.chapters.find((c) => c.id === active)?.volumeId
    toggle((old) => old.filter((id) => id !== vol))
  }, [active])
  const chapters = useMemo(
    () => book.chapters.filter((c) => c.title.toLowerCase().includes(query.trim().toLowerCase())),
    [book, query],
  )
  const list =
    filter === 'recent'
      ? [...chapters].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 15)
      : chapters.filter((c) => pins.includes(c.id))
  const total = book.chapters.reduce((sum, c) => sum + c.words, 0)
  function pin(id: string) {
    const next = pins.includes(id) ? pins.filter((p) => p !== id) : [...pins, id]
    show('')
    setPins(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {}
  }
  function row(c: ChapterMeta) {
    const pinned = pins.includes(c.id)
    const Status =
      { done: CheckCircle2, draft: FilePenLine, outline: CircleDashed, revising: FileSearch }[c.status] ??
      FilePenLine
    return (
      <div
        key={c.id}
        className={'ns-entry ' + (active === c.id ? 'current ' : '') + (menu === c.id ? 'expanded' : '')}
      >
        <button
          className="dnp-chapter-row"
          aria-current={active === c.id ? 'page' : undefined}
          onClick={() => select(c.id)}
          title={c.title}
        >
          <span className={'ns-mark ' + c.status} title={CHAPTER_STATUS_LABELS[c.status]?.label}>
            <Status size={15} />
          </span>
          <span className="ns-truncate">{c.title}</span>
          {pinned && <Pin size={13} />}
          <small>{fmtWords(c.words)}</small>
        </button>
        <button
          className="ns-icon ns-more"
          aria-label={c.title + ' 操作'}
          aria-expanded={menu === c.id}
          onClick={(e) => {
            e.stopPropagation()
            show(menu === c.id ? '' : c.id)
          }}
        >
          <Ellipsis />
        </button>
        {menu === c.id && (
          <div className="ns-row-actions">
            <button onClick={() => pin(c.id)}>
              {pinned ? <PinOff /> : <Pin />}
              {pinned ? '取消置顶' : '置顶'}
            </button>
            <button disabled={c === book.chapters[0]} title="上移" onClick={() => move(c.id, 'up')}>
              <ArrowUp />
            </button>
            <button disabled={c === book.chapters.at(-1)} title="下移" onClick={() => move(c.id, 'down')}>
              <ArrowDown />
            </button>
            <button title="移入回收站" onClick={() => remove(c)}>
              <Trash2 />
            </button>
          </div>
        )}
      </div>
    )
  }
  return (
    <aside className="ns-directory">
      <div className="ns-dir-body">
        <div className="ns-line ns-dir-label">
          <ListTree />
          <b>卷章目录</b>
          <button className="ns-icon ns-close-dir" title="收起目录" onClick={close}>
            <X />
          </button>
          <button className="ns-icon" title={t('新建卷')} onClick={volume}>
            <FolderPlus />
          </button>
          <button className="ns-add" aria-label={t('+ 章')} onClick={() => add()}>
            <Plus />
            新章
          </button>
        </div>
        <div className="ns-book-stats">
          <span className="ns-truncate">{book.genre || '小说'}</span>
          {book.chapters.length} 章 · {fmtWords(total)} 字
          <button className="ns-link" title="章节看板" aria-label="章节看板" onClick={board}>
            <Columns3 size={14} />
            看板
          </button>
        </div>
        <div className="ns-search">
          <Search />
          <input
            placeholder={t('筛选章节…')}
            aria-label="搜索章节标题"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              if (e.target.value) toggle([])
            }}
          />
          {query ? (
            <button className="ns-icon" title="清空" onClick={() => setQuery('')}>
              <X />
            </button>
          ) : (
            <button title="全书搜索 Ctrl+Shift+F" onClick={() => search(query.trim())}>
              全文
            </button>
          )}
        </div>
        <div className="ns-filter">
          {(
            [
              ['all', '全部'],
              ['pin', '置顶'],
              ['recent', '最近'],
            ] as const
          ).map(([id, title]) => (
            <button key={id} aria-pressed={id === filter} onClick={() => setFilter(id)}>
              {title}
            </button>
          ))}
        </div>
      </div>
      <div className="ns-tree dnp-scroll">
        {filter === 'all'
          ? book.volumes.map((v) => {
              const items = chapters.filter((c) => c.volumeId === v.id)
              const shut = collapsed.includes(v.id)
              if (!items.length && query) return null
              return (
                <section key={v.id}>
                  <div className="ns-line ns-volume">
                    <button
                      className="ns-line"
                      aria-expanded={!shut}
                      onClick={() => {
                        toggle(
                          collapsed.includes(v.id)
                            ? collapsed.filter((x) => x !== v.id)
                            : [...collapsed, v.id],
                        )
                      }}
                    >
                      {shut ? <ChevronRight /> : <ChevronDown />}
                      <span className="ns-truncate">{v.title}</span>
                    </button>
                    <button
                      className="ns-icon"
                      title="修改卷名"
                      aria-label={'修改卷名 ' + v.title}
                      onClick={() => rename(v)}
                    >
                      <Pencil />
                    </button>
                    <button className="ns-icon" title={t('在此卷新建章节')} onClick={() => add(v.id)}>
                      <Plus />
                    </button>
                  </div>
                  {!shut && items.map(row)}
                </section>
              )
            })
          : list.map(row)}
        {!(filter === 'all' ? chapters : list).length && (
          <p className="ns-quiet">
            {query
              ? '没有匹配的章节'
              : filter === 'pin'
                ? '在章节的更多操作中选择「置顶」即可快速回看。'
                : '还没有章节'}
          </p>
        )}
        {query && (
          <button className="ns-link" onClick={() => search(query.trim())}>
            <BookOpen />
            搜索全文
          </button>
        )}
      </div>
      <button className="ns-goal" title="前往书架设置每日目标" onClick={goalSettings}>
        <span
          className="ns-ring"
          style={{ background: 'conic-gradient(var(--brand) ' + pct + '%, var(--dnp-accent-soft) 0)' }}
        >
          <strong>{pct}%</strong>
        </span>
        <span>
          <b>今日写作</b>
          <span>
            {today.toLocaleString()} / {goal.toLocaleString()} 字
          </span>
        </span>
        <ChevronRight size={15} />
      </button>
    </aside>
  )
}
