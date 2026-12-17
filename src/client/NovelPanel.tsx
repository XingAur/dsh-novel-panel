import { label as translate } from './labels.ts'
import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
  type ErrorInfo,
  type ReactNode,
} from 'react'
import type {
  BookData,
  ChapterMeta,
  ChapterPayload,
  DetectedEntities,
  LibraryIndex,
  LibraryBookSummary,
  VolumeMeta,
  PlotThread,
  StoryBible,
} from '../shared/types.ts'
import { T, fmtWords, rpcCall, localWordCount } from './api.ts'
import { atChapter } from '../shared/continuity.ts'
import { fields, useDraft } from './useDraft.ts'
import { StudioDialog, RecycleDialog } from './StudioDialog.tsx'
import { Publish, useReminders } from './Publish.tsx'
import { BookIdentity } from './BookIdentity.tsx'
import { Conflict, RevisionTools } from './RevisionTools.tsx'
import { BibleView } from './BibleView.tsx'
import { LibraryView } from './LibraryView.tsx'
import { ensureStyles } from './styles.ts'
import { ThreadsView } from './ThreadsView.tsx'

type MainTab = 'write' | 'bible' | 'threads' | 'publish' | 'library'
import { Appearance, useTheme } from './Appearance.tsx'
import { AutoWrite } from './AutoWrite.tsx'
import type { WritingOptions } from '../shared/writing.ts'
import { Directory } from './Directory.tsx'
import { ChapterBoard } from './ChapterBoard.tsx'
import { QuickFind } from './QuickFind.tsx'
import { ExcerptEditor, type Passage } from './ExcerptEditor.tsx'
import { capture, position, replacePassage, type Destination } from './reading.ts'
import { Manuscript } from './Manuscript.tsx'
import { Inspector } from './Inspector.tsx'
import {
  BookOpenText,
  Bookmark,
  ChevronDown,
  Feather,
  Send,
  LibraryBig,
  PenLine,
  RefreshCw,
  Trash2,
} from 'lucide-react'

interface LibraryResponse {
  dataDir: string
  today: string
  todayWords: number
  library: LibraryIndex
}

interface BookBundleResponse {
  book: BookData
  bible: StoryBible
  threads: PlotThread[]
}

const EMPTY_DETECTED: DetectedEntities = { characterIds: [], worldIds: [], threadIds: [] }

function paragraphCount(text: string): number {
  return text
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean).length
}

/* ---------------------------------------------------------------- error boundary */

class PanelBoundary extends Component<{ children: ReactNode }, { error?: string }> {
  state: { error?: string } = {}

