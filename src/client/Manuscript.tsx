import { useLayoutEffect, useState, useMemo, useRef, useEffect, type RefObject } from 'react'
import {
  AlignLeft,
  Bold,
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
import { CHAPTER_STATUS_LABELS } from './api.ts'
import { label as t } from './labels.ts'
import type { Meta } from './useDraft.ts'
import { useTypography } from './Appearance.tsx'
import { Preview } from './RevisionTools.tsx'
type Paper = 'auto' | 'warm' | 'night'
interface Props {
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
const memory = new Map<string, { start: number; end: number; scroll: number }>()
export function Manuscript({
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
  const { size, height, serif, update } = useTypography()
  const [find, search] = useState(false)
  const [query, type] = useState('')
  const [index, move] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const matches = useMemo(() => {
    const result: number[] = []
    if (!find || !query) return result
    const s = body.toLowerCase(),
      q = query.toLowerCase()
    for (let i = s.indexOf(q); i !== -1; i = s.indexOf(q, i + q.length)) result.push(i)
    return result
  }, [body, query, find])
  function remember() {
    const el = refText.current
    if (!el) return
    memory.set(chapter, { start: el.selectionStart, end: el.selectionEnd, scroll: el.scrollTop })
    if (memory.size > 100) memory.delete(memory.keys().next().value!)
  }
  useLayoutEffect(() => {
    const el = refText.current
    const last = memory.get(chapter)
    if (el) {
      el.setSelectionRange(last?.start ?? 0, last?.end ?? 0)
      el.scrollTop = last?.scroll ?? 0
    }
    return () => {
      if (el) memory.set(chapter, { start: el.selectionStart, end: el.selectionEnd, scroll: el.scrollTop })
    }
  }, [preview, chapter])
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
  function locate(n: number, select = true) {
    const el = refText.current
    if (!el || !matches.length) return
    const at = (n + matches.length) % matches.length
    const pos = matches[at]
    move(at)
    // Mirror wrapping so jumps also land correctly inside long Chinese paragraphs.
    const mirror = document.createElement('div')
    const css = getComputedStyle(el)
    Object.assign(mirror.style, {
      position: 'fixed',
      left: '-10000px',
      visibility: 'hidden',
      whiteSpace: 'pre-wrap',
      overflowWrap: 'anywhere',
      width: el.clientWidth + 'px',
      font: css.font,
      lineHeight: css.lineHeight,
      letterSpacing: css.letterSpacing,
    })
    mirror.textContent = body.slice(0, pos) + '\u200b'
    document.body.appendChild(mirror)
    el.scrollTop = Math.max(0, mirror.offsetHeight - el.clientHeight / 2)
    mirror.remove()
    if (select) el.focus({ preventScroll: true })
    el.setSelectionRange(pos, pos + query.length)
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
    const inner = body.slice(start, end),
      inserted = left + inner + right
    el.focus()
    if (!document.execCommand('insertText', false, inserted))
      setBody(body.slice(0, start) + inserted + body.slice(end))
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
        {!preview && (
          <>
            <i />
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
          </>
        )}
        <span className="ns-spacer" />
        <button title="章内查找 Ctrl+F" aria-pressed={find} onClick={() => (find ? search(false) : startFind())}>
          <Search />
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
          <button className="ns-icon" title="上一处" disabled={!matches.length} onClick={() => locate(index - 1)}>
            <ChevronUp />
          </button>
          <button className="ns-icon" title="下一处" disabled={!matches.length} onClick={() => locate(index + 1)}>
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
            <label className={'ns-status ' + meta.status}>
              <select
                aria-label="章节状态"
                disabled={disabled}
                value={meta.status}
                onChange={(e) => change({ ...meta, status: e.target.value as Meta['status'] })}
              >
                {Object.entries(CHAPTER_STATUS_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {t(v.label)}
                  </option>
                ))}
              </select>
              <ChevronDown size={12} />
            </label>
          </div>
          <input
            className="ns-title"
            aria-label="章节标题"
            disabled={disabled}
            value={meta.title}
            onChange={(e) => change({ ...meta, title: e.target.value })}
            placeholder={t('输入章节标题…')}
          />
          <div className={'ns-text ' + (serif ? 'serif' : '')} style={{ fontSize: size, lineHeight: height }}>
            {preview ? (
              <div className="ns-preview dnp-scroll">
                <Preview text={body || '本章暂无正文'} />
              </div>
            ) : (
              <textarea
                key={chapter}
                className="dnp-prose-textarea"
                aria-label="章节正文"
                placeholder="从这里写下第一行…"
                ref={refText}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                readOnly={disabled}
                onSelect={remember}
                onScroll={remember}
                onBlur={remember}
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
      <footer className="ns-line">
        <TextCursorInput />
        {words.toLocaleString()} 字 <AlignLeft />
        {paragraphs} 段 <Clock3 />约 {minutes} 分钟
        <span className="ns-spacer" /> Markdown
      </footer>
    </main>
  )
}
