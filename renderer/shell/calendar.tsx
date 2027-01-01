import { useEffect, useId, useRef, useState } from 'react'
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { locale, tr } from '../i18n'

const key = (day: Date) =>
  [
    day.getFullYear(),
    String(day.getMonth() + 1).padStart(2, '0'),
    String(day.getDate()).padStart(2, '0')
  ].join('-')
const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }

/** A date in the form YYYY-MM-DD, or an empty string. The calendar opens under its button. */
export function DayInput({
  label,
  value,
  change
}: {
  label: string
  value: string
  change: (day: string) => void
}) {
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const byKey = useRef(false)
  const [at, setAt] = useState(() => new Date())
  const year = at.getFullYear()
  const month = at.getMonth()
  const first = /^(zh-CN|es|fr|de)/.test(locale) ? 1 : 0
  const lead = (new Date(year, month, 1).getDay() - first + 7) % 7
  const today = key(new Date())
  useEffect(() => {
    if (byKey.current) box.current?.querySelector<HTMLElement>(`[data-date="${key(at)}"]`)?.focus()
    byKey.current = false
  }, [at])
  function pick(day: string) {
    change(day)
    box.current?.hidePopover()
  }
  return (
    <>
      <button type="button" className="date" popoverTarget={id} aria-label={label} aria-haspopup="dialog">
        <CalendarIcon />
        {value ? new Date(value + 'T12:00').toLocaleDateString(locale) : label}
      </button>
      <div
        ref={box}
        id={id}
        popover="auto"
        role="dialog"
        aria-label={label}
        className="calendar"
        onToggle={(e) => {
          if (e.newState !== 'open') return
          byKey.current = true
          setAt(value ? new Date(value + 'T12:00') : new Date())
        }}
        onKeyDown={(e) => {
          const next = new Date(at)
          if (e.key in moves) next.setDate(next.getDate() + moves[e.key])
          else if (e.key === 'PageUp') next.setMonth(month - 1)
          else if (e.key === 'PageDown') next.setMonth(month + 1)
          else return
          e.preventDefault()
          byKey.current = true
          setAt(next)
        }}
      >
        <header>
          <button
            type="button"
            className="iconButton"
            title={tr('previous')}
            onClick={() => setAt(new Date(year, month - 1, 1))}
          >
            <ChevronLeft />
          </button>
          <b aria-live="polite">{at.toLocaleDateString(locale, { year: 'numeric', month: 'long' })}</b>
          <button
            type="button"
            className="iconButton"
            title={tr('nextHit')}
            onClick={() => setAt(new Date(year, month + 1, 1))}
          >
            <ChevronRight />
          </button>
        </header>
        <div className="calendarDays">
          {Array.from({ length: 7 }, (_, i) => (
            <small key={'w' + i}>
              {new Date(2023, 0, 1 + first + i).toLocaleDateString(locale, { weekday: 'short' })}
            </small>
          ))}
          {Array.from({ length: new Date(year, month + 1, 0).getDate() }, (_, i) => {
            const day = new Date(year, month, i + 1)
            const name = key(day)
            return (
              <button
                key={name}
                type="button"
                data-date={name}
                data-past={name < today}
                aria-current={name === today ? 'date' : undefined}
                aria-pressed={name === value}
                aria-label={day.toLocaleDateString(locale, { dateStyle: 'full' })}
                tabIndex={name === key(at) ? 0 : -1}
                style={i ? undefined : { gridColumnStart: lead + 1 }}
                onClick={() => pick(name)}
              >
                {i + 1}
              </button>
            )
          })}
        </div>
        {value && (
          <button type="button" className="quietButton" data-id="clearDay" onClick={() => pick('')}>
            <X />
            {tr('clearDay')}
          </button>
        )}
      </div>
    </>
  )
}
