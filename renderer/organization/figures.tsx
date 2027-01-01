import { useState, type ReactNode } from 'react'
import { ArrowDownRight, ArrowUpRight } from 'lucide-react'
import { tr } from '../i18n'
import { money, percent, shortDay } from './data'

/** A colour that stays with a name wherever it appears. */
export const tint = (name: string) => {
  let hue = 0
  for (const letter of name) hue = (hue * 31 + letter.codePointAt(0)!) % 360
  return `oklch(0.56 0.1 ${hue})`
}
export function Face({ name }: { name: string }) {
  return (
    <span
      className="tintAvatar"
      aria-hidden="true"
      style={{ '--tint': tint(name) } as React.CSSProperties & Record<'--tint', string>}
    >
      {[...name.trim()][0]?.toUpperCase()}
    </span>
  )
}
export function Figure({
  label,
  value,
  note,
  children
}: {
  label: string
  /** Missing while it is still being read. A zero or a dash would look like an answer. */
  value: ReactNode
  note?: ReactNode
  children?: ReactNode
}) {
  return (
    <div className="figure">
      <small>{label}</small>
      <b>
        {value ?? (
          <i className="figureWait">
            <span className="sr">{tr('loading')}</span>
          </i>
        )}
      </b>
      {note && <span className="figureNote">{note}</span>}
      {children}
    </div>
  )
}
/** More or less than the period before. Neither is good or bad by itself, so it has no colour. */
export function Change({ now, prior }: { now: number; prior: number | null }) {
  if (prior === null) return null
  if (!prior) return <>{tr('noPrior')}</>
  const rate = (now - prior) / prior
  const Icon = rate < 0 ? ArrowDownRight : ArrowUpRight
  return (
    <>
      {rate !== 0 && <Icon />}
      {percent(Math.abs(rate))} · {tr('prior')}
    </>
  )
}
/** Spending against its limit, with the point where the warning starts. */
export function Limit({
  spent,
  budget,
  warning,
  label
}: {
  spent: number
  budget: number
  warning: number
  label: string
}) {
  const state = spent >= budget ? 'over' : warning > 0 && spent >= warning ? 'near' : 'fine'
  return (
    <div
      className="limitBar"
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={budget}
      aria-valuenow={Math.min(spent, budget)}
      aria-valuetext={money(spent) + ' / ' + money(budget)}
      data-state={state}
    >
      <i style={{ width: Math.min(100, (spent / budget) * 100) + '%' }} />
      {warning > 0 && warning < budget && (
        <span title={tr('warning') + ' ' + money(warning)} style={{ left: (warning / budget) * 100 + '%' }} />
      )}
    </div>
  )
}
/** Round numbers for the scale: 1, 2 or 5 times a power of ten. */
function scale(peak: number) {
  const power = 10 ** Math.floor(Math.log10(peak / 2 || 1))
  const step = [1, 2, 5, 10].map((x) => x * power).find((x) => x * 2 >= peak) ?? peak
  return step * 2
}
export type Day = { day: string; value: number | null }
/** One bar a day. The value of the day under the pointer or the focus is written above the bars. */
export function DayBars({
  days,
  format,
  label,
  state,
  open
}: {
  days: Day[]
  format: (value: number | null) => string
  label: string
  state: 'loading' | 'ready' | 'failed'
  open?: (day: string) => void
}) {
  const [at, point] = useState<number>()
  if (!days.some((x) => x.value))
    return (
      <p className="noBars">{state !== 'loading' && tr(state === 'failed' ? 'readFailed' : 'noUsage')}</p>
    )
  const peak = scale(Math.max(1e-6, ...days.map((x) => x.value ?? 0)))
  const lines = [peak, peak / 2].map((x) => ({ x, text: format(x) }))
  // The scale has its own margin. Over the plot, the newest bar would cover it.
  const margin = `calc(${Math.max(...lines.map((l) => l.text.length))} * 0.5rem + 10px)`
  const every = Math.max(1, Math.ceil(days.length / 6))
  const shown = at === undefined ? undefined : days[at]
  const move = (by: number) => point(Math.max(0, Math.min(days.length - 1, (at ?? days.length) + by)))
  return (
    <div
      className="dayBars"
      style={{ paddingRight: margin }}
      role="img"
      tabIndex={0}
      aria-label={label + (shown ? ` · ${shown.day} · ${format(shown.value)}` : '')}
      onPointerLeave={() => point(undefined)}
      onBlur={() => point(undefined)}
      onKeyDown={(e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
        e.preventDefault()
        move(e.key === 'ArrowLeft' ? -1 : 1)
      }}
    >
      <div className="plot">
        {lines.map(({ x, text }) => (
          <span
            key={x}
            className="gridline"
            style={{ bottom: (x / peak) * 100 + '%', right: `calc(-1 * ${margin})` }}
          >
            <small>{text}</small>
          </span>
        ))}
        {days.map(({ day, value }, i) => (
          <span
            key={day}
            className="slot"
            data-on={at === i}
            onPointerEnter={() => point(i)}
            onClick={open && (() => open(day))}
          >
            <i
              data-unknown={value === null}
              style={{ height: value === null ? '100%' : value ? `max(2px, ${(value / peak) * 100}%)` : 0 }}
            />
          </span>
        ))}
        {shown && (
          <span
            className="barTip"
            style={{ left: `clamp(56px, ${((at! + 0.5) / days.length) * 100}%, calc(100% - 56px))` }}
          >
            <b>{format(shown.value)}</b>
            <small>{shortDay(shown.day)}</small>
          </span>
        )}
      </div>
      <div className="ticks" aria-hidden="true">
        {days.map(({ day }, i) => (
          <small key={day}>{(days.length - 1 - i) % every === 0 ? shortDay(day) : ''}</small>
        ))}
      </div>
    </div>
  )
}
