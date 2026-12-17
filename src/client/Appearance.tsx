import { useEffect, useRef, useState } from 'react'
import { label as t } from './labels.ts'
import { Check, Monitor, Palette } from 'lucide-react'

const themes = [
  ['default', '珊瑚红', '#ff6b6b', '#fff5f5'],
  ['light', '晴空蓝', '#3b82f6', '#f0f9ff'],
  ['dark', '深色', '#10b981', '#1a1a1a'],
  ['oled', 'OLED 真黑', '#22d3ee', '#000000'],
  ['system', '跟随系统', '', ''],
] as const
type Theme = (typeof themes)[number][0]
const storageKey = 'novel:appearance:theme'

export function useTheme() {
  const [theme, set] = useState<Theme>(() => {
    try {
      const id = localStorage.getItem(storageKey)
      return themes.find((item) => item[0] === id)?.[0] ?? 'light'
    } catch {
      return 'light'
    }
  })
  function select(id: Theme) {
    set(id)
    try {
      localStorage.setItem(storageKey, id)
    } catch {}
  }
  return { theme, select }
}

export function Appearance({ theme, select }: ReturnType<typeof useTheme>) {
  const [open, show] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const dismiss = (e: Event) => {
      if (!wrap.current?.contains(e.target as Node)) show(false)
    }
    window.addEventListener('pointerdown', dismiss)
    window.addEventListener('focusin', dismiss)
    return () => {
      window.removeEventListener('pointerdown', dismiss)
      window.removeEventListener('focusin', dismiss)
    }
  }, [open])
  function close() {
    show(false)
    trigger.current?.focus()
  }
  return (
    <div
      className="ns-appearance"
      ref={wrap}
      onKeyDown={(e) => {
        if (open && e.key === 'Escape') {
          e.stopPropagation()
          close()
        }
      }}
    >
      <button
        ref={trigger}
        title={t('外观主题')}
        aria-label={t('外观主题')}
        className="ns-icon"
        aria-expanded={open}
        onClick={() => show(!open)}
      >
        <Palette />
      </button>
      {open && (
        <section className="ns-theme-list" aria-label={t('主题选择')}>
          <b>{t('外观主题')}</b>
          {themes.map(([id, label, color, surface]) => (
            <button
              key={id}
              aria-pressed={theme === id}
              onClick={() => {
                select(id)
                close()
              }}
            >
              {id === 'system' ? (
                <Monitor size={22} />
              ) : (
                <span aria-hidden style={{ backgroundColor: surface }}>
                  <i style={{ backgroundColor: color }} />
                </span>
              )}
              {t(label)}
              {theme === id && <Check size={16} />}
            </button>
          ))}
        </section>
      )}
    </div>
  )
}

const typeKey = 'novel:appearance:typography'
const defaults = { size: 18, height: 1.95, serif: false, typewriter: false }

function loadTypography() {
  try {
    const value = JSON.parse(localStorage.getItem(typeKey) ?? 'null')
    return {
      size:
        Number.isInteger(value?.size) && value.size >= 14 && value.size <= 24
          ? (value.size as number)
          : defaults.size,
      height:
        Number.isFinite(value?.height) && value.height >= 1.4 && value.height <= 2.6
          ? (value.height as number)
          : defaults.height,
      serif: value?.serif === true,
      typewriter: value?.typewriter === true,
    }
  } catch {
    return defaults
  }
}

export function useTypography() {
  const [settings, set] = useState(loadTypography)
  function update(change: Partial<typeof defaults>) {
    const next = { ...settings, ...change }
    set(next)
    try {
      localStorage.setItem(typeKey, JSON.stringify(next))
    } catch {}
  }
  return { ...settings, update }
}
