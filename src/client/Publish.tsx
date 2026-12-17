import { localTime, ReminderTime } from './ReminderTime.tsx'
import { Picker } from './Picker.tsx'
import { beats } from './reading.ts'
import { useEffect, useState } from 'react'
import {
  Bell,
  ExternalLink,
  Send,
  X,
  ArrowLeft,
  ArrowRight,
  Copy,
  PenLine,
  Clock3,
  BookOpen,
  Check,
} from 'lucide-react'
import type { BookData, LibraryIndex } from '../shared/types.ts'
import type { BufferState } from './useDraft.ts'
import { localWordCount, CHAPTER_STATUS_LABELS, fmtWords } from './api.ts'

const sites = [
  { name: '起点中文网', url: 'https://write.qq.com/', label: '阅文作家专区' },
  { name: '番茄小说', url: 'https://fanqienovel.com/writer/zone', label: '番茄作家专区' },
]
type Reminder = { book: string; chapter: string; site: number; at: number; title: string }

function read(key: string): Reminder[] {
  const rows = JSON.parse(localStorage.getItem(key) || '[]')
  if (
    !Array.isArray(rows) ||
    !rows.every(
      (r) =>
        r &&
        Number.isFinite(r.at) &&
        r.at > 0 &&
        r.at <= 253402300799999 &&
        [0, 1].includes(r.site) &&
        [r.book, r.chapter, r.title].every((v) => typeof v === 'string'),
    )
  )
    throw new Error('invalid reminders')
  return rows
}
export function useReminders(scope: string, toast: (msg: string) => void) {
  const key = 'novel:publish:' + scope
  const [rows, list] = useState<Reminder[]>([])
  const [now, tick] = useState(Date.now)
  const [broken, fail] = useState(false)
  useEffect(() => {
    if (!scope) return
    function sync() {
      tick(Date.now())
      try {
        list(read(key))
        fail(false)
      } catch {
        list([])
        fail(true)
      }
    }
    sync()
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [key])
  useEffect(() => {
    if (!rows.length) return
    const id = setInterval(() => tick(Date.now()), 15000)
    return () => clearInterval(id)
  }, [rows.length])
  const due = rows.filter((r) => r.at <= now).length
  useEffect(() => {
    if (due) toast('有 ' + due + ' 条发文提醒已到时间，请查看「发布」')
  }, [due, toast])
  return {
    key,
    rows,
    due,
    broken,
    now,
    updated: (items: Reminder[]) => {
      tick(Date.now())
      list(items)
    },
  }
}

type Props = {
  draft: BufferState | null
  book: BookData
  library: LibraryIndex
  reminders: ReturnType<typeof useReminders>
  platform: number
  choose: (platform: number) => void
  select: (bookId: string, chapterId?: string, site?: number) => void
  edit: (query?: string) => void
}

export function Publish({ draft, book, library, reminders, platform, choose, select, edit }: Props) {
  const { rows, broken, key, now, updated } = reminders
  const [time, schedule] = useState('')
  const [note, say] = useState('')
  const [error, warn] = useState('')
  const site = sites[platform]
  const body = draft?.content ?? ''
  const unfinished = beats(draft?.meta.outline || '').filter((t) => !t.done)
  const marker = body.match(/待补(?:充)?|待完善|待定稿|TODO\b|FIXME\b|【此处[^】]*】/i)?.[0]
  const format = body.match(/^(?:#{1,6}\s+|\x60{3})|\*\*[^\n*]+\*\*/m)?.[0]
  const issues = [
    ...(!body.trim() ? [{ label: '正文为空', query: '' }] : []),
    ...(marker ? [{ label: '找到占位标记「' + marker.slice(0, 16) + '」', query: marker }] : []),
    ...(format ? [{ label: '检查 Markdown 格式', query: format }] : []),
    ...(draft?.meta.status !== 'done' ? [{ label: '章节尚未定稿', query: '' }] : []),
    ...(unfinished.length ? [{ label: unfinished.length + ' 个场景未勾选', query: '' }] : []),
  ]
  const index = book.chapters.findIndex((c) => c.id === draft?.chapterId)
  const status = draft && CHAPTER_STATUS_LABELS[draft.meta.status]
  function matches(r: Reminder) {
    return r.site === platform && r.book === book.id && r.chapter === draft?.chapterId
  }
  const current = rows.find(matches)
  useEffect(() => {
    say('')
    warn('')
    schedule(current ? localTime(current.at) : '')
  }, [platform, current?.at, book.id, draft?.chapterId])
  useEffect(() => {
    if (!note) return
    const timer = setTimeout(() => say(''), 2400)
    return () => clearTimeout(timer)
  }, [note])
  function change(remove?: Reminder) {
    try {
      const items = read(key)
      let next: Reminder[]
      if (remove)
        next = items.filter(
          (r) =>
            !(
              r.book === remove.book &&
              r.chapter === remove.chapter &&
              r.site === remove.site &&
              r.at === remove.at
            ),
        )
      else {
        const at = Date.parse(time)
        if (
          !draft ||
          !Number.isFinite(at) ||
          localTime(at) !== time ||
          at <= Date.now() ||
          at > 253402300799999
        )
          return warn('请选择将来的提醒时间')
        next = items.filter((r) => !matches(r))
        next.push({
          book: draft.bookId,
          chapter: draft.chapterId,
          site: platform,
          at,
          title: '《' + book.title + '》 ' + draft.meta.title,
        })
      }
      next.sort((a, b) => a.at - b.at)
      localStorage.setItem(key, JSON.stringify(next))
      updated(next)
      warn('')
    } catch {
      warn('无法读写本地提醒，请检查本地存储权限和空间。')
    }
  }
  async function copy(value: string, label: string) {
    warn('')
    say('')
    try {
      await navigator.clipboard.writeText(value)
      say(label + '已复制')
    } catch {
      warn('剪贴板不可用，请在预览框中选中文字手动复制。')
    }
  }

  return (
    <section className="ns-release dnp-scroll" aria-label="发布助手">
      <div className="ns-release-layout">
        <div className="ns-release-paper dnp-card">
          <header className="ns-line">
            <BookOpen />
            <h2>章节预览</h2>
            <span className="ns-spacer" />
            <button className="ns-line ns-text-action" onClick={() => edit()}>
              <PenLine />
              返回写作
            </button>
          </header>
          <div className="ns-release-select ns-line">
            <Picker
              name="发布作品"
              value={book.id}
              onPick={(id) => select(id)}
              options={library.books.map((b) => ({ value: b.id, label: b.title }))}
            />
            <Picker
              name="发布章节"
              value={draft?.chapterId ?? ''}
              onPick={(id) => select(book.id, id)}
              options={book.volumes.flatMap((v) =>
                book.chapters
                  .filter((c) => c.volumeId === v.id)
                  .map((c) => ({ value: c.id, label: c.title, group: v.title })),
              )}
              disabled={!book.chapters.length}
              placeholder="暂无章节"
            />
            <div className="ns-line">
              <button
                className="ns-icon"
                aria-label="上一章"
                title="上一章"
                disabled={index <= 0}
                onClick={() => select(book.id, book.chapters[index - 1].id)}
              >
                <ArrowLeft />
              </button>
              <button
                className="ns-icon"
                aria-label="下一章"
                title="下一章"
                disabled={index < 0 || index + 1 >= book.chapters.length}
                onClick={() => select(book.id, book.chapters[index + 1].id)}
              >
                <ArrowRight />
              </button>
            </div>
          </div>
          {draft && status ? (
            <>
              <div className="ns-publication-title">
                <div className="ns-line">
                  <span style={{ color: status.color }}>{status.label}</span>
                  <span>{fmtWords(localWordCount(body))} 字</span>
                  <span>
                    第 {index + 1} / {book.chapters.length} 章
                  </span>
                </div>
                <h1>{draft.meta.title}</h1>
              </div>
              <textarea
                key={draft.chapterId}
                className="ns-release-copy dnp-scroll"
                aria-label="发布正文预览"
                readOnly
                value={body}
                placeholder="本章暂无正文，请返回写作补充内容。"
              />
              <footer className="ns-line">
                <small>保留原文与 Markdown 标记</small>
                <span className="ns-spacer" />
                <button className="dnp-btn" onClick={() => void copy(draft.meta.title, '标题')}>
                  复制标题
                </button>
                <button
                  className="dnp-btn ns-line"
                  disabled={!body.trim()}
                  onClick={() => void copy(body, '正文')}
                >
                  <Copy />
                  复制正文
                </button>
              </footer>
            </>
          ) : (
            <div className="ns-empty">
              <strong>这部作品还没有章节</strong>
              <button className="dnp-btn" onClick={() => edit()}>
                前往写作
              </button>
            </div>
          )}
        </div>
        <aside className="ns-release-side dnp-scroll">
          {draft && (
            <section className="dnp-card ns-checklist">
              <h2 className="ns-line">
                <Check />
                发布前检查
              </h2>
              {!issues.length ? (
                <p>未发现待处理项，请核对最终排版。</p>
              ) : (
                issues.map(({ label, query }) => (
                  <button className="ns-line" key={label} onClick={() => edit(query)}>
                    {label}
                    <span className="ns-spacer" />
                    <small>{query ? '定位' : '返回修改'}</small>
                    <ArrowRight size={14} />
                  </button>
                ))
              )}
            </section>
          )}
          <section className="dnp-card">
            <h2 className="ns-line">
              <Send />
              发布平台
            </h2>
            <div className="ns-platforms">
              {sites.map((s, i) => (
                <button key={s.name} aria-pressed={i === platform} onClick={() => choose(i)}>
                  {s.name}
                </button>
              ))}
            </div>
            <div className="ns-release-login ns-line">
              <strong>{site.label}</strong>
              <a href={site.url} target="_blank" rel="noopener noreferrer" className="ns-line">
                网页登录 <ExternalLink />
              </a>
            </div>
            {body.trim() ? (
              <a
                className="dnp-btn dnp-btn-primary ns-line"
                href={site.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => void copy(body, '正文')}
              >
                复制正文并打开{site.label}
                <ExternalLink />
              </a>
            ) : (
              <button className="dnp-btn" disabled>
                暂无可复制的正文
              </button>
            )}
            <p>
              在作者后台粘贴正文，核对书名、标题和排版后提交。
              {platform === 1 && (
                <a
                  href="https://fanqienovel.com/writer/zone/article/7482607861307015230"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  番茄定时发文说明 ↗
                </a>
              )}
            </p>
            {note && (
              <div role="status" className="ns-line ns-copy-success">
                <Check />
                {note}
              </div>
            )}
            {error && (
              <p role="alert" className="ns-write-error">
                {error}
              </p>
            )}
          </section>
          <section className="dnp-card">
            <h2 className="ns-line">
              <Bell />
              本地发文提醒
            </h2>
            {draft && (
              <>
                <div className="ns-line ns-pub-actions">
                  <ReminderTime
                    key={JSON.stringify([book.id, draft.chapterId, platform])}
                    value={time}
                    onPick={(value) => {
                      schedule(value)
                      warn('')
                    }}
                  />
                  <button className="dnp-btn" disabled={!time || broken} onClick={() => change()}>
                    {current ? '更新提醒' : '添加提醒'}
                  </button>
                </div>
                <div className="ns-line ns-time-options">
                  {[30, 60, 120].map((n) => (
                    <button
                      key={n}
                      onClick={() => {
                        schedule(localTime(Date.now() + n * 60000))
                        warn('')
                      }}
                    >
                      {n === 30 ? '30 分钟后' : n / 60 + ' 小时后'}
                    </button>
                  ))}
                </div>
              </>
            )}
            <p>按本机时间提醒，关闭后下次打开补显。不会自动发布。</p>
            {broken && <p role="alert">本地提醒无法读取，已暂停修改。</p>}
            <div className="ns-queue">
              <strong>全部提醒 · {rows.length}</strong>
              {!rows.length && <small>还没有安排发文提醒</small>}
              {rows.map((r) => {
                const target = library.books.find((b) => b.id === r.book)
                const ch = r.book === book.id ? book.chapters.find((c) => c.id === r.chapter) : undefined
                const missing = !target || (!ch && r.book === book.id)
                const title = target && ch ? '《' + target.title + '》 ' + ch.title : r.title
                return (
                  <div
                    key={JSON.stringify([r.book, r.chapter, r.site])}
                    className="ns-line ns-task"
                    data-due={r.at <= now}
                  >
                    <button
                      disabled={missing}
                      onClick={() => select(r.book, r.chapter, r.site)}
                      title={missing ? '作品或章节已移除' : '切换到该章节'}
                      aria-label={'查看提醒 ' + title}
                    >
                      <b>{title}</b>
                      <small className="ns-line">
                        <Clock3 />
                        {missing ? '已移除 · ' : r.at <= now ? '已到时间 · ' : ''}
                        {sites[r.site].name} · {localTime(r.at).replace('T', ' ')}
                      </small>
                    </button>
                    <button
                      className="ns-icon"
                      title="移除提醒"
                      aria-label={'移除提醒 ' + title}
                      onClick={() => change(r)}
                    >
                      <X />
                    </button>
                  </div>
                )
              })}
            </div>
          </section>
        </aside>
      </div>
    </section>
  )
}
