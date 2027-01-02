import { useEffect } from 'react'
import { RefreshCw } from 'lucide-react'
import { countsFor, usable, type AccountView, type Limit } from '../../shared/aiAccounts'
import type { Run } from '../../shared/model'
import { fmt, locale, tr } from '../i18n'

const old = { primary: 'limitShort', secondary: 'limitLong', claude: 'limitPlan' } as const
const hour = 60
const day = 24 * hour
function period(minutes: number) {
  if (minutes === 7 * day) return tr('aiWeek')
  if (minutes >= 28 * day && minutes <= 31 * day) return tr('aiMonth')
  const [n, unit] =
    minutes % day === 0
      ? [minutes / day, 'day']
      : minutes % hour === 0
        ? [minutes / hour, 'hour']
        : [minutes, 'minute']
  return new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'long' }).format(n)
}
export const money = (n: number) =>
  n.toLocaleString(locale, { style: 'currency', currency: 'USD', maximumFractionDigits: 2 })
function nameOf(v: Limit) {
  if (v.unit === 'http') return 'HTTP 429'
  if (v.unit === 'requests') return tr('callCount')
  if (v.unit === 'tokens') return tr('tokens')
  if (v.unit === 'money') return v.name ?? tr('limitBalance')
  if (v.unit !== 'plan') return tr(old[v.unit])
  return [v.minutes && period(v.minutes), v.name].filter(Boolean).join(' · ') || tr('limitPlan')
}
/** Today only needs the time. */
function moment(at: number) {
  const date = new Date(at)
  const today = date.toDateString() === new Date().toDateString()
  return date.toLocaleString(locale, {
    ...(!today && { month: 'numeric', day: 'numeric' }),
    hour: 'numeric',
    minute: '2-digit'
  })
}
export const checkedAt = (at: number) => tr('checkedAt').replace('{time}', moment(at))
/** One part of what is left, in the same words wherever it is shown. */
export function limitText(v: Limit) {
  const counted = ['requests', 'tokens', 'money', 'http'].includes(v.unit)
  const past = !!v.reset && v.reset <= Date.now()
  const rest = v.blocked && !counted ? 0 : v.remaining
  const share = counted || rest === undefined ? undefined : Math.min(100, rest)
  // Almost nothing is not nothing, and almost everything is not everything.
  const whole = share && share < 100 ? Math.min(99, Math.max(1, Math.round(share))) : share
  const amount =
    rest === undefined
      ? v.unit === 'http'
        ? ''
        : tr('unknown')
      : whole !== undefined
        ? whole + '%'
        : v.unit === 'money'
          ? money(rest)
          : rest.toLocaleString(locale, { notation: 'compact', maximumFractionDigits: rest < 1000 ? 0 : 1 })
  // Where there is a share, it alone says how little that is.
  const few = share === undefined ? v.low : share <= 10
  const level = past
    ? undefined
    : v.blocked || share === 0
      ? 'none'
      : few
        ? 'few'
        : share !== undefined && share <= 25
          ? 'less'
          : undefined
  return {
    name: nameOf(v),
    left: amount && tr('aiLeft') + ' ' + amount,
    share,
    past,
    level,
    note: level === 'none' ? tr('aiBlocked') : level === 'few' ? tr('limitFew') : undefined,
    reset: past
      ? tr('limitPast')
      : v.reset
        ? tr('aiResetAt').replace('{time}', () => moment(v.reset!))
        : v.unit === 'plan'
          ? tr('limitNoReset')
          : ''
  }
}
export const limitLine = (v: Limit) => {
  const { name, left, reset } = limitText(v)
  return [v.group, name, left, reset].filter(Boolean).join(' · ')
}
/** What stands in the way of this model first. Nothing if it is not known what counts for it. */
export const tightest = (limits: Limit[], model = '') =>
  limits
    .filter((v) => limitText(v).share !== undefined && !limitText(v).past && countsFor(v, model))
    .sort((a, b) => limitText(a).share! - limitText(b).share!)[0]
