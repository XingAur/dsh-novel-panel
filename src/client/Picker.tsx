import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Check, ChevronDown, Search } from 'lucide-react'

type Option = { value: string; label: string; group?: string }
type Props = {
  name: string
  value: string
  onPick: (value: string) => void
  options: Option[]
  disabled?: boolean
  editable?: boolean
  placeholder?: string
}

export function chapterOptions(chapters: { title: string }[]) {
  return [...new Set(chapters.map((c) => c.title))].map((title) => ({ value: title, label: title }))
}

// A manual popover stays inside the themed subtree (including modal dialogs)
// but is painted above the scroll containers in the host and the editor.
export function Picker({ name, value, onPick, options, disabled, editable, placeholder }: Props) {
  const listId = useId()
  const field = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [open, toggle] = useState(false)
  const [query, type] = useState('')
  const [index, point] = useState(-1)
  const [byKeyboard, setByKeyboard] = useState(false)
  const selected = options.find((o) => o.value === value)
  const searchable = !editable && options.length > 7
  const filter = query.trim().toLowerCase()
  const rows = filter
    ? options.filter((o) => (o.label + ' ' + (o.group ?? '')).toLowerCase().includes(filter))
    : options
  const current = index >= rows.length ? -1 : index
  const expanded = open && !disabled
  const title = selected?.label ?? placeholder ?? '请选择'
  function show() {
    type('')
    const at = options.findIndex((o) => o.value === value)
    point(at >= 0 ? at : editable ? -1 : 0)
    toggle(true)
  }
  function close(restore = false) {
    toggle(false)
    if (restore) field.current?.querySelector<HTMLElement>('.ns-trigger')?.focus({ preventScroll: true })
  }
  function choose(option: Option) {
    close(true)
    if (option.value !== value) onPick(option.value)
  }
  useLayoutEffect(() => {
    const anchor = field.current,
      menu = panel.current
    if (!expanded || !anchor || !menu) return
    if (typeof menu.showPopover === 'function') {
      menu.setAttribute('popover', 'manual')
      menu.showPopover()
    }
    function align() {
      if (!anchor || !menu) return
      const rect = anchor.getBoundingClientRect()
      const margin = 10
      const width = Math.min(innerWidth - 2 * margin, Math.max(rect.width, searchable ? 246 : 182))
      const below = innerHeight - rect.bottom - margin - 6
      const above = rect.top - margin - 6
      const up = below < Math.min(menu.scrollHeight + 2, 310) && above > below
      const left = Math.max(margin, Math.min(rect.left, innerWidth - width - margin))
      Object.assign(menu.style, {
        width: width + 'px',
        left: left + 'px',
        top: up ? 'auto' : rect.bottom + 6 + 'px',
        bottom: up ? innerHeight - rect.top + 6 + 'px' : 'auto',
        maxHeight: Math.max(0, Math.min(360, up ? above : below)) + 'px',
      })
    }
    function outside(e: Event) {
      if (!anchor?.contains(e.target as Node)) toggle(false)
    }
    function onScroll(e: Event) {
      if (!menu?.contains(e.target as Node)) toggle(false)
    }
    align()
    search.current?.focus({ preventScroll: true })
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    document.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', align)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      document.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', align)
      if (typeof menu.hidePopover === 'function' && menu.matches(':popover-open')) menu.hidePopover()
    }
  }, [expanded, searchable])
  useLayoutEffect(() => {
    if (!expanded || !panel.current) return
    const list = panel.current.querySelector<HTMLElement>('[role=listbox]')
    const active = panel.current.querySelector<HTMLElement>('[data-active=true]')
    if (!list) return
    if (!active) {
      list.scrollTop = 0
      return
    }
    const a = active.getBoundingClientRect(),
      l = list.getBoundingClientRect()
    if (a.top < l.top) list.scrollTop += a.top - l.top - 6
    if (a.bottom > l.bottom) list.scrollTop += a.bottom - l.bottom + 6
  }, [expanded, current, query])
  function keys(e: KeyboardEvent) {
    if (e.nativeEvent.isComposing || disabled) return
    if (e.key === 'Tab') {
      if (expanded) close(true)
      return
    }
    if (e.key === 'Escape' && expanded) {
      e.preventDefault()
      e.stopPropagation()
      close(true)
      return
    }
    setByKeyboard(true)
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (!expanded) {
        show()
        return
      }
      if (rows.length)
        point(
          current < 0
            ? e.key === 'ArrowDown'
              ? 0
              : rows.length - 1
            : (current + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length,
        )
      return
    }
    if (!expanded) return
    if (e.key === 'Enter' || (e.key === ' ' && !editable && !searchable)) {
      e.preventDefault()
      e.stopPropagation()
      if (rows[current]) choose(rows[current])
      else if (editable) close()
    } else if (!editable && !searchable && (e.key === 'Home' || e.key === 'End')) {
      e.preventDefault()
      point(e.key === 'Home' ? 0 : rows.length - 1)
    }
  }
  const combo = {
    'aria-label': name,
    'aria-expanded': expanded,
    'aria-controls': expanded ? listId : undefined,
    'aria-activedescendant': expanded && rows[current] ? listId + '-' + current : undefined,
    role: 'combobox',
    'aria-haspopup': 'listbox' as const,
  }
  return (
    <div className="ns-picker" ref={field} onKeyDown={keys}>
      {editable ? (
        <div className="ns-editable">
          <input
            {...combo}
            className="dnp-input ns-trigger"
            autoComplete="off"
            aria-autocomplete="list"
            placeholder={placeholder}
            disabled={disabled}
            value={value}
            onClick={() => {
              if (!expanded) show()
            }}
            onChange={(e) => {
              const text = e.target.value
              onPick(text)
              type(text)
              point(-1)
              toggle(true)
            }}
          />
          <button
            type="button"
            tabIndex={-1}
            aria-label={'选择' + name}
            disabled={disabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              field.current?.querySelector('input')?.focus()
              if (expanded) close()
              else show()
            }}
          >
            <ChevronDown size={15} />
          </button>
        </div>
      ) : (
        <button
          type="button"
          value={value}
          {...combo}
          className="dnp-select ns-trigger"
          title={title}
          disabled={disabled}
          onClick={() => (expanded ? close() : show())}
        >
          <span className="ns-truncate">{title}</span>
          <ChevronDown size={15} />
        </button>
      )}
      {expanded && (
        <div ref={panel} className="ns-options">
          {searchable && (
            <label className="ns-option-search">
              <Search size={15} />
              <input
                {...combo}
                ref={search}
                aria-label={'搜索' + name}
                value={query}
                placeholder={'搜索' + name}
                autoComplete="off"
                onChange={(e) => {
                  type(e.target.value)
                  point(0)
                }}
              />
            </label>
          )}
          <div
            className="ns-option-list dnp-scroll"
            data-keyboard={byKeyboard}
            onPointerMove={() => {
              if (byKeyboard) setByKeyboard(false)
            }}
            role="listbox"
            aria-label={name}
            id={listId}
          >
            {rows.map((row, i) => (
              <div key={row.value}>
                {row.group && row.group !== rows[i - 1]?.group && (
                  <div className="ns-group-title">{row.group}</div>
                )}
                <div
                  role="option"
                  id={listId + '-' + i}
                  aria-selected={row.value === value}
                  data-active={i === current}
                  aria-label={row.label}
                  title={row.label}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(row)}
                >
                  <span>{row.label}</span>
                  {row.value === value && <Check size={16} />}
                </div>
              </div>
            ))}
            {!rows.length && (
              <div className="ns-option-empty">
                {editable ? '没有匹配章节，可保留输入的文字' : '没有匹配结果'}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
