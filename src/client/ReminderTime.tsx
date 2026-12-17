import { useRef, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, Clock3 } from 'lucide-react'
import { StudioDialog } from './StudioDialog.tsx'

const pad = (value: number) => String(value).padStart(2, '0')
const datePart = (date: Date) =>
  date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())

export function localTime(time: number) {
  const d = new Date(time)
  return datePart(d) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes())
}

type Props = { value: string; onPick: (value: string) => void }

export function ReminderTime({ value, onPick }: Props) {
  const [open, toggle] = useState(false)
  return (
    <>
      <button
        className="ns-date-trigger dnp-input"
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="本地提醒时间"
        value={value}
        onClick={() => toggle(true)}
      >
        <CalendarDays size={16} />
        {value ? value.replace('T', ' ') : <span>选择日期与时间</span>}
      </button>
      {open && <Calendar value={value} onPick={onPick} close={() => toggle(false)} />}
    </>
  )
}

function Calendar({ value, onPick, close }: Props & { close: () => void }) {
  const now = new Date()
  const initial = value || localTime(now.getTime() + 30 * 60000)
  const [day, select] = useState(initial.slice(0, 10))
  const [hour, setHour] = useState(initial.slice(11, 13))
  const [minute, setMinute] = useState(initial.slice(14))
  const [month, view] = useState(() => new Date(day.slice(0, 7) + '-01T12:00'))
  const calendar = useRef<HTMLDivElement>(null)
  const yyyy = month.getFullYear(),
    mm = month.getMonth()
  const offset = (month.getDay() + 6) % 7
  const dateValid =
    /^\d{4}-\d\d-\d\d$/.test(day) && day >= '1000-01-01' && datePart(new Date(day + 'T12:00')) === day
  const timeValid = /^\d{1,2}$/.test(hour) && /^\d{1,2}$/.test(minute) && +hour < 24 && +minute < 60
  const formatted = day + 'T' + pad(+hour) + ':' + pad(+minute)
  const timestamp = Date.parse(formatted)
  const valid = dateValid && timeValid && Number.isFinite(timestamp) && localTime(timestamp) === formatted
  const error = !valid ? '请输入有效日期和 24 小时制时间' : timestamp <= Date.now() ? '请选择将来的时间' : ''
  const today = datePart(now)
  const firstEnabled =
    day.startsWith(datePart(month).slice(0, 7)) && dateValid && day >= today
      ? day
      : datePart(month) < today
        ? today
        : datePart(month)
  function pick(date: Date) {
    select(datePart(date))
    view(new Date(date.getFullYear(), date.getMonth(), 1, 12))
  }
  function clock(label: string, text: string, set: (s: string) => void, limit: number) {
    return (
      <input
        inputMode="numeric"
        autoComplete="off"
        aria-label={label}
        maxLength={2}
        value={text}
        onFocus={(e) => e.target.select()}
        onChange={(e) => set(e.target.value.replace(/\D/g, ''))}
        onBlur={() => {
          if (text) set(pad(+text))
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            set(pad((+text + (e.key === 'ArrowUp' ? 1 : -1) + limit) % limit))
          }
        }}
      />
    )
  }
  return (
    <StudioDialog title="选择提醒时间" icon={<CalendarDays size={18} />} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!error) {
            onPick(formatted)
            close()
          }
        }}
      >
        <div className="ns-write-body ns-calendar">
          <div className="ns-month ns-line">
            <button
              type="button"
              className="ns-icon"
              aria-label="上个月"
              disabled={datePart(month).slice(0, 7) <= today.slice(0, 7)}
              onClick={() => view(new Date(yyyy, mm - 1, 1, 12))}
            >
              <ChevronLeft />
            </button>
            <b aria-live="polite">
              {yyyy} 年 {mm + 1} 月
            </b>
            <button
              type="button"
              className="ns-icon"
              aria-label="下个月"
              disabled={yyyy === 9999 && mm === 11}
              onClick={() => view(new Date(yyyy, mm + 1, 1, 12))}
            >
              <ChevronRight />
            </button>
            <span className="ns-spacer" />
            <button type="button" className="ns-link" onClick={() => pick(now)}>
              今天
            </button>
          </div>
          <div className="ns-days" ref={calendar}>
            {Array.from('一二三四五六日').map((d) => (
              <small key={d}>{d}</small>
            ))}
            {Array.from({ length: 42 }, (_, i) => {
              const date = new Date(yyyy, mm, i - offset + 1, 12)
              const key = datePart(date)
              return (
                <button
                  type="button"
                  key={key}
                  aria-label={key}
                  aria-pressed={day === key}
                  disabled={key < today || date.getFullYear() > 9999}
                  tabIndex={key === firstEnabled ? 0 : -1}
                  data-today={key === today}
                  data-other={mm !== date.getMonth()}
                  onClick={() => pick(date)}
                  onKeyDown={(e) => {
                    const step = (
                      { ArrowUp: -7, ArrowDown: 7, ArrowLeft: -1, ArrowRight: 1 } as Record<string, number>
                    )[e.key]
                    if (!step) return
                    e.preventDefault()
                    const next = new Date(yyyy, mm, i - offset + 1 + step, 12)
                    if (datePart(next) < today || next.getFullYear() > 9999) return
                    pick(next)
                    requestAnimationFrame(() =>
                      calendar.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus(),
                    )
                  }}
                >
                  {date.getDate()}
                </button>
              )
            })}
          </div>
          <div className="ns-date-fields">
            <input
              className="dnp-input"
              aria-label="提醒日期"
              placeholder="年-月-日"
              value={day}
              maxLength={10}
              onChange={(e) => {
                const v = e.target.value
                select(v)
                if (/^\d{4}-\d\d-\d\d$/.test(v) && v >= today && datePart(new Date(v + 'T12:00')) === v)
                  view(new Date(v.slice(0, 7) + '-01T12:00'))
              }}
            />
            <div className="ns-clock">
              <Clock3 size={15} />
              {clock('提醒小时', hour, setHour, 24)}
              <span>:</span>
              {clock('提醒分钟', minute, setMinute, 60)}
            </div>
          </div>
          <small className={error ? 'ns-date-invalid' : ''} aria-live="polite">
            {error || '按本机时间提醒。选好时间后，请在发布页保存提醒。'}
          </small>
        </div>
        <footer className="dnp-actions">
          <button type="button" className="dnp-btn" onClick={close}>
            取消
          </button>
          <button type="submit" className="dnp-btn dnp-btn-primary" disabled={!!error}>
            确认时间
          </button>
        </footer>
      </form>
    </StudioDialog>
  )
}
