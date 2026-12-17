import { Picker } from './Picker.tsx'
import { useLayoutEffect, useState, useMemo, useRef, useEffect, type RefObject } from 'react'
import {
  AlignLeft,
  Bold,
  BookOpen,
  Sparkles,
  Undo2,
  ChevronDown,
  ChevronUp,
  Clock3,
  Copy,
  Eye,
  History,
  Italic,
  List,
  Maximize2,
  Minimize2,
  PanelLeft,
  PanelRight,
  PenLine,
  Quote,
  Search,
  SeparatorHorizontal,
  TextCursorInput,
  Type,
  X,
} from 'lucide-react'
import { lineBottom, position, persist, reveal, signature, type Destination } from './reading.ts'
import { excerptLimit } from '../shared/writing.ts'
import type { Passage } from './ExcerptEditor.tsx'
import type { ChapterPayload } from '../shared/types.ts'
import { CHAPTER_STATUS_LABELS, rpcCall } from './api.ts'
import { label as t } from './labels.ts'
import type { Meta } from './useDraft.ts'
import { useTypography } from './Appearance.tsx'
import { Preview } from './RevisionTools.tsx'
type Paper = 'auto' | 'warm' | 'night'
interface Props {
  bookId: string
  previous?: { id: string; title: string; updatedAt: string }
  destination?: Destination
  arrived: () => void
  back?: () => void
  lookup: (s: string) => void
  rewrite: (passage: Passage) => void
  undo?: () => void
  body: string
  meta: Meta
  chapter: string
  volume: string
  words: number
  paragraphs: number
  minutes: number
  disabled: boolean
  focus: boolean
  paper: Paper
  preview: boolean
  refText: RefObject<HTMLTextAreaElement>
  setBody: (s: string) => void
  change: (m: Meta) => void
  setPaper: (p: Paper) => void
  toggleDirectory: () => void
  toggleAssistant: () => void
  toggleFocus: () => void
  togglePreview: () => void
  history: () => void
  toast: (s: string) => void
}
export function Manuscript({
  bookId,
  previous,
  destination,
  arrived,
  back,
  lookup,
  rewrite,
  undo,
  body,
  meta,
  chapter,
  volume,
  words,
  paragraphs,
  minutes,
  disabled,
  focus,
  paper,
  preview,
  refText,
  setBody,
  change,
  setPaper,
  toggleDirectory,
  toggleAssistant,
  toggleFocus,
  togglePreview,
  history,
  toast,
}: Props) {
  const [settings, setSettings] = useState(false)
  const { size, height, serif, typewriter, update } = useTypography()
  const [find, search] = useState(false)
  const [query, type] = useState('')
  const [index, move] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const matches = useMemo(() => {
    const result: number[] = []
    if (!find || !query) return result
    const s = body.replace(/\r\n?/g, '\n').toLowerCase(),
      q = query.toLowerCase()
    for (let i = s.indexOf(q); i !== -1; i = s.indexOf(q, i + q.length)) result.push(i)
    return result
  }, [body, query, find])
  const [passage, select] = useState<Passage>()
  const toolbar = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = refText.current,
      bar = toolbar.current,
      main = bar?.offsetParent
    if (!el || !bar || !passage || !main) return
    const outer = main.getBoundingClientRect()
    const rect = el.getBoundingClientRect()
    const top = rect.top - outer.top - el.scrollTop
    const above =
      top + lineBottom(el, passage.start) - parseFloat(getComputedStyle(el).lineHeight) - bar.offsetHeight - 8
    const below = top + lineBottom(el, passage.end) + 8
    const max = outer.height - bar.offsetHeight - 44
    // Prefer the gap above the first selected line. Long selections can fill the viewport.
    bar.style.top = Math.min(max, Math.max(4, above >= 45 ? above : below <= max ? below : 45)) + 'px'
  }, [passage])
  const composing = useRef(false)
  const [tail, showTail] = useState<string[]>([])
  const [expanded, expand] = useState(false)
  const delayed = useRef<ReturnType<typeof setTimeout>>()
  function remember() {
    const el = refText.current
    if (!el) return
    clearTimeout(delayed.current)
    delayed.current = setTimeout(() => persist(chapter, el), 250)
  }
  const frame = useRef<number>()
  function centerCaret() {
    if (!typewriter || composing.current || !refText.current) return
    if (frame.current) cancelAnimationFrame(frame.current)
    const el = refText.current
    frame.current = requestAnimationFrame(() => {
      if (el === refText.current && !composing.current && el.selectionStart === el.selectionEnd)
        el.scrollTop = Math.max(0, lineBottom(el, el.selectionStart) - el.clientHeight / 2)
    })
  }
  function selection() {
    const el = refText.current
    if (!el || disabled || composing.current || find) return
    if (el.selectionStart === el.selectionEnd) {
      select(undefined)
      return
    }
    const value = el.value.slice(el.selectionStart, el.selectionEnd)
    const text = value.trim()
    const start = el.selectionStart + value.length - value.trimStart().length
    select(text ? { text, start, end: start + text.length, mode: 'polish' } : undefined)
  }
  useLayoutEffect(() => {
    const el = refText.current
    if (!el) return
    const last = position(chapter, el.value)
    el.setSelectionRange(last?.start ?? 0, last?.end ?? 0)
    el.scrollTop = last?.scroll ?? 0
    const flush = () => persist(chapter, el)
    window.addEventListener('pagehide', flush)
    return () => {
      clearTimeout(delayed.current)
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [preview, chapter])
  useLayoutEffect(() => {
    const el = refText.current
    if (!destination || !el || disabled) return
    const { query, position: p } = destination
    if (destination.caret !== undefined) reveal(el, destination.caret, destination.caret)
    else if (p && p.signature === signature(el.value)) reveal(el, p.start, p.end, p.scroll)
    else if (query) {
      const at = el.value.toLowerCase().indexOf(query.toLowerCase())
      if (at >= 0) reveal(el, at, at + query.length)
      else toast('已到达章节，正文中未找到相同文字')
    } else el.focus({ preventScroll: true })
    arrived()
  }, [destination, chapter, disabled, preview])
  useEffect(() => {
    let live = true
    showTail([])
    expand(false)
    if (previous)
      void rpcCall<ChapterPayload>('chapter.get', { bookId, chapterId: previous.id })
        .then(({ content }) => {
          if (live)
            showTail(
              content
                .trim()
                .split(/\r?\n+|(?<=[。！？…][”」]?)(?![”」])/u)
                .map((s) => s.trim())
                .filter(Boolean)
                .slice(-3)
                .map((s) => s.slice(-400)),
            )
        })
        .catch(() => {})
    return () => {
      live = false
    }
  }, [bookId, previous?.id, previous?.updatedAt])
  useEffect(() => {
    select(undefined)
  }, [chapter, preview, disabled, find])
  useEffect(() => {
    type('')
    search(false)
    move(0)
  }, [chapter])
  useEffect(() => {
    if (!settings || typeof document === 'undefined') return
    const close = (e: MouseEvent) => {
      if (!pop.current?.contains(e.target as Node)) setSettings(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [settings])
  function locate(n: number) {
    const el = refText.current
    if (!el || !matches.length) return
    const at = (n + matches.length) % matches.length
    const pos = matches[at]
    move(at)
    reveal(el, pos, pos + query.length)
    remember()
  }
  function startFind() {
    if (preview) togglePreview()
    search(true)
    setSettings(false)
    requestAnimationFrame(() => input.current?.select())
  }
  function wrap(left: string, right = '') {
    const el = refText.current
    if (!el || disabled) return
    const start = el.selectionStart,
      end = el.selectionEnd
    const inner = el.value.slice(start, end),
      inserted = left + inner + right
    el.focus()
    if (!document.execCommand('insertText', false, inserted))
      setBody(el.value.slice(0, start) + inserted + el.value.slice(end))
    el.setSelectionRange(start + left.length, start + left.length + inner.length)
    remember()
  }
  function copy() {
    if (!navigator.clipboard) {
      toast('剪贴板不可用')
      return
    }
    void navigator.clipboard.writeText(meta.title + '\n\n' + body).then(
      () => toast('已复制本章'),
      () => toast('复制失败，请检查剪贴板权限'),
    )
  }
  return (
    <main
      className="ns-manuscript"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'f') {
          e.preventDefault()
          startFind()
        }
        if (e.key === 'Escape' && (passage || back) && !find && !settings && !e.nativeEvent.isComposing) {
          e.stopPropagation()
          if (passage) {
            select(undefined)
            refText.current?.focus()
          } else back?.()
          return
        }
        if (e.key === 'Escape' && (find || settings)) {
          e.stopPropagation()
          search(false)
          setSettings(false)
          refText.current?.focus()
        }
      }}
    >
      <div className="ns-toolbar">
        {!focus && (
          <button title="切换目录" onClick={toggleDirectory}>
            <PanelLeft />
          </button>
        )}
        <div className="ns-typeset" ref={pop}>
          <button title="排版与纸张" aria-expanded={settings} onClick={() => setSettings(!settings)}>
            <Type />
            <ChevronDown size={12} />
          </button>
          {settings && (
            <div className="ns-pop">
              <b>排版与纸张</b>
              <label className="ns-typewriter">
                打字机滚动
                <input
                  type="checkbox"
                  checked={typewriter}
                  onChange={(e) => update({ typewriter: e.target.checked })}
                />
              </label>
              {!preview && (
                <div className="ns-line ns-format">
                  {(
                    [
                      [Bold, '加粗', '**', '**'],
                      [Italic, '斜体', '*', '*'],
                      [Quote, '对白', '「', '」'],
                      [List, '列表', '- ', ''],
                      [SeparatorHorizontal, '分隔线', '\n\n***\n\n', ''],
                    ] as const
                  ).map(([Icon, title, left, right]) => (
                    <button
                      key={title}
                      title={title}
                      disabled={disabled}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => wrap(left, right)}
                    >
                      <Icon />
                    </button>
                  ))}
                </div>
              )}

              <label>
                字号{' '}
                <input
                  type="range"
                  aria-label="正文字号"
                  min="14"
                  max="24"
                  value={size}
                  onChange={(e) => update({ size: +e.target.value })}
                />
                {size}
              </label>
              <label>
                行距{' '}
                <input
                  type="range"
                  aria-label="正文行距"
                  min="1.4"
                  max="2.6"
                  step=".05"
                  value={height}
                  onChange={(e) => update({ height: +e.target.value })}
                />
                {height}
              </label>
              <div className="ns-line">
                {[false, true].map((x) => (
                  <button key={String(x)} aria-pressed={serif === x} onClick={() => update({ serif: x })}>
                    {x ? '宋体' : '黑体'}
                  </button>
                ))}
              </div>
              <div className="ns-line">
                {(['auto', 'warm', 'night'] as const).map((p, i) => (
                  <button key={p} aria-pressed={paper === p} onClick={() => setPaper(p)}>
                    {t(['随主题', '暖纸', '夜读'][i])}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        {back && (
          <button className="ns-jump-back" title="返回原处 Esc" onClick={back}>
            <Undo2 />
            <span>返回原处</span>
          </button>
        )}
        <span className="ns-spacer" />
        <button
          title="章内查找 Ctrl+F"
          aria-pressed={find}
          onClick={() => (find ? search(false) : startFind())}
        >
          <Search />
        </button>
        <button aria-label="查资料" title="快速查找 Ctrl+K" onClick={() => lookup('')}>
          <BookOpen />
          <span>查资料</span>
        </button>
        <button title="复制正文" onClick={copy}>
          <Copy />
        </button>
        <button title={t('历史')} onClick={history}>
          <History />
        </button>
        <button
          aria-label={t(preview ? '编辑' : '预览')}
          title={t(preview ? '编辑' : '预览')}
          aria-pressed={preview}
          onClick={() => {
            search(false)
            togglePreview()
          }}
        >
          {preview ? <PenLine /> : <Eye />}
          <span>{t(preview ? '编辑' : '预览')}</span>
        </button>
        <i />
        <button title={t(focus ? '退出专注' : '专注')} onClick={toggleFocus}>
          {focus ? <Minimize2 /> : <Maximize2 />}
        </button>
        {!focus && (
          <button title="切换本章助手" onClick={toggleAssistant}>
            <PanelRight />
          </button>
        )}
      </div>
      {find && (
        <div className="ns-find ns-line">
          <Search />
          <input
            aria-label="章内查找"
            ref={input}
            value={query}
            placeholder="查找本章文字，回车定位"
            onChange={(e) => {
              type(e.target.value)
              move(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault()
                locate(e.shiftKey ? matches.length - 1 : 0)
              }
            }}
          />
          <span>
            {matches.length ? index + 1 : 0} / {matches.length}
          </span>
          <button
            className="ns-icon"
            title="上一处"
            disabled={!matches.length}
            onClick={() => locate(index - 1)}
          >
            <ChevronUp />
          </button>
          <button
            className="ns-icon"
            title="下一处"
            disabled={!matches.length}
            onClick={() => locate(index + 1)}
          >
            <ChevronDown />
          </button>
          <button className="ns-icon" title="关闭查找" onClick={() => search(false)}>
            <X />
          </button>
        </div>
      )}
      <div className="dnp-paper-bg ns-paper">
        <div className="ns-page">
          <div className="ns-line ns-crumb">
            <span className="ns-truncate">{volume}</span>
            <div className={'ns-status ' + meta.status}>
              <Picker
                name="章节状态"
                value={meta.status}
                onPick={(v) => change({ ...meta, status: v as Meta['status'] })}
                options={Object.entries(CHAPTER_STATUS_LABELS).map(([value, v]) => ({
                  value,
                  label: t(v.label),
                }))}
                disabled={disabled}
              />
            </div>
          </div>
          <input
            className="ns-title"
            aria-label="章节标题"
            disabled={disabled}
            value={meta.title}
            onChange={(e) => change({ ...meta, title: e.target.value })}
            placeholder={t('输入章节标题…')}
          />
          {!preview && !focus && previous && tail.length > 0 && (
            <section className="ns-previous">
              <button
                className="ns-line"
                aria-expanded={expanded}
                title={previous.title}
                onClick={() => expand(!expanded)}
              >
                <History size={15} />
                上章末尾<span className="ns-truncate">{expanded ? previous.title : tail.at(-1)}</span>
                {expanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>
              {expanded && <div className="dnp-scroll">{tail.join('\n')}</div>}
            </section>
          )}
          <div className={'ns-text ' + (serif ? 'serif' : '')} style={{ fontSize: size, lineHeight: height }}>
            {preview ? (
              <div className="ns-preview dnp-scroll">
                <Preview text={body || '本章暂无正文'} />
              </div>
            ) : (
              <textarea
                key={chapter}
                data-typewriter={typewriter}
                className="dnp-prose-textarea"
                aria-label="章节正文"
                placeholder="从这里写下第一行…"
                ref={refText}
                value={body}
                onChange={(e) => {
                  select(undefined)
                  if (!composing.current) expand(false)
                  setBody(e.target.value)
                  centerCaret()
                }}
                onCompositionStart={() => {
                  composing.current = true
                  select(undefined)
                }}
                onCompositionEnd={() => {
                  composing.current = false
                  expand(false)
                  centerCaret()
                }}
                onPointerUp={selection}
                onKeyUp={(e) => {
                  if (e.key !== 'Escape' && !e.nativeEvent.isComposing) selection()
                }}
                readOnly={disabled}
                onSelect={(e) => {
                  remember()
                  if (e.currentTarget.selectionStart === e.currentTarget.selectionEnd) select(undefined)
                }}
                onScroll={() => {
                  remember()
                  select(undefined)
                }}
                onBlur={(e) => {
                  remember()
                  if (!e.relatedTarget?.closest('.ns-selection')) select(undefined)
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return
                  if (
                    e.key === 'Enter' &&
                    find &&
                    matches.length &&
                    e.currentTarget.selectionStart === matches[index] &&
                    e.currentTarget.selectionEnd === matches[index] + query.length
                  ) {
                    e.preventDefault()
                    locate(index + (e.shiftKey ? -1 : 1))
                  }
                  if ((e.ctrlKey || e.metaKey) && ['b', 'i'].includes(e.key.toLowerCase())) {
                    e.preventDefault()
                    const mark = e.key.toLowerCase() === 'b' ? '**' : '*'
                    wrap(mark, mark)
                  }
                }}
              />
            )}
          </div>
        </div>
      </div>
      {passage && !disabled && !preview && (
        <div
          ref={toolbar}
          className="ns-selection ns-line"
          role="group"
          aria-label="选段工具"
          onMouseDown={(e) => e.preventDefault()}
        >
          {(
            [
              ['polish', '润色'],
              ['expand', '扩写'],
              ['condense', '精简'],
              ['rewrite', '改写'],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              onClick={() => {
                if (passage.text.length > excerptLimit)
                  return toast('一次最多改写 ' + excerptLimit + ' 个字符，请缩短选段')
                rewrite({ ...passage, mode })
              }}
            >
              {mode === 'polish' && <Sparkles size={15} />}
              {label}
            </button>
          ))}
          <button
            onClick={() => {
              lookup(passage.text.slice(0, 100))
              select(undefined)
            }}
          >
            <BookOpen size={15} />
            查资料
          </button>
          <button title="收起选段工具" onClick={() => select(undefined)}>
            <X size={14} />
          </button>
        </div>
      )}
      <footer className="ns-line">
        <TextCursorInput />
        {words.toLocaleString()} 字 <AlignLeft />
        {paragraphs} 段 <Clock3 />约 {minutes} 分钟
        <span className="ns-spacer" />
        {undo ? (
          <button className="ns-link" onClick={undo}>
            <Undo2 />
            撤销改稿
          </button>
        ) : (
          <span className="ns-hint">选中文字可改稿或查资料</span>
        )}
      </footer>
    </main>
  )
}
