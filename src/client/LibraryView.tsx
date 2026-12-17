import { Picker } from './Picker.tsx'
import { label as translate } from './labels.ts'
import {
  LayoutGrid,
  Rows3,
  PenLine,
  Pencil,
  Send,
  Ellipsis,
  Search,
  ImagePlus,
  Plus,
  X,
  Download,
  Trash2,
  LibraryBig,
} from 'lucide-react'
import { useEffect, useRef, useMemo, useState, type ReactNode } from 'react'
import type { BookData, BookStatus, LibraryIndex } from '../shared/types.ts'
import { BOOK_STATUS_LABELS, T, downloadTextFile, fmtWords, rpcCall } from './api.ts'

import { RecycleDialog } from './StudioDialog.tsx'
import { BookCover } from './BookIdentity.tsx'
interface Props {
  onPublish: (id: string) => void
  onEditBook: (book: LibraryIndex['books'][number]) => void
  showGoal: boolean
  currentChapter?: string
  excerpt?: string
  dataDir: string
  todayWords: number
  library: LibraryIndex
  activeBook: BookData | null
  onSelectBook: (bookId: string) => void
  onLibraryChanged: (library: LibraryIndex, newBook?: BookData) => void
  onBookMetaUpdated: (book: BookData) => void
  onToast: (msg: string) => void
}

function buildHeatmapDays(
  dailyWords: Record<string, number>,
  days = 84,
): Array<{ date: string; words: number }> {
  const out: Array<{ date: string; words: number }> = []
  const now = Date.now() + 8 * 3600_000
  for (let i = days - 1; i >= 0; i -= 1) {
    const d = new Date(now - i * 86_400_000)
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
    out.push({ date: key, words: dailyWords[key] ?? 0 })
  }
  return out
}

function computeStreak(dailyWords: Record<string, number>): number {
  let streak = 0
  const now = Date.now() + 8 * 3600_000
  for (let i = 0; i < 365; i += 1) {
    const d = new Date(now - i * 86_400_000)
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
    if ((dailyWords[key] ?? 0) > 0) streak += 1
    else if (i > 0) break
  }
  return streak
}