export const warnings = (limits: Limit[], model: string, early: boolean) =>
  limits.filter((v) => !limitText(v).past && countsFor(v, model) && (v.blocked || (early && v.low)))

function LimitRow({ value }: { value: Limit }) {
  const { name, left, share, past, level, note, reset } = limitText(value)
  return (
    <div className="limit" role="listitem" data-level={level} data-past={past}>
      <span>
        {name}
        {note && <em>{note}</em>}
      </span>
      <i aria-hidden="true">{share !== undefined && !past && <i style={{ width: share + '%' }} />}</i>
      <b className="tabular">{left}</b>
      <small className="tabular" title={value.reset ? fmt(value.reset) : undefined}>
        {reset}
      </small>
    </div>
  )
}
const updates: Record<string, string> = {
  antigravity: 'agy update',
  hermes: 'hermes update',
  kilo: 'kilo upgrade'
}
/** Asks what is left. Without the press of a button, it is only asked now and then. */
export const askLeft = (a: AccountView, run: Run, auto = false) =>
  run('aiAccount', { change: { action: 'quota', provider: a.provider, id: a.id, auto } })
/** Looks once while a screen with these accounts opens. */
export function useLeft(accounts: AccountView[], run: Run, open = true) {
  const wanted = accounts.filter((a) => a.tells === 'ask' && a.allowed && !a.login)
  useEffect(() => {
    if (open) for (const a of wanted) void askLeft(a, run, true)
  }, [open, wanted.map((a) => a.provider + a.id).join()])
}
const silent = { never: 'limitNone', later: 'limitLater', answer: 'limitAfter' } as const
type Fix = { label: string; run: () => unknown }
/** What to say where no row says it, and what to press then. */
function notice(a: AccountView, run: Run, fix?: Fix): { say: string; fix?: Fix } | undefined {
  if (a.asking) return
  if (a.state && !usable(a.state)) return fix || !a.limits.length ? { say: a.state, fix } : undefined
  if (a.tells !== 'ask') return a.limits.length ? undefined : { say: silent[a.tells] }
  const ask = (label: string) => ({ label: tr(label), run: () => askLeft(a, run) })
  if (a.trouble) return { say: a.trouble, fix: ask('tryAgain') }
  if (a.limits.length) return
  return a.whole ? { say: 'limitNoPlan' } : { say: 'limitNotYet', fix: ask('limitAsk') }
}
/** Everything that is left of one account, and why nothing can be said about it. */
export function Limits({
  a,
  run,
  fix
}: {
  a: AccountView
  run: Run
  /** What helps an account that cannot be used, unless that stands beside it already. */
  fix?: Fix
}) {
  const groups = [...new Set(a.limits.map((v) => v.group))]
  const now = notice(a, run, fix)
  return (
    <div className="limits" aria-busy={a.asking}>
      {groups.map((group) => (
        <div role="list" aria-label={group ?? tr('accountLimits')} key={group ?? ''}>
          {group && <h4>{group}</h4>}
          {a.limits
            .filter((v) => v.group === group)
            .map((v, i) => (
              <LimitRow value={v} key={v.id ?? v.unit + i} />
            ))}
        </div>
      ))}
      {!a.limits.length && a.asking && (
        <div className="limitWait" role="status" aria-label={tr('trying')}>
          {[0, 1].map((i) => (
            <div className="limit" key={i}>
              <span />
              <i />
              <b />
              <small />
            </div>
          ))}
        </div>
      )}
      {now && !now.fix && <p>{tr(now.say)}</p>}
      {now?.fix && (
        <div className="limitTrouble" role="status">
          <span>{tr(now.say)}</span>
          {now.say === 'limitOld' && <code>{updates[a.provider]}</code>}
          <button data-id="limitsAgain" onClick={now.fix.run}>
            {now.fix !== fix && <RefreshCw />}
            {now.fix.label}
          </button>
        </div>
      )}
    </div>
  )
}