  static getDerivedStateFromError(error: unknown): { error: string } {
    return { error: error instanceof Error ? error.message : String(error) }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[dsh-novel-panel]', error, info)
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <div className="dnp-root" style={{ padding: 32 }}>
          <div className="dnp-card" style={{ maxWidth: 520, margin: '40px auto' }}>
            <div style={{ color: T.err, fontWeight: 600, fontSize: 15, marginBottom: 8 }}>
              小说工作台渲染异常
            </div>
            <pre style={{ fontSize: 12, color: T.dim, whiteSpace: 'pre-wrap', marginBottom: 14 }}>
              {this.state.error}
            </pre>
            <button className="dnp-btn dnp-btn-primary" onClick={() => this.setState({ error: undefined })}>
              重试
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

/* ---------------------------------------------------------------- main workbench */

function NovelWorkbench(): ReactNode {
  const [dataDir, setDataDir] = useState('')
  const [library, setLibrary] = useState<LibraryIndex | null>(null)
  const [todayWords, setTodayWords] = useState(0)
  const [book, setBook] = useState<BookData | null>(null)
  const [bible, setBible] = useState<StoryBible>({ characters: [], world: [], timeline: [] })
  const [threads, setThreads] = useState<PlotThread[]>([])
  const [loadError, setLoadError] = useState<string>('')

  const appearance = useTheme()
  const [tab, setTab] = useState<MainTab>('write')
  const [loading, setLoading] = useState(true)
  const root = useRef<HTMLDivElement>(null)
  const [layout, resize] = useState<'wide' | 'medium' | 'small'>('wide')
  const [directory, display] = useState(true)
  const [assistant, assist] = useState(true)
  useEffect(() => {
    if (!root.current || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width
      if (!width) return
      const next = width < 710 ? 'small' : width < 1080 ? 'medium' : 'wide'
      resize(next)
    })
    observer.observe(root.current)
    return () => observer.disconnect()
  }, [loading])
  useEffect(() => {
    display(layout !== 'small')
    assist(layout === 'wide')
  }, [layout])

  const [writing, compose] = useState<WritingOptions | null>(null)
  const [passage, setPassage] = useState<Passage>()
  const [undo, setUndo] = useState<{ chapter: string; before: string; after: string; start: number }>()
  const [destination, aim] = useState<Destination>()
  const [origin, returnTo] = useState<Destination>()
  const [searchSeed, setSearchSeed] = useState('')
  const [tool, setTool] = useState<'history' | 'suggestion' | 'trash' | 'board' | 'search' | null>(null)
  const [platform, choosePlatform] = useState(0)
  const [identity, editBook] = useState<LibraryBookSummary>()
  const [deleting, trashChapter] = useState<ChapterMeta>()
  const [volumeBase, renameVolume] = useState<VolumeMeta>()
  const [volumeError, volumeWarning] = useState('')
  function showVolume(base?: VolumeMeta) {
    renameVolume(base)
    volumeWarning('')
    setVolume(base?.title ?? '第' + ((book?.volumes.length ?? 0) + 1) + '卷')
  }
  function showBook(entry: LibraryBookSummary) {
    setBookMenuOpen(false)
    void guarded(() => editBook(entry))
  }
  const [newVolume, setVolume] = useState<string | null>(null)
  const [locked, setLocked] = useState(false)
  const operating = useRef(false)
  const [detected, setDetected] = useState<DetectedEntities>(EMPTY_DETECTED)

  const [goalSettings, showGoals] = useState(false)
  const [paper, setPaper] = useState<'auto' | 'warm' | 'night'>('auto')
  const [focusMode, setFocusMode] = useState(false)
  const [previewMode, setPreviewMode] = useState(false)
  const [toast, setToast] = useState<string>('')
  const workspace = useRef('')
  const [bookMenuOpen, setBookMenuOpen] = useState(false)
  const proseRef = useRef<HTMLTextAreaElement | null>(null)
  const bookMenuRef = useRef<HTMLDivElement | null>(null)

  useLayoutEffect(() => {
    ensureStyles()
  }, [])

  useEffect(() => {
    if (!bookMenuOpen) return
    const onDown = (e: MouseEvent): void => {
      if (bookMenuRef.current && !bookMenuRef.current.contains(e.target as Node)) {
        setBookMenuOpen(false)
      }
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [bookMenuOpen])

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    setTimeout(() => setToast((prev) => (prev === msg ? '' : prev)), 2800)
  }, [])

  const reminders = useReminders(dataDir, showToast)
  const {
    draft,
    open,
    save: saveCurrentChapter,
    edit,
    resolve,
    conflict,
    state: saveState,
    dirty,
  } = useDraft((res) => {
    setDetected(res.detected)
    setTodayWords(res.dailyWordsToday)
    setLibrary(res.library)
    setBook((prev) =>
      prev
        ? { ...prev, chapters: prev.chapters.map((c) => (c.id === res.chapter.id ? res.chapter : c)) }
        : prev,
    )
  }, showToast)
  const content = draft?.content ?? ''
  const metaDraft = draft?.meta
  const activeChapterId = draft?.chapterId ?? ''
  const setMetaDraft = (meta: NonNullable<typeof metaDraft>) => {
    edit({ meta })
  }
  const setContent = (content: string) => {
    edit({ content })
  }

  async function guarded(action: () => Promise<void> | void) {
    if (operating.current || conflict) return
    operating.current = true
    setLocked(true)
    try {
      if (await saveCurrentChapter()) await action()
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e))
    } finally {
      operating.current = false
      setLocked(false)
    }
  }

  const displayChapter = useCallback(
    (bookId: string, res: ChapterPayload) => {
      const chapterId = res.chapter.id
      open(bookId, res, workspace.current)
      try {
        localStorage.setItem('novel:last:' + workspace.current + ':' + bookId, chapterId)
      } catch {}
      setDetected(res.detected)
      setBook((prev) =>
        prev?.id === bookId
          ? { ...prev, chapters: prev.chapters.map((c) => (c.id === chapterId ? res.chapter : c)) }
          : prev,
      )
    },
    [open],
  )

  const loadChapter = useCallback(
    async (bookId: string, chapterId: string) => {
      displayChapter(bookId, await rpcCall<ChapterPayload>('chapter.get', { bookId, chapterId }))
    },
    [displayChapter],
  )

  const loadBook = useCallback(
    async (bookId: string, preferredChapterId?: string, mode: 'sync' | 'switch' | 'reminder' = 'sync') => {
      const res = await rpcCall<BookBundleResponse>('book.get', { bookId })
      if (mode === 'reminder' && !res.book.chapters.some((c) => c.id === preferredChapterId))
        throw new Error('找不到提醒中的章节，可能已移入回收站')
      const targetCh =
        preferredChapterId && res.book.chapters.some((c) => c.id === preferredChapterId)
          ? preferredChapterId
          : (res.book.chapters[0]?.id ?? '')
      const payload = targetCh
        ? await rpcCall<ChapterPayload>('chapter.get', { bookId, chapterId: targetCh })
        : null
      // Resolve both reads and the library update before changing the displayed manuscript.
      if (mode !== 'sync') {
        await rpcCall('books', { action: 'set-active', bookId })
        setLibrary((prev) => (prev ? { ...prev, activeBookId: bookId } : prev))
      }
      if (payload) {
        displayChapter(bookId, payload)
      } else {
        open(bookId, null)
        setDetected(EMPTY_DETECTED)
      }
      setBook(res.book)
      setBible(res.bible)
      setThreads(res.threads)
    },
    [displayChapter, open],
  )

  const loadAll = useCallback(
    async (keepChapter = false) => {
      setLoadError('')
      try {
        const res = await rpcCall<LibraryResponse>('library', {})
        workspace.current = res.dataDir
        setDataDir(res.dataDir)
        setLibrary(res.library)
        setTodayWords(res.todayWords)
        const targetBookId =
          res.library.activeBookId && res.library.books.some((b) => b.id === res.library.activeBookId)
            ? res.library.activeBookId
            : res.library.books[0]?.id
        if (targetBookId) {
          let preferred = keepChapter ? activeChapterId : undefined
          try {
            preferred ||= localStorage.getItem('novel:last:' + res.dataDir + ':' + targetBookId) ?? undefined
          } catch {}
          await loadBook(targetBookId, preferred)
        } else {
          setBook(null)
          open('', null)
          setTab('library')
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : '无法连接到 Host 服务'
        setLoadError(msg)
        showToast(`加载失败：${msg}`)
      } finally {
        setLoading(false)
      }
    },
    [activeChapterId, loadBook, showToast],
  )

  useEffect(() => {
    void guarded(() => loadAll(false))
  }, [])

  async function switchBook(
    bookId: string,
    destination: MainTab = 'write',
    chapterId?: string,
  ): Promise<void> {
    if (bookId === book?.id) {
      if (chapterId) {
        await switchChapter(chapterId)
        returnTo(undefined)
      }
    } else {
      let last = chapterId
      try {
        last ||= localStorage.getItem('novel:last:' + workspace.current + ':' + bookId) ?? undefined
      } catch {}
      await loadBook(bookId, last, chapterId ? 'reminder' : 'switch')
    }
    setLoadError('')
    setTab(destination)
    setFocusMode(false)
    setPreviewMode(false)
  }

  function openPublication(id: string, chapter?: string, site?: number) {
    void guarded(async () => {
      await switchBook(id, 'publish', chapter)
      if (site !== undefined) choosePlatform(site)
    })
  }

  async function switchChapter(chapterId: string): Promise<void> {
    if (!book || chapterId === activeChapterId) return
    await loadChapter(book.id, chapterId)
  }

  async function refreshStats() {
    const res = await rpcCall<LibraryResponse>('library')
    setLibrary(res.library)
    setTodayWords(res.todayWords)
  }

  async function saveVolume() {
    if (!book || !newVolume?.trim()) return
    try {
      const res = await rpcCall<{ book: BookData }>('book.mutate', {
        bookId: book.id,
        action: volumeBase ? 'update-volume' : 'add-volume',
        title: newVolume.trim(),
        volumeId: volumeBase?.id,
        base: volumeBase,
      })
      setVolume(null)
      setBook(res.book)
      showToast(volumeBase ? '卷名已更新' : '已新建「' + newVolume.trim() + '」')
      await refreshStats().catch((e) => showToast(e.message))
    } catch (e) {
      volumeWarning((e as Error).message)
    }
  }

  async function addChapter(volumeId?: string): Promise<void> {
    if (!book) return
    const nextIdx = book.chapters.length + 1
    const res = await rpcCall<{ chapter: ChapterMeta; book: BookData }>('book.mutate', {
      bookId: book.id,
      action: 'add-chapter',
      volumeId: volumeId ?? book.volumes[book.volumes.length - 1]?.id,
      title: `第${nextIdx}章`,
    })
    setBook(res.book)
    await loadChapter(book.id, res.chapter.id)
    returnTo(undefined)
    setPreviewMode(false)
    aim({ id: res.chapter.id })
    await refreshStats()
    showToast(`已新建「${res.chapter.title}」`)
  }

  async function moveChapter(chapterId: string, direction: 'up' | 'down'): Promise<void> {
    if (!book) return
    const res = await rpcCall<{ book: BookData }>('book.mutate', {
      bookId: book.id,
      action: 'move-chapter',
      chapterId,
      direction,
    })
    setBook(res.book)
    if (activeChapterId) await loadChapter(book.id, activeChapterId)
  }

  async function deleteChapter(chapterId: string, title: string): Promise<void> {
    if (!book) return
    const res = await rpcCall<{ book: BookData }>('book.mutate', {
      bookId: book.id,
      action: 'delete-chapter',
      chapterId,
    })
    setBook(res.book)
    if (origin?.id === chapterId || chapterId === activeChapterId) returnTo(undefined)
    if (chapterId === activeChapterId) {
      const next = res.book.chapters[0]?.id
      if (next) await loadChapter(book.id, next)
      else {
        open(book.id, null)
      }
    }
    await refreshStats()
    showToast(`已移到回收站「${title}」`)
  }

  const scoped = useMemo(
    () =>
      book && activeChapterId
        ? atChapter(book, activeChapterId, bible, threads)
        : { bible, threads, nearby: [] },
    [book, activeChapterId, bible, threads],
  )
  const detectedChars = scoped.bible.characters.filter((c) => detected.characterIds.includes(c.id))
  const detectedWorld = useMemo(
    () => bible.world.filter((w) => detected.worldIds.includes(w.id)),
    [bible.world, detected.worldIds],
  )
  const detectedThreads = scoped.threads.filter(
    (t) => detected.threadIds.includes(t.id) || scoped.nearby.includes(t),
  )
  const currentWords = useMemo(() => localWordCount(content), [content])
  const currentParas = useMemo(() => paragraphCount(content), [content])
  const readMinutes = Math.max(1, Math.ceil(currentWords / 500))
  const go = (to: MainTab, goal = false) =>
    void guarded(() => {
      setTab(to)
      showGoals(goal)
      dismiss()
      setFocusMode(false)
      setBookMenuOpen(false)
    })
  const openTool = (name: NonNullable<typeof tool>, query = '') =>
    void guarded(() => {
      setSearchSeed(query)
      setTool(name)
    })
  const overlay =
    tab === 'write' && !focusMode && ((layout !== 'wide' && assistant) || (layout === 'small' && directory))
  function dismiss() {
    if (layout !== 'wide') assist(false)
    if (layout === 'small') display(false)
  }
  const active = book?.chapters.find((c) => c.id === activeChapterId)
  const chapterKey = dataDir + ':' + book?.id + ':' + activeChapterId
  const chapterIndex = book?.chapters.findIndex((c) => c.id === activeChapterId) ?? -1
  useEffect(() => {
    returnTo(undefined)
    setUndo(undefined)
    aim(undefined)
  }, [dataDir, book?.id])
  const previous = book?.chapters[chapterIndex - 1]
  function navigate(target: Destination, returning = false) {
    const el = proseRef.current
    const from = activeChapterId ? { id: activeChapterId, position: el ? capture(el) : undefined } : undefined
    void guarded(async () => {
      if (!book?.chapters.some((c) => c.id === target.id)) throw new Error('来源章节已移除')
      await switchChapter(target.id)
      setTool(null)
      dismiss()
      setPreviewMode(false)
      setTab('write')
      returnTo(returning ? undefined : from)
      aim(target)
    })
  }
  function updatePassage(replacement: string) {
    if (!passage || !draft) return
    const { start, end, text } = passage
    const next = replacePassage(content, start, end, text, replacement)
    if (next === undefined) {
      showToast('原文已变化，请重新选择')
      return
    }
    setUndo({ chapter: chapterKey, before: content, after: next, start })
    setPassage(undefined)
    edit({ content: next })
    aim({ id: activeChapterId, caret: start + replacement.length })
  }
  const volume = book?.volumes.find((v) => v.id === active?.volumeId)
  const tree = useMemo(
    () =>
      book &&
      library && (
        <Directory
          key={book.id}
          scope={dataDir}
          book={book}
          active={activeChapterId}
          today={todayWords}
          goal={library.dailyGoal}
          select={(id) =>
            void guarded(async () => {
              await switchChapter(id)
              returnTo(undefined)
              if (layout === 'small') display(false)
            })
          }
          search={(q) => openTool('search', q)}
          board={() => openTool('board')}
          volume={() => showVolume()}
          rename={showVolume}
          add={(id) =>
            void guarded(async () => {
              await addChapter(id)
              if (layout === 'small') display(false)
            })
          }
          move={(id, dir) => void guarded(() => moveChapter(id, dir))}
          remove={(c) => trashChapter(c)}
          close={() => display(false)}
          goalSettings={() => go('library', true)}
        />
      ),
    [book, library, dataDir, todayWords, activeChapterId, layout, conflict],
  )

  if (loading) {
    return (
      <div
        className="dnp-root"
        style={{ alignItems: 'center', justifyContent: 'center', color: T.dim, fontSize: 13 }}
      >
        {translate('正在加载小说创作工作台…')}
      </div>
    )
  }

  return (
    <div
      className="dnp-root"
      ref={root}
      data-layout={layout}
      data-focus={focusMode}
      data-view={tab}
      data-novel-theme={appearance.theme}
      onKeyDown={(e) => {
        if (e.nativeEvent?.isComposing) return
        if (e.key === 'Escape') {
          if (newVolume !== null) setVolume(null)
          else if (tool) setTool(null)
          else if (bookMenuOpen) setBookMenuOpen(false)
          else if (overlay) dismiss()
          else if (origin && tab === 'write') navigate(origin, true)
          else setFocusMode(false)
        }
        if (
          (e.ctrlKey || e.metaKey) &&
          ((e.shiftKey && e.key.toLowerCase() === 'f') || (!e.shiftKey && e.key.toLowerCase() === 'k')) &&
          book &&
          tab === 'write' &&
          !tool &&
          !conflict
        ) {
          e.preventDefault()
          e.stopPropagation()
          openTool('search')
        }
      }}
      data-paper={paper}
      aria-busy={locked}
      style={locked ? { pointerEvents: 'none' } : undefined}
    >
      {conflict && draft && (
        <Conflict
          draft={draft}
          right={conflict.content}
          meta={fields(conflict.chapter)}
          apply={(text, meta) => {
            resolve(text, meta)
            setBook((prev) =>
              prev
                ? {
                    ...prev,
                    chapters: prev.chapters.map((c) => (c.id === conflict.chapter.id ? conflict.chapter : c)),
                  }
                : prev,
            )
            setDetected(conflict.detected)
          }}
        />
      )}
      {writing && draft && !conflict && (
        <AutoWrite
          draft={draft}
          options={writing}
          close={() => compose(null)}
          apply={(content) => {
            compose(null)
            dismiss()
            setPreviewMode(false)
            if (content !== draft.content) edit({ content })
          }}
        />
      )}
      {passage && draft && !conflict && (
        <ExcerptEditor
          draft={draft}
          selected={passage}
          close={() => {
            setPassage(undefined)
            proseRef.current?.focus()
          }}
          apply={updatePassage}
        />
      )}
      {tool === 'search' && book && !conflict && (
        <QuickFind
          book={book}
          bible={scoped.bible}
          threads={scoped.threads}
          seed={searchSeed}
          close={() => {
            setTool(null)
            proseRef.current?.focus()
          }}
          jump={(id, query) => navigate({ id, query })}
        />
      )}
      {tool === 'board' && book && !conflict && (
        <ChapterBoard
          book={book}
          current={activeChapterId}
          close={() => setTool(null)}
          jump={(id) => navigate({ id })}
        />
      )}
      {tool && tool !== 'search' && tool !== 'board' && !conflict && (
        <RevisionTools
          mode={tool}
          draft={draft}
          bookId={book?.id}
          close={() => setTool(null)}
          reload={() => {
            setTool(null)
            void guarded(() => loadAll(true))
          }}
          apply={(content, meta) => {
            setTool(null)
            if (content !== draft?.content || meta !== draft?.meta) {
              edit({ content, meta })
            }
          }}
        />
      )}
      {deleting && (
        <RecycleDialog
          title={deleting.id === activeChapterId ? metaDraft?.title || deleting.title : deleting.title}
          close={() => trashChapter(undefined)}
          confirm={() => void guarded(() => deleteChapter(deleting.id, deleting.title))}
        />
      )}
      {identity && (
        <BookIdentity
          book={identity}
          close={() => editBook(undefined)}
          saved={(updated) => {
            editBook(undefined)
            if (book?.id === updated.id) setBook(updated)
            void refreshStats().catch((e) => showToast(e.message))
            showToast('书名与封面已保存')
          }}
        />
      )}
      {newVolume !== null && !conflict && (
        <StudioDialog
          title={volumeBase ? '修改卷名' : translate('新建卷')}
          icon={<PenLine size={18} />}
          close={() => setVolume(null)}
          busy={locked}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void guarded(saveVolume)
            }}
          >
            <div className="ns-write-body ns-form-stack">
              <label>
                卷名
                <input
                  className="dnp-input"
                  data-select=""
                  value={newVolume}
                  disabled={locked}
                  onChange={(e) => setVolume(e.target.value)}
                />
              </label>
            </div>
            {volumeError && (
              <p role="alert" className="ns-write-error">
                {volumeError}
              </p>
            )}
            <footer className="dnp-actions">
              <button className="dnp-btn" type="button" disabled={locked} onClick={() => setVolume(null)}>
                取消
              </button>
              <button
                className="dnp-btn dnp-btn-primary"
                disabled={locked || !newVolume.trim() || newVolume.trim() === volumeBase?.title}
              >
                {volumeBase ? '保存卷名' : translate('创建')}
              </button>
            </footer>
          </form>
        </StudioDialog>
      )}
      {!focusMode && (
        <header className="ns-top">
          <div className="dnp-book-select-wrap" ref={bookMenuRef}>
            <button
              className="ns-line ns-brand"
              aria-expanded={bookMenuOpen}
              title="切换作品"
              onClick={() => setBookMenuOpen(!bookMenuOpen)}
            >
              <span className="ns-logo">
                <Feather />
              </span>
              <span className="ns-truncate">{book?.title ?? '小说工作台'}</span>
              <ChevronDown size={15} />
            </button>
            {bookMenuOpen && (
              <div className="dnp-dropdown-menu dnp-scroll">
                {library?.books
                  .filter((b) => b.id === book?.id)
                  .map((b) => (
                    <button key={'edit-' + b.id} className="dnp-dropdown-item" onClick={() => showBook(b)}>
                      修改书名与封面
                      <PenLine size={15} />
                    </button>
                  ))}
                {library?.books.map((b) => (
                  <button
                    key={b.id}
                    className={'dnp-dropdown-item ' + (b.id === book?.id ? 'active' : '')}
                    onClick={() => {
                      setBookMenuOpen(false)
                      void guarded(() => switchBook(b.id, tab === 'publish' ? 'publish' : 'write'))
                    }}
                  >
                    <span className="ns-truncate">{b.title}</span>
                    <small>{fmtWords(b.totalWords)} 字</small>
                  </button>
                ))}
                <button className="dnp-dropdown-item" onClick={() => go('library')}>
                  {translate('+ 新建作品 / 管理书架')}
                </button>
              </div>
            )}
          </div>
          <nav>
            {(
              [
                ['write', '写作', PenLine],
                ['bible', '设定集', BookOpenText],
                ['threads', '伏笔板', Bookmark],
                ['publish', '发布', Send],
                ['library', '书架', LibraryBig],
              ] as const
            ).map(([id, title, Icon]) => (
              <button
                key={id}
                aria-current={tab === id ? 'page' : undefined}
                disabled={!book && id !== 'library'}
                onClick={() => go(id)}
              >
                <Icon />
                {translate(title)}
                {id === 'publish' && reminders.due > 0 && (
                  <b className="ns-reminder-badge" title="已到时间的发文提醒">
                    {reminders.due}
                  </b>
                )}
              </button>
            ))}
          </nav>
          <div className="ns-line ns-utilities">
            {tab === 'write' && draft && (
              <button
                className="ns-save"
                aria-live="polite"
                title="保存本章 Ctrl+S"
                onClick={() => void saveCurrentChapter()}
                data-state={saveState}
              >
                {saveState === 'saving'
                  ? translate('保存中…')
                  : saveState === 'error'
                    ? translate('重试保存')
                    : dirty
                      ? translate('保存 *')
                      : translate('已保存')}
              </button>
            )}
            <Appearance {...appearance} />
            <button
              className="ns-icon"
              title="从磁盘重新读取（Agent 修改文件后点此同步）"
              aria-label="同步"
              onClick={() => void guarded(() => loadAll(true))}
            >
              <RefreshCw />
            </button>
            <button className="ns-icon" title={translate('回收站')} onClick={() => openTool('trash')}>
              <Trash2 />
            </button>
          </div>
        </header>
      )}
      {loadError && library && (
        <div role="alert" style={{ color: T.err, padding: 10 }}>
          {loadError}
        </div>
      )}
      {/* Toast */}
      {toast && (
        <div role="status" className="dnp-toast">
          {toast}
        </div>
      )}

      {/* ---------------- ERROR FALLBACK (NEVER BLANK!) ---------------- */}
      {loadError && !library ? (
        <div
          style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}
        >
          <div
            className="dnp-card"
            style={{ maxWidth: 480, width: '100%', textAlign: 'center', padding: 28 }}
          >
            <div style={{ fontSize: 28, marginBottom: 8 }}>⚠️</div>
            <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 6 }}>未能连接到小说工作台后端</div>
            <div style={{ fontSize: 12.5, color: T.dim, lineHeight: 1.6, marginBottom: 16 }}>
              调用 <code>/novel/library</code> RPC 失败（{loadError}）。
              <br />
              请确认 DSH 桌面端已完成重启并加载了 <code>dsh-novel-panel</code> Host 插件。
            </div>
            <button className="dnp-btn dnp-btn-primary" onClick={() => void guarded(() => loadAll(false))}>
              {translate('重新连接')}
            </button>
          </div>
        </div>
      ) : (
        /* ---------------- BODY BY TAB ---------------- */
        <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
          {tab === 'publish' && book && library && (
            <Publish
              draft={draft}
              book={book}
              library={library}
              reminders={reminders}
              platform={platform}
              choose={choosePlatform}
              select={openPublication}
              edit={(query?: string) => {
                setPreviewMode(false)
                if (query) aim({ id: activeChapterId, query })
                go('write')
              }}
            />
          )}
          {tab === 'library' && library && (
            <LibraryView
              onEditBook={showBook}
              onPublish={openPublication}
              key={book?.id}
              dataDir={dataDir}
              todayWords={todayWords}
              library={library}
              activeBook={book}
              showGoal={goalSettings}
              currentChapter={active?.title}
              excerpt={(() => {
                const text = content.replace(/\r\n?/g, '\n')
                const end = position(chapterKey, text)?.end || 0
                return (text.slice(Math.max(end - 45, 0), end).trim() || text.slice(0, 45).trim())
                  .split('\n')
                  .at(-1)
              })()}
              onSelectBook={(id) =>
                void guarded(async () => {
                  await switchBook(id)
                  if (id === book?.id && activeChapterId) aim({ id: activeChapterId })
                })
              }
              onLibraryChanged={(nextLib, createdBook) => {
                setLibrary(nextLib)
                void guarded(async () => {
                  await loadAll(!createdBook)
                  if (createdBook) setTab('write')
                })
              }}
              onBookMetaUpdated={() => void guarded(() => loadAll(true))}
              onToast={showToast}
            />
          )}

          {tab === 'bible' && book && (
            <BibleView
              bookId={book.id}
              chapters={book.chapters}
              bible={bible}
              key={book.id}
              onUpdated={(next) => {
                setBible(next)
                if (activeChapterId) void guarded(() => loadChapter(book.id, activeChapterId))
              }}
              onToast={showToast}
            />
          )}

          {tab === 'threads' && book && (
            <ThreadsView
              bookId={book.id}
              activeChapterId={activeChapterId}
              chapters={book.chapters}
              threads={threads}
              key={book.id}
              onUpdated={(next) => {
                setThreads(next)
                if (activeChapterId) void guarded(() => loadChapter(book.id, activeChapterId))
              }}
              onToast={showToast}
            />
          )}

          {tab === 'write' && book && (
            <div className="ns-work">
              {overlay && <button className="ns-scrim" aria-label="关闭侧栏" onClick={dismiss} />}
              {!focusMode && directory && tree}
              {metaDraft && draft ? (
                <Manuscript
                  body={content}
                  bookId={book.id}
                  previous={previous}
                  chapter={chapterKey}
                  lookup={(q) => openTool('search', q)}
                  rewrite={(p) => void guarded(() => setPassage(p))}
                  destination={destination?.id === activeChapterId ? destination : undefined}
                  arrived={() => aim(undefined)}
                  back={origin ? () => navigate(origin, true) : undefined}
                  undo={
                    undo?.chapter === chapterKey && undo.after === content && !locked && !conflict
                      ? () => {
                          edit({ content: undo.before })
                          setPreviewMode(false)
                          aim({ id: activeChapterId, caret: undo.start })
                          setUndo(undefined)
                          showToast('已恢复原选段')
                        }
                      : undefined
                  }
                  volume={volume?.title ?? ''}
                  meta={metaDraft}
                  setBody={setContent}
                  change={setMetaDraft}
                  words={currentWords}
                  paragraphs={currentParas}
                  minutes={readMinutes}
                  disabled={locked || !!passage || !!writing || !!conflict || !!tool || newVolume !== null}
                  refText={proseRef}
                  focus={focusMode}
                  preview={previewMode}
                  paper={paper}
                  setPaper={setPaper}
                  toast={showToast}
                  toggleDirectory={() => {
                    if (layout === 'small') assist(false)
                    display(!directory)
                  }}
                  toggleAssistant={() => {
                    if (layout === 'small') display(false)
                    assist(!assistant)
                  }}
                  toggleFocus={() => setFocusMode(!focusMode)}
                  togglePreview={() => setPreviewMode(!previewMode)}
                  history={() => openTool('history')}
                />
              ) : (
                <div className="ns-empty">
                  <PenLine />
                  <h2>写下第一章</h2>
                  <button
                    className="dnp-btn dnp-btn-primary"
                    onClick={() => void guarded(() => addChapter())}
                  >
                    新建章节
                  </button>
                </div>
              )}
              {!focusMode && assistant && metaDraft && (
                <Inspector
                  bookId={book.id}
                  chapterId={activeChapterId}
                  meta={metaDraft}
                  change={setMetaDraft}
                  characters={detectedChars}
                  world={detectedWorld}
                  threads={detectedThreads}
                  disabled={locked || !!passage || !!writing || !!conflict || !!tool}
                  close={() => assist(false)}
                  compose={(options) => void guarded(() => compose(options))}
                  compare={() => openTool('suggestion')}
                  toast={showToast}
                  run={guarded}
                  content={content}
                  selection={() => {
                    const el = proseRef.current
                    return el ? content.slice(el.selectionStart, el.selectionEnd) : ''
                  }}
                  lookup={(q) => openTool('search', q)}
                  source={(id) => navigate({ id })}
                  openBible={() => go('bible')}
                  openThreads={() => go('threads')}
                />
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function NovelPanelPage(): ReactNode {
  return (
    <PanelBoundary>
      <NovelWorkbench />
    </PanelBoundary>
  )
}
