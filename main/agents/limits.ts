import type { Limit } from '../../shared/aiAccounts'
import { apis } from '../../shared/apis'
import { list, record, text } from './claude'

/** What a program tells about the plan of an account. Without any part, the login has no plan. */
export type Allowance = { plan?: string; limits: Limit[] }
/** What nobody can read is no answer. That there is no plan has to be said. */
const readable = (limits: Limit[]) =>
  limits.some((x) => x.remaining !== undefined || x.blocked) ? limits : undefined
const day = 1440
/** How long a part of a plan lasts, from the many ways programs write it. */
const windows: [RegExp, number][] = [
  [/^(?:session|five_hour|5h)$/, 300],
  [/^(?:weekly|seven_day|7d)(?:_|$)/, 7 * day],
  [/^(?:monthly|30d)(?:_|$)/, 30 * day],
  [/^(?:daily|24h|1d)(?:_|$)/, day]
]
const lasts = (kind: string) => windows.find(([x]) => x.test(kind))?.[1]
/** A word of a program the way people write it. */
const spoken = (word: string) => {
  const plain = word.replace(/[_-]+/g, ' ').trim()
  return plain.charAt(0).toUpperCase() + plain.slice(1)
}
const planName = (value: unknown) => spoken(text(value).slice(0, 40)) || undefined
const finite = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)
/** A moment in seconds or as a date. What lies at the beginning of time was never set. */
function moment(value: unknown) {
  const at = typeof value === 'number' ? value * 1000 : Date.parse(text(value))
  return Number.isFinite(at) && at > 86400000 && at < 1e14 ? at : undefined
}
/** One part of a plan. What is not known stays unknown instead of looking full or empty. */
function part(
  id: string,
  used: number | undefined,
  reset: unknown,
  about: Pick<Limit, 'name' | 'group' | 'minutes'>,
  state: Partial<Pick<Limit, 'low' | 'blocked' | 'refused'>> = {}
): Limit {
  const remaining =
    used === undefined ? undefined : Math.round(Math.min(100, Math.max(0, 100 - used)) * 100) / 100
  return {
    unit: 'plan',
    id: id.slice(0, 200),
    ...Object.fromEntries(
      Object.entries(about).map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, 200) || undefined : v])
    ),
    remaining,
    reset: moment(reset),
    low: !!state.low || (remaining !== undefined && remaining <= 10),
    blocked: !!state.blocked || remaining === 0,
    ...(state.refused && { refused: true })
  }
}
/** Claude Code names the same part differently in its two reports. */
function claudePart(kind: string, model: string) {
  const scoped = /^seven_day_(.+)$/.exec(kind)?.[1]
  const name = model || (scoped && spoken(scoped)) || (/_scoped$/.test(kind) ? spoken(kind) : undefined)
  const minutes = lasts(kind)
  const id = minutes === 300 ? 'session' : name && minutes ? 'weekly_scoped:' + name.toLowerCase() : kind
  return {
    id: id === 'seven_day' ? 'weekly_all' : id,
    about: { minutes, name: name || (minutes ? undefined : spoken(kind)) }
  }
}
/** The event that comes with an answer. It counts shares from 0 to 1. */
export function claudeLimit(raw: unknown): Limit[] {
  const info = record(raw)
  const status = text(info.status)
  if (!['allowed', 'allowed_warning', 'rejected'].includes(status)) return []
  const claimed = text(info.rateLimitType)
  const share = (value: unknown) => {
    const n = finite(value)
    return n === undefined || n < 0 ? undefined : n * 100
  }
  const many = Array.isArray(info.unifiedWindows)
    ? list(info.unifiedWindows).map((x) => [text(x.type) || text(x.kind) || text(x.name), x] as const)
    : Object.entries(record(info.unifiedWindows)).map(([kind, x]) => [kind, record(x)] as const)
  const found = many.flatMap(([kind, x]) => {
    const used = share(x.utilization)
    if (!kind || used === undefined) return []
    const { id, about } = claudePart(kind, '')
    return [part(id, used, x.resetsAt ?? x.resets_at, about)]
  })
  const own = claimed ? claudePart(claimed, '') : undefined
  const known = own && found.find((x) => x.id === own.id)
  const refused = status === 'rejected'
  const state = { low: status === 'allowed_warning', blocked: refused, refused }
  if (known) {
    known.low ||= state.low
    known.blocked ||= refused
    if (refused) known.refused = true
  } else if (share(info.utilization) !== undefined || refused)
    found.push(
      own
        ? part(own.id, share(info.utilization), info.resetsAt, own.about, state)
        : { ...part('claude', share(info.utilization), info.resetsAt, {}, state), unit: 'claude' }
    )
  return found
}
/** The whole answer to the question for the usage. It counts percent. */
export function claudeUsage(raw: unknown): Allowance | undefined {
  const o = record(raw)
  const plan = planName(o.subscription_type)
  if (o.rate_limits_available === false) return { plan, limits: [] }
  const rates = record(o.rate_limits)
  const many = list(rates.limits).flatMap((x) => {
    const kind = text(x.kind)
    if (!kind) return []
    const scope = record(x.scope)
    const model = text(record(scope.model).display_name) || text(x.scope_key)
    const { id, about } = claudePart(kind, model)
    return [
      part(id, finite(x.percent), x.resets_at, { ...about, minutes: about.minutes ?? lasts(text(x.group)) })
    ]
  })
  const limits =
    readable(many) ??
    readable([
      ...Object.entries(rates).flatMap(([kind, value]) => {
        const x = record(value)
        if (finite(x.utilization) === undefined || 'is_enabled' in x) return []
        const { id, about } = claudePart(kind, '')
        return [part(id, finite(x.utilization), x.resets_at, about)]
      }),
      ...list(rates.model_scoped).flatMap((x) => {
        const model = text(x.display_name)
        if (!model) return []
        const { id, about } = claudePart('weekly_scoped', model)
        return [part(id, finite(x.utilization), x.resets_at, about)]
      })
    ])
  return limits && { plan, limits }
}
/** What Codex answers, and the shorter form in which it tells of a change. */
export function codexUsage(raw: unknown): Allowance | undefined {
  const o = record(raw)
  const single = record(o.rateLimits)
  const many = Object.values(record(o.rateLimitsByLimitId)).map(record)
  const all = many.length ? many : [single]
  if (!many.length && !Object.keys(single).length) return
  const limits = readable(
    all.flatMap((x) => {
      const key = text(x.limitId) || 'codex'
      const name = text(x.limitName) || (key === 'codex' ? undefined : spoken(key))
      return (['primary', 'secondary'] as const).flatMap((unit) => {
        const info = record(x[unit])
        const used = finite(info.usedPercent)
        if (used === undefined) return []
        const minutes = finite(info.windowDurationMins) || undefined
        const found = part(key + ':' + unit, used, info.resetsAt, { name, minutes })
        return [minutes ? found : { ...found, unit }]
      })
    })
  )
  return limits && { plan: planName(single.planType ?? all[0].planType), limits }
}
/** What agy prints for its usage. */
export function antigravityUsage(raw: unknown): Allowance | undefined {
  const o = record(raw)
  const groups = record(record(o.command).data).groups
  if (o.status !== 'SUCCESS' || !Array.isArray(groups)) return
  const limits = readable(
    list(groups).flatMap((x) => {
      const group = text(x.name)
      const spent = list(x.buckets).find(
        (y) => y.remaining_fraction === 0 && lasts(text(y.window)) === 7 * day
      )
      return list(x.buckets).flatMap((y) => {
        const minutes = lasts(text(y.window))
        const name = minutes ? undefined : text(y.name).replace(/ Remaining$/, '') || spoken(text(y.window))
        const id = text(y.id) || group + ':' + text(y.window)
        // The short part is switched off while the week is spent, and only comes back together with it.
        if (y.disabled === true)
          return spent
            ? [part(id, undefined, spent.reset_time, { name, group, minutes }, { blocked: true })]
            : []
        const left = finite(y.remaining_fraction)
        return [
          part(id, left === undefined ? undefined : 100 - left * 100, y.reset_time, { name, group, minutes })
        ]
      })
    })
  )
  return limits && { limits }
}
export function hermesUsage(raw: unknown): Allowance | undefined {
  const o = record(raw)
  if (!Array.isArray(o.windows)) return
  const limits = readable(
    list(o.windows).flatMap((x) => {
      const name = text(x.label)
      return name ? [part(name.toLowerCase(), finite(x.used_percent), x.resets_at, { name })] : []
    })
  )
  return limits && { plan: planName(o.plan), limits }
}
const money = (id: string, name: string | undefined, remaining: number): Limit => ({
  unit: 'money',
  id,
  name,
  remaining,
  low: remaining < 1,
  blocked: false
})
/** Kilo prints 0 when it could not read the balance as well, so that says nothing. */
export function kiloUsage(raw: unknown): Allowance | undefined {
  const balance = finite(record(raw).balance)
  return balance ? { limits: [money('balance', undefined, Math.max(0, balance))] } : undefined
}
/** Amp only prints lines for people. The one with the name of the person is never kept. */
export function ampUsage(printed: string): Allowance | undefined {
  const limits = printed.split('\n').flatMap((line) => {
    const [, name, dollars, share] =
      /^\s*([^:@]{1,60}):\s+(?:\$(\d+(?:\.\d+)?)|(\d+(?:\.\d+)?)%)(?:\s*\/\s*\$[\d.]+)?\s+remaining\b/.exec(
        line
      ) ?? []
    if (!name) return []
    const id = name.toLowerCase()
    return [share ? part(id, 100 - Number(share), undefined, { name }) : money(id, name, Number(dollars))]
  })
  return limits.length ? { limits } : undefined
}
function duration(text: string) {
  if (!/^(?:\d+(?:\.\d+)?(?:ms|s|m|h|d))+$/.test(text)) return
  const scale: Record<string, number> = { ms: 1, s: 1000, m: 60000, h: 3600000, d: 86400000 }
  return [...text.matchAll(/(\d+(?:\.\d+)?)(ms|s|m|h|d)/g)].reduce(
    (sum, [, n, u]) => sum + Number(n) * scale[u],
    Date.now()
  )
}
export function apiLimits(provider: string, url: string, res: Response): Limit[] {
  const result: Limit[] = []
  if (url === apis[provider] && ['OpenAI', 'Anthropic'].includes(provider)) {
    const anthropic = provider === 'Anthropic'
    for (const unit of ['requests', 'tokens'] as const) {
      const read = (key: string) =>
        res.headers.get(
          anthropic ? 'anthropic-ratelimit-' + unit + '-' + key : 'x-ratelimit-' + key + '-' + unit
        )
      const value = read('remaining')
      if (!value || !/^\d+$/.test(value)) continue
      const remaining = Number(value),
        total = Number(read('limit')),
        raw = read('reset') || ''
      const reset = anthropic ? Date.parse(raw) : duration(raw)
      result.push({
        unit,
        remaining,
        reset: reset && Number.isFinite(reset) ? reset : undefined,
        low: total > 0 && remaining <= total / 10,
        blocked: remaining === 0
      })
    }
  }
  if (res.status === 429 && !result.some((r) => r.blocked)) {
    const retry = res.headers.get('retry-after') || ''
    const reset = /^\d+$/.test(retry) ? Date.now() + Number(retry) * 1000 : Date.parse(retry)
    result.push({ unit: 'http', low: true, blocked: true, reset: Number.isFinite(reset) ? reset : undefined })
  }
  return result
}
