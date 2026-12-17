import { Picker, chapterOptions } from './Picker.tsx'
import { RemoveEntry } from './RemoveEntry.tsx'
import { label as translate } from './labels.ts'
import { useMemo, useState, type ReactNode } from 'react'
import type { ChapterMeta, PlotThread, ThreadStatus } from '../shared/types.ts'
import { T, THREAD_STATUS_LABELS, rpcCall } from './api.ts'

interface Props {
  activeChapterId: string
  chapters: ChapterMeta[]
  bookId: string
  threads: PlotThread[]
  onUpdated: (threads: PlotThread[]) => void
  onToast: (msg: string) => void
}

const emptyThread = (): PlotThread => ({
  id: '',
  title: '',
  detail: '',
  plantedAt: '',
  targetAt: '',
  resolvedAt: '',
  status: 'open',
  relatedCharacters: [],
})

export function ThreadsView({
  activeChapterId,
  chapters,
  bookId,
  threads,
  onUpdated,
  onToast,
}: Props): ReactNode {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<'all' | ThreadStatus>('all')
  const [editing, setEditing] = useState<PlotThread | null>(null)
  const [charsText, setCharsText] = useState('')
  const [busy, setBusy] = useState(false)

  const list = useMemo(() => {
    const q = query.trim().toLowerCase()
    return threads.filter(
      (t) =>
        (filter === 'all' || t.status === filter) &&
        (!q ||
          [t.title, t.detail, t.plantedAt, t.targetAt, t.resolvedAt, ...t.relatedCharacters].some((v) =>
            v?.toLowerCase().includes(q),
          )),
    )
  }, [threads, filter, query])

  const counts = useMemo(() => {
    const c = { all: threads.length, open: 0, advancing: 0, resolved: 0, dropped: 0 }
    for (const t of threads) c[t.status] += 1
    return c
  }, [threads])

  async function save(): Promise<void> {
    if (!editing || !editing.title.trim()) return onToast('请输入伏笔标题')
    setBusy(true)
    try {
      const res = await rpcCall<{ threads: PlotThread[] }>('threads', {
        bookId,
        base: threads,
        action: 'upsert',
        item: { ...editing, relatedCharacters: charsText },
      })
      onUpdated(res.threads)
      setEditing(null)
      onToast('伏笔已保存')
    } catch (e) {
      onToast(e instanceof Error ? e.message : '保存失败')
    } finally {
      setBusy(false)
    }
  }

  async function quickStatus(thread: PlotThread, status: ThreadStatus): Promise<void> {
    setBusy(true)
    try {
      const res = await rpcCall<{ threads: PlotThread[] }>('threads', {
        bookId,
        base: threads,
        action: 'upsert',
        item: {
          ...thread,
          status,
          resolvedAt:
            status === 'resolved'
              ? (chapters.find((c) => c.id === activeChapterId)?.title ?? '')
              : thread.resolvedAt,
        },
      })
      onUpdated(res.threads)
    } catch (e) {
      onToast(e instanceof Error ? e.message : '更新失败')
    } finally {
      setBusy(false)
    }
  }

  async function remove(id: string): Promise<void> {
    setBusy(true)
    try {
      const res = await rpcCall<{ threads: PlotThread[] }>('threads', {
        bookId,
        base: threads,
        action: 'delete',
        id,
      })
      onUpdated(res.threads)
      onToast('伏笔已删除')
    } catch (e) {
      onToast(e instanceof Error ? e.message : '删除失败')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="dnp-scroll ns-collection"
      style={{ padding: '20px 26px 40px', height: '100%', overflow: 'auto' }}
    >
      <div style={{ maxWidth: 1120, margin: '0 auto' }}>
        <header className="ns-collection-head">
          <h2>{translate('伏笔板')}</h2>
          <span>
            {counts.open + counts.advancing} 条待跟进 · {counts.resolved} 条已回收
          </span>
        </header>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 16 }}>
          <div className="dnp-seg">
            {(
              [
                ['all', `${translate('全部')} (${counts.all})`],
                ['open', `${translate('未回收')} (${counts.open})`],
                ['advancing', `${translate('推进中')} (${counts.advancing})`],
                ['resolved', `${translate('已回收')} (${counts.resolved})`],
                ['dropped', `${translate('已废弃')} (${counts.dropped})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                className={`dnp-seg-btn ${filter === key ? 'active' : ''}`}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>

          <input
            className="dnp-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索线索、人物或章节…"
            aria-label="搜索伏笔"
            style={{ width: 240, marginLeft: 'auto' }}
          />
          <button
            className="dnp-btn dnp-btn-primary"
            onClick={() => {
              setEditing({
                ...emptyThread(),
                plantedAt: chapters.find((c) => c.id === activeChapterId)?.title ?? '',
              })
              setCharsText('')
            }}
          >
            {translate('+ 记录伏笔')}
          </button>
        </div>

        {editing && (
          <div className="dnp-card" style={{ marginBottom: 16 }}>
            <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 12 }}>
              {editing.id ? '编辑伏笔' : '新增伏笔线索'}
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: '1.5fr 1fr 1fr 130px',
                gap: 10,
                marginBottom: 10,
              }}
            >
              <div>
                <label className="dnp-label">{translate('伏笔标题 *')}</label>
                <input
                  className="dnp-input"
                  value={editing.title}
                  onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                  placeholder="如：玉佩上的神秘裂纹"
                />
              </div>
              <div>
                <label className="dnp-label">{translate('埋设章节')}</label>
                <Picker
                  name="埋设章节"
                  editable
                  value={editing.plantedAt}
                  onPick={(v) => setEditing({ ...editing, plantedAt: v })}
                  options={chapterOptions(chapters)}
                  placeholder="如：第一章"
                />
              </div>
              <div>
                <label className="dnp-label">{translate('预计回收')}</label>
                <Picker
                  name="预计回收"
                  editable
                  value={editing.targetAt}
                  onPick={(v) => setEditing({ ...editing, targetAt: v })}
                  options={chapterOptions(chapters)}
                  placeholder="如：第一卷末 / 第30章"
                />
              </div>
              <div>
                <label className="dnp-label">{translate('状态')}</label>
                <Picker
                  name="伏笔状态"
                  value={editing.status}
                  onPick={(v) => setEditing({ ...editing, status: v as ThreadStatus })}
                  options={Object.entries(THREAD_STATUS_LABELS).map(([value, v]) => ({
                    value,
                    label: translate(v.label),
                  }))}
                />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10, marginBottom: 10 }}>
              <div>
                <label className="dnp-label">{translate('详细说明 / 回收思路')}</label>
                <textarea
                  rows={2}
                  className="dnp-textarea"
                  value={editing.detail}
                  onChange={(e) => setEditing({ ...editing, detail: e.target.value })}
                />
              </div>
              <div>
                <label className="dnp-label">{translate('实际回收章节')}</label>
                <Picker
                  name="实际回收章节"
                  editable
                  value={editing.resolvedAt}
                  onPick={(v) => setEditing({ ...editing, resolvedAt: v })}
                  options={chapterOptions(chapters)}
                />
                <label className="dnp-label">关联人物（逗号分隔，自动联动写作助手）</label>
                <input
                  className="dnp-input"
                  value={charsText}
                  onChange={(e) => setCharsText(e.target.value)}
                  placeholder="如：林渊, 苏清"
                />
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button className="dnp-btn" onClick={() => setEditing(null)}>
                {translate('取消')}
              </button>
              <button className="dnp-btn dnp-btn-primary" disabled={busy} onClick={() => void save()}>
                {translate('保存伏笔')}
              </button>
            </div>
          </div>
        )}

        {list.length === 0 ? (
          <div className="dnp-card" style={{ textAlign: 'center', padding: 36, color: T.dim }}>
            暂无符合条件的伏笔线索。
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 10 }}>
            {list.map((t) => {
              const meta = THREAD_STATUS_LABELS[t.status] ?? { label: t.status, color: T.dim }
              return (
                <div
                  key={t.id}
                  className="dnp-card dnp-card-hover"
                  style={{ borderLeft: `3.5px solid ${meta.color}` }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      flexWrap: 'wrap',
                      marginBottom: 6,
                    }}
                  >
                    <span className="dnp-badge" style={{ borderColor: meta.color, color: meta.color }}>
                      {translate(meta.label)}
                    </span>
                    <strong style={{ fontSize: 14.5 }}>{t.title}</strong>
                    {t.plantedAt && <span className="dnp-badge">埋于 {t.plantedAt}</span>}
                    {t.status === 'resolved' && t.resolvedAt ? (
                      <span className="dnp-badge">回收于 {t.resolvedAt}</span>
                    ) : (
                      t.targetAt && (
                        <span className="dnp-badge" style={{ color: T.warn }}>
                          {translate('预计回收')} {t.targetAt}
                        </span>
                      )
                    )}
                    {t.relatedCharacters.length > 0 && (
                      <span style={{ fontSize: 12, color: T.dim }}>
                        关联：{t.relatedCharacters.join('、')}
                      </span>
                    )}
                    <div style={{ marginLeft: 'auto', display: 'flex', gap: 5 }}>
                      {t.status !== 'resolved' && (
                        <button
                          className="dnp-btn dnp-btn-sm"
                          disabled={busy}
                          onClick={() => void quickStatus(t, 'resolved')}
                        >
                          {translate('标记已回收')}
                        </button>
                      )}
                      {t.status === 'open' && (
                        <button
                          className="dnp-btn dnp-btn-sm"
                          disabled={busy}
                          onClick={() => void quickStatus(t, 'advancing')}
                        >
                          {translate('推进中')}
                        </button>
                      )}
                      <button
                        className="dnp-btn dnp-btn-sm"
                        onClick={() => {
                          setEditing(t)
                          setCharsText(t.relatedCharacters.join(', '))
                        }}
                      >
                        {translate('编辑')}
                      </button>
                      <RemoveEntry busy={busy} name={t.title} remove={() => remove(t.id)} />
                    </div>
                  </div>
                  {t.detail && (
                    <div style={{ fontSize: 12.5, color: T.dim, lineHeight: 1.6 }}>{t.detail}</div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
