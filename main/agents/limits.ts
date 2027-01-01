import { z } from 'zod'
import type { Limit } from '../../shared/aiAccounts'
import { apis } from '../../shared/apis'
const timestamp = z.number().int().positive().max(9999999999).nullish()
const event = z.object({
  status: z.enum(['allowed', 'allowed_warning', 'rejected']),
  resetsAt: timestamp,
  utilization: z.number().min(0).max(1).optional()
})
export function claudeLimit(raw: unknown): Limit[] {
  const info = event.safeParse(raw).data
  if (!info) return []
  return [
    {
      unit: 'claude',
      remaining: info.utilization == null ? undefined : Math.round(10000 * (1 - info.utilization)) / 100,
      reset: info.resetsAt ? info.resetsAt * 1000 : undefined,
      low: info.status === 'allowed_warning',
      blocked: info.status === 'rejected'
    }
  ]
}
const windowSchema = z.object({ usedPercent: z.number().nonnegative(), resetsAt: timestamp }).nullish()
const response = z.object({ rateLimits: z.object({ primary: windowSchema, secondary: windowSchema }) })
export function codexLimits(raw: unknown): Limit[] {
  const data = response.safeParse(raw).data?.rateLimits
  return (['primary', 'secondary'] as const).flatMap((unit) => {
    const info = data?.[unit]
    return info
      ? [
          {
            unit,
            remaining: Math.max(0, 100 - info.usedPercent),
            reset: info.resetsAt ? info.resetsAt * 1000 : undefined,
            low: info.usedPercent >= 90,
            blocked: info.usedPercent >= 100
          }
        ]
      : []
  })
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
