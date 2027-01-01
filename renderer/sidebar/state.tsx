import { CircleAlert, CircleHelp } from 'lucide-react'
import { tr } from '../i18n'
import type { State } from './rows'

/** One glyph per state. The shape differs too, so the meaning never depends on color alone. */
export function StateMark({ state }: { state: State }) {
  return (
    <span className="stateMark" data-state={state} role="img" aria-label={tr(state)}>
      {state === 'waiting' ? <CircleHelp /> : state === 'failed' ? <CircleAlert /> : <i />}
    </span>
  )
}
const units = [
  ['day', 86400000],
  ['hour', 3600000],
  ['minute', 60000]
] as const
/** Short relative time such as "3 min". */
export function ago(time: number, now: number, locale: string) {
  const passed = Math.max(0, now - time)
  if (passed > 6 * 86400000)
    return new Date(time).toLocaleDateString(locale, { month: 'numeric', day: 'numeric' })
  for (const [unit, size] of units)
    if (passed >= size)
      return Intl.NumberFormat(locale, {
        style: 'unit',
        unit,
        unitDisplay: /^(ja|zh|ko)/.test(locale) ? 'short' : 'narrow'
      }).format(Math.floor(passed / size))
  return tr('justNow')
}
/** Running time such as "1:04". */
export function clock(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000))
  const pad = (n: number) => String(n).padStart(2, '0')
  const h = Math.floor(s / 3600)
  return (h ? h + ':' + pad(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ':' + pad(s % 60)
}