export function LibraryView({
  dataDir,
  showGoal,
  currentChapter,
  excerpt,
  todayWords,
  library,
  activeBook,
  onSelectBook,
  onEditBook,
  onPublish,
  onLibraryChanged,
  onBookMetaUpdated,
  onToast,
}: Props): ReactNode {
  const [deleting, trash] = useState<LibraryIndex['books'][number]>()
  const viewKey = 'novel:shelf-view:' + dataDir
  const [list, setView] = useState(() => {
    try {
      return localStorage.getItem(viewKey) === 'list'
    } catch {
      return false
    }
  })
  function setList(value: boolean) {
    setView(value)
    try {
      localStorage.setItem(viewKey, value ? 'list' : 'grid')
    } catch {}
  }
  const [sort, order] = useState('recent')
  const [more, expand] = useState('')
  const creation = useRef<HTMLInputElement>(null)
  const [query, search] = useState('')
  const goal = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (showGoal) goal.current?.focus()
  }, [showGoal])
  const visible = library.books.filter((b) =>
    (b.title + ' ' + b.genre).toLowerCase().includes(query.trim().toLowerCase()),
  )
  visible.sort((a, b) =>
    sort === 'title'
      ? a.title.localeCompare(b.title, 'zh-CN')
      : sort === 'words'
        ? b.totalWords - a.totalWords
        : b.updatedAt.localeCompare(a.updatedAt),
  )
  const [creating, setCreating] = useState(false)
  useEffect(() => {
    if (creating) creation.current?.focus()
  }, [creating])
  const [newTitle, setNewTitle] = useState('')
  const [newGenre, setNewGenre] = useState('仙侠')
  const [newTarget, setNewTarget] = useState('500000')
  const [newBlurb, setNewBlurb] = useState('')

  const [goalInput, setGoalInput] = useState(String(library.dailyGoal))
  const [importOpen, setImportOpen] = useState(false)
  const [importText, setImportText] = useState('')

  const settingsBase = useRef<BookData | null>(null)
  const [metaDraft, setMetaDraft] = useState<Pick<
    BookData,
    'title' | 'genre' | 'status' | 'targetWords' | 'blurb' | 'styleGuide'
  > | null>(null)
  const [busy, setBusy] = useState(false)

  const heatmap = useMemo(() => buildHeatmapDays(library.dailyWords, 84), [library.dailyWords])
  const maxDayWords = useMemo(
    () => Math.max(library.dailyGoal, ...heatmap.map((d) => d.words), 1),
    [heatmap, library.dailyGoal],
  )
  const totalWordsAll = useMemo(
    () => library.books.reduce((sum, b) => sum + b.totalWords, 0),
    [library.books],
  )
  const totalChaptersAll = useMemo(
    () => library.books.reduce((sum, b) => sum + b.chapterCount, 0),
    [library.books],
  )
  const streak = useMemo(() => computeStreak(library.dailyWords), [library.dailyWords])

  async function handleCreate(): Promise<void> {
    if (!newTitle.trim()) return onToast('请输入书名')
    setBusy(true)
    try {
      const res = await rpcCall<{ book: BookData; library: LibraryIndex }>('books', {
        action: 'create',
        title: newTitle.trim(),
        genre: newGenre.trim(),
        targetWords: Number(newTarget) || 500_000,
        blurb: newBlurb,
      })
      onLibraryChanged(res.library, res.book)
      setCreating(false)
      setNewTitle('')
      setNewBlurb('')
      onToast(`已创建《${res.book.title}》`)
    } catch (e) {
      onToast(e instanceof Error ? e.message : '创建失败')
    } finally {
      setBusy(false)
    }
  }

  async function handleSeedDemo(): Promise<void> {
    setBusy(true)
    try {
      const res = await rpcCall<{ book: BookData; library: LibraryIndex }>('books', { action: 'seed-demo' })
      onLibraryChanged(res.library, res.book)
      onToast('已创建示例作品《青冥问道》，含设定集、状态账本与伏笔')
    } catch (e) {
      onToast(e instanceof Error ? e.message : '创建示例失败')
    } finally {
      setBusy(false)
    }
  }

  async function handleDeleteBook(bookId: string, title: string): Promise<void> {
    setBusy(true)
    try {
      const res = await rpcCall<{ library: LibraryIndex }>('books', { action: 'delete', bookId })
      onLibraryChanged(res.library)
      onToast(`已删除《${title}》`)
    } catch (e) {
      onToast(e instanceof Error ? e.message : '删除失败')
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveGoal(): Promise<void> {
    const val = Math.max(100, Math.floor(Number(goalInput) || 3000))
    setBusy(true)
    try {
      const res = await rpcCall<{ library: LibraryIndex }>('books', {
        action: 'set-daily-goal',
        dailyGoal: val,
      })
      onLibraryChanged(res.library)
      onToast(`每日目标已更新为 ${val} 字`)
    } catch (e) {
      onToast(e instanceof Error ? e.message : '更新失败')
    } finally {
      setBusy(false)
    }
  }

  async function handleImportTxt(): Promise<void> {
    if (!activeBook) return onToast('请先选择一部作品')
    if (!importText.trim()) return onToast('请粘贴 TXT 内容')
    setBusy(true)
    try {
      const res = await rpcCall<{ importedCount: number; book: BookData }>('import-txt', {
        bookId: activeBook.id,
        text: importText,
      })
      onBookMetaUpdated(res.book)
      setImportText('')
      setImportOpen(false)
      onToast(`已自动拆章并导入 ${res.importedCount} 章`)
    } catch (e) {
      onToast(e instanceof Error ? e.message : '导入失败')
    } finally {
      setBusy(false)
    }
  }

  async function handleSaveBookMeta(): Promise<void> {
    if (!activeBook || !metaDraft) return
    if (settingsBase.current?.id !== activeBook.id) return onToast('当前作品已切换，请重新打开设置')
    if (!metaDraft.title.trim()) return onToast('书名不能为空')
    setBusy(true)
    try {
      const res = await rpcCall<{ book: BookData }>('book.mutate', {
        bookId: activeBook.id,
        action: 'update-meta',
        base: settingsBase.current,
        ...metaDraft,
      })
      onBookMetaUpdated(res.book)
      setMetaDraft(null)
      onToast('作品设定与文风规范已保存')
    } catch (e) {
      onToast(e instanceof Error ? e.message : '保存失败')
    } finally {
      setBusy(false)
    }
  }

  async function handleExport(bookId: string, format: 'md' | 'txt'): Promise<void> {
    try {
      const res = await rpcCall<{ filename: string; content: string }>('export', { bookId, format })
      downloadTextFile(res.filename, res.content)
      onToast(`已导出 ${res.filename}`)
    } catch (e) {
      onToast(e instanceof Error ? e.message : '导出失败')
    }
  }

  return (
    <div className="dnp-scroll ns-library">
      {deleting && (
        <RecycleDialog
          title={deleting.title}
          book
          close={() => trash(undefined)}
          confirm={() => void handleDeleteBook(deleting.id, deleting.title)}
        />
      )}
      <div className="ns-library-inner">
        {!!library.books.length && (
          <header className="ns-shelf-heading ns-line">
            <div>
              <h1 className="ns-line">
                <LibraryBig />
                我的书架
              </h1>
              <small>
                {library.books.length} 部作品 · {totalChaptersAll} 章 · 共 {fmtWords(totalWordsAll)} 字
              </small>
            </div>
            <span className="ns-spacer" />
            <button className="dnp-btn" disabled={busy} onClick={() => void handleSeedDemo()}>
              示例作品
            </button>
            <button
              className="dnp-btn dnp-btn-primary ns-line"
              aria-expanded={creating}
              onClick={() => setCreating((v) => !v)}
            >
              {creating ? <X /> : <Plus />}
              {creating ? '收起' : '新建作品'}
            </button>
          </header>
        )}
        {/* Empty onboarding hero */}
        {library.books.length === 0 && !creating && (
          <div className="dnp-hero">
            <div
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: T.accent,
                letterSpacing: '0.06em',
                marginBottom: 8,
              }}
            >
              小说工作台
            </div>
            <h2 style={{ margin: '0 0 10px', fontSize: 24, fontWeight: 700 }}>
              {translate('开始写第一部作品')}
            </h2>
            <p
              style={{ margin: '0 auto 22px', maxWidth: 520, fontSize: 13.5, color: T.dim, lineHeight: 1.7 }}
            >
              从新建作品开始，或打开示例体验章节编辑、人物设定和伏笔管理。正文与设定保存在本地书库。
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
              <button
                className="dnp-btn dnp-btn-primary"
                style={{ padding: '9px 18px', fontSize: 13 }}
                onClick={() => setCreating(true)}
              >
                {translate('+ 创建我的第一部小说')}
              </button>
              <button
                className="dnp-btn"
                style={{ padding: '9px 18px', fontSize: 13 }}
                disabled={busy}
                onClick={() => void handleSeedDemo()}
              >
                {translate('一键体验示例作品《青冥问道》')}
              </button>
            </div>
          </div>
        )}

        {/* Create book form */}
        {creating && (
          <div className="dnp-card">
            <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 12 }}>{translate('创建新作品')}</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr 1fr', gap: 12, marginBottom: 12 }}>
              <div>
                <label className="dnp-label">{translate('书名 *')}</label>
                <input
                  className="dnp-input"
                  ref={creation}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="如：青冥问道"
                />
              </div>
              <div>
                <label className="dnp-label">题材分类</label>
                <input
                  className="dnp-input"
                  value={newGenre}
                  onChange={(e) => setNewGenre(e.target.value)}
                  placeholder="仙侠 / 玄幻 / 科幻 / 都市 / 悬疑"
                />
              </div>
              <div>
                <label className="dnp-label">目标总字数</label>
                <input
                  className="dnp-input"
                  value={newTarget}
                  onChange={(e) => setNewTarget(e.target.value)}
                />
              </div>
            </div>
            <div style={{ marginBottom: 12 }}>
              <label className="dnp-label">一句话梗概 / 简介</label>
              <textarea
                rows={2}
                className="dnp-textarea"
                value={newBlurb}
                onChange={(e) => setNewBlurb(e.target.value)}
                placeholder="概括核心设定、主角目标与主线冲突…"
              />
            </div>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <button className="dnp-btn" onClick={() => setCreating(false)}>
                {translate('取消')}
              </button>
              <button className="dnp-btn dnp-btn-primary" disabled={busy} onClick={() => void handleCreate()}>
                {translate('确认创建')}
              </button>
            </div>
          </div>
        )}

        {!!library.books.length && (
          <>
            <div className="ns-shelf-tools ns-line">
              <label className="ns-line">
                <Search />
                <input
                  aria-label="搜索作品"
                  placeholder="搜索书名或题材"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
                {query && (
                  <button className="ns-icon" aria-label="清空搜索" onClick={() => search('')}>
                    <X />
                  </button>
                )}
              </label>
              <span className="ns-spacer" />
              <Picker
                name="作品排序"
                value={sort}
                onPick={order}
                options={[
                  { value: 'recent', label: '最近更新' },
                  { value: 'title', label: '书名排序' },
                  { value: 'words', label: '字数最多' },
                ]}
              />
              <div className="ns-line">
                <button
                  className="ns-icon"
                  title="卡片视图"
                  aria-pressed={!list}
                  onClick={() => setList(false)}
                >
                  <LayoutGrid />
                </button>
                <button
                  className="ns-icon"
                  title="列表视图"
                  aria-pressed={list}
                  onClick={() => setList(true)}
                >
                  <Rows3 />
                </button>
              </div>
            </div>
            <div className={'ns-shelf-grid ' + (list ? 'list' : '')}>
              {!visible.length && (
                <div className="ns-shelf-empty">
                  <p>没有找到相符的作品</p>
                  <button className="dnp-btn" onClick={() => search('')}>
                    显示全部作品
                  </button>
                </div>
              )}
              {visible.map((b) => {
                const pct =
                  b.targetWords > 0 ? Math.min(100, Math.floor((b.totalWords / b.targetWords) * 100)) : 0
                const current = b.id === activeBook?.id
                const edit = () => onEditBook(b)
                const disabled = busy || !!metaDraft
                return (
                  <article key={b.id} className="ns-shelf-book dnp-card" data-active={current}>
                    <button
                      className="ns-cover-button"
                      title={b.cover ? '查看或更换封面' : '上传封面'}
                      aria-label={'修改封面 ' + b.title}
                      onClick={edit}
                      disabled={disabled}
                    >
                      <BookCover book={b} />
                      <span className="ns-cover-edit">
                        <ImagePlus size={18} />
                        {b.cover ? '更换封面' : '上传封面'}
                      </span>
                    </button>
                    <div className="ns-shelf-detail">
                      <div className="ns-line">
                        <button
                          className="ns-shelf-title ns-line"
                          title={b.title + ' · 修改书名与封面'}
                          aria-label={'修改书名 ' + b.title}
                          disabled={disabled}
                          onClick={edit}
                        >
                          <span>{b.title}</span>
                          <Pencil />
                        </button>
                        <button
                          className="ns-icon"
                          title="更多操作"
                          aria-label={'更多操作 ' + b.title}
                          aria-expanded={more === b.id}
                          onClick={() => expand(more === b.id ? '' : b.id)}
                        >
                          <Ellipsis />
                        </button>
                      </div>
                      <div className="ns-line ns-shelf-tags">
                        {current && <span>当前作品</span>}
                        {b.genre && <small className="ns-truncate">{b.genre}</small>}
                        <small>{translate(BOOK_STATUS_LABELS[b.status] ?? b.status)}</small>
                      </div>
                      {current && currentChapter ? (
                        <p className="ns-continue" title={b.blurb}>
                          <strong className="ns-truncate">上次写到 · {currentChapter}</strong>
                          {excerpt || b.blurb || '从第一句开始'}
                        </p>
                      ) : (
                        <p title={b.blurb}>{b.blurb || '暂无简介'}</p>
                      )}
                      <div className="ns-shelf-progress">
                        <div className="ns-line">
                          <span>
                            {b.chapterCount} 章 · {fmtWords(b.totalWords)} 字
                          </span>
                          <span title={'目标 ' + fmtWords(b.targetWords) + ' 字'}>
                            {pct === 0 && b.totalWords > 0 && b.targetWords > 0 ? '<1' : pct}%
                          </span>
                        </div>
                        <div className="dnp-progress-track">
                          <div
                            className="dnp-progress-fill"
                            style={{
                              width: pct + '%',
                              minWidth: b.totalWords && b.targetWords ? 3 : 0,
                              background: T.accent,
                            }}
                          />
                        </div>
                      </div>
                      <div className="ns-line ns-shelf-actions">
                        <button
                          className={'dnp-btn ns-line ' + (current ? 'dnp-btn-primary' : '')}
                          disabled={busy}
                          onClick={() => onSelectBook(b.id)}
                          title={current && currentChapter ? '继续写作 · ' + currentChapter : '打开作品'}
                        >
                          <PenLine />
                          {current ? '继续写作' : '打开作品'}
                        </button>
                        <button
                          className="dnp-btn ns-line"
                          disabled={busy}
                          onClick={() => onPublish(b.id)}
                          aria-label={'前往发布 ' + b.title}
                        >
                          <Send />
                          发布
                        </button>
                      </div>
                    </div>
                    {more === b.id && (
                      <div className="ns-line ns-shelf-extra">
                        <button className="ns-line" disabled={disabled} onClick={edit}>
                          <Pencil />
                          书名与封面
                        </button>
                        <button className="ns-line" onClick={() => void handleExport(b.id, 'md')}>
                          <Download />
                          导出 MD
                        </button>
                        <button className="ns-line" onClick={() => void handleExport(b.id, 'txt')}>
                          <Download />
                          导出 TXT
                        </button>
                        <button className="ns-line" disabled={busy} onClick={() => trash(b)}>
                          <Trash2 />
                          删除
                        </button>
                      </div>
                    )}
                  </article>
                )
              })}
            </div>
          </>
        )}
        {/* 12-week Heatmap + Daily Goal */}
        {library.books.length > 0 && (
          <div className="dnp-card">
            <div
              style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 12 }}
            >
              <strong style={{ fontSize: 13.5 }}>{translate('近 12 周创作热力图')}</strong>
              <small className="ns-quiet">
                今日 {fmtWords(todayWords)} / {fmtWords(library.dailyGoal)} 字 · 连续写作 {streak} 天
              </small>
              <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12, color: T.dim }}>{translate('每日目标')}</span>
                <input
                  className="dnp-input"
                  style={{ width: 82, padding: '4px 8px', fontSize: 12 }}
                  ref={goal}
                  value={goalInput}
                  onChange={(e) => setGoalInput(e.target.value)}
                />
                <button className="dnp-btn dnp-btn-sm" disabled={busy} onClick={() => void handleSaveGoal()}>
                  {translate('更新')}
                </button>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(28, minmax(0, 1fr))', gap: 4 }}>
              {heatmap.map((day) => {
                const ratio = Math.min(1, day.words / maxDayWords)
                const opacity = day.words <= 0 ? 0.1 : 0.25 + ratio * 0.75
                return (
                  <div
                    key={day.date}
                    title={`${day.date}：${day.words.toLocaleString('zh-CN')} 字`}
                    style={{
                      height: 15,
                      borderRadius: 3.5,
                      background: day.words >= library.dailyGoal ? T.ok : T.accent,
                      opacity,
                    }}
                  />
                )
              })}
            </div>
          </div>
        )}

        {/* Active Book Settings: Style Guide & TXT Import */}
        {activeBook && (
          <div className="dnp-card">
            <div className="ns-settings-heading ns-line">
              <strong style={{ fontSize: 14 }}>当前作品设置：《{activeBook.title}》</strong>
              <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                <button className="dnp-btn dnp-btn-sm" onClick={() => setImportOpen((v) => !v)}>
                  {importOpen ? '收起 TXT 导入' : '导入 TXT 自动拆章'}
                </button>
                <button
                  className="dnp-btn dnp-btn-sm dnp-btn-primary"
                  onClick={() => {
                    settingsBase.current = activeBook
                    setMetaDraft(
                      metaDraft
                        ? null
                        : {
                            title: activeBook.title,
                            genre: activeBook.genre,
                            status: activeBook.status,
                            targetWords: activeBook.targetWords,
                            blurb: activeBook.blurb,
                            styleGuide: activeBook.styleGuide,
                          },
                    )
                  }}
                >
                  {metaDraft ? translate('取消编辑') : translate('编辑书名、简介与文风')}
                </button>
              </div>
            </div>

            {importOpen && (
              <div style={{ marginBottom: 12, paddingTop: 10, borderTop: `1px dashed ${T.line}` }}>
                <label className="dnp-label">
                  粘贴 TXT 原文（按「第X章 / Chapter X」自动拆分并追加到当前书目）
                </label>
                <textarea
                  rows={6}
                  className="dnp-textarea"
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder={'第一章 初入宗门\n正文内容...\n\n第二章 风起云涌\n正文内容...'}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
                  <button
                    className="dnp-btn dnp-btn-primary"
                    disabled={busy}
                    onClick={() => void handleImportTxt()}
                  >
                    {translate('执行自动拆章导入')}
                  </button>
                </div>
              </div>
            )}

            {metaDraft ? (
              <div style={{ paddingTop: 10, borderTop: `1px dashed ${T.line}` }}>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: '1.4fr 1fr 130px 130px',
                    gap: 10,
                    marginBottom: 10,
                  }}
                >
                  <div>
                    <label className="dnp-label">{translate('书名')}</label>
                    <input
                      className="dnp-input"
                      value={metaDraft.title}
                      onChange={(e) => setMetaDraft({ ...metaDraft, title: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="dnp-label">{translate('题材')}</label>
                    <input
                      className="dnp-input"
                      value={metaDraft.genre}
                      onChange={(e) => setMetaDraft({ ...metaDraft, genre: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="dnp-label">{translate('连载状态')}</label>
                    <Picker
                      name="连载状态"
                      value={metaDraft.status}
                      onPick={(v) => setMetaDraft({ ...metaDraft, status: v as BookStatus })}
                      options={Object.entries(BOOK_STATUS_LABELS).map(([value, v]) => ({ value, label: v }))}
                    />
                  </div>
                  <div>
                    <label className="dnp-label">{translate('目标字数')}</label>
                    <input
                      className="dnp-input"
                      value={metaDraft.targetWords}
                      onChange={(e) =>
                        setMetaDraft({ ...metaDraft, targetWords: Number(e.target.value) || 0 })
                      }
                    />
                  </div>
                </div>
                <div style={{ marginBottom: 10 }}>
                  <label className="dnp-label">{translate('作品简介')}</label>
                  <textarea
                    rows={2}
                    className="dnp-textarea"
                    value={metaDraft.blurb}
                    onChange={(e) => setMetaDraft({ ...metaDraft, blurb: e.target.value })}
                  />
                </div>
                <div style={{ marginBottom: 10 }}>
                  <label className="dnp-label">文风与去 AI 味约束（自动注入每次生成的 AI 上下文包）</label>
                  <textarea
                    rows={5}
                    className="dnp-textarea"
                    value={metaDraft.styleGuide}
                    onChange={(e) => setMetaDraft({ ...metaDraft, styleGuide: e.target.value })}
                  />
                </div>
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                  <button className="dnp-btn" onClick={() => setMetaDraft(null)}>
                    {translate('取消')}
                  </button>
                  <button
                    className="dnp-btn dnp-btn-primary"
                    disabled={busy}
                    onClick={() => void handleSaveBookMeta()}
                  >
                    保存设置
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ fontSize: 12.5, color: T.dim, whiteSpace: 'pre-wrap', lineHeight: 1.65 }}>
                {activeBook.styleGuide}
              </div>
            )}
          </div>
        )}
        {!!library.books.length && (
          <small className="ns-quiet" style={{ overflowWrap: 'anywhere' }}>
            本地书库 · {dataDir}
          </small>
        )}
      </div>
    </div>
  )
}
