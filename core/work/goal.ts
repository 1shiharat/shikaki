import { z } from 'zod'

/** Something an agent keeps working toward, one round after the other. */
export const goal = z.object({
  text: z.string(),
  /**
   * Blocked means that the agent sees no way on. Limited means that the budget or the allowance is used up.
   * Gone means that the person took it back while the agent was away, which it still has to hear.
   */
  state: z.enum(['active', 'paused', 'blocked', 'limited', 'done', 'gone']),
  rounds: z.number(),
  tokens: z.number().optional(),
  /** The most tokens it may use. */
  budget: z.number().nullish(),
  seconds: z.number().optional(),
  /** What was missing after the latest round. */
  note: z.string().optional()
})
export type Goal = z.infer<typeof goal>

/** A moment at which an agent goes on by itself. */
export const timer = z.object({
  id: z.string(),
  text: z.string(),
  at: z.number(),
  /** Repeats, written as minute, hour, day, month and weekday. */
  cron: z.string().optional(),
  /** Stays when the agent ends. */
  lasting: z.boolean().optional()
})
export type Timer = z.infer<typeof timer>

/** What the person writes about a goal. Anything that is not one of the four words is a goal. */
export function goalOrder(body: string) {
  const found = /^\/goal(?:\s+([\s\S]*))?$/.exec(body.trim())
  if (!found) return
  const text = (found[1] ?? '').trim()
  if (!text) return { act: 'show' as const }
  if (/^(clear|stop|off|reset|none|cancel)$/i.test(text)) return { act: 'clear' as const }
  if (/^pause$/i.test(text)) return { act: 'pause' as const }
  if (/^resume$/i.test(text)) return { act: 'resume' as const }
  return { act: 'set' as const, text }
}

const limits = [
  [0, 59],
  [0, 23],
  [1, 31],
  [1, 12],
  [0, 7]
] as const
function values(field: string, [least, most]: readonly [number, number]) {
  const all = new Set<number>()
  for (const part of field.split(',')) {
    const found = /^(\*|\d+)(?:-(\d+))?(?:\/(\d+))?$/.exec(part)
    if (!found) return
    const from = found[1] === '*' ? least : Number(found[1])
    const to = found[2] ? Number(found[2]) : found[1] === '*' || found[3] ? most : from
    for (let n = from; n <= Math.min(to, most); n += Math.max(1, Number(found[3] ?? 1))) all.add(n)
  }
  return all
}
/** The next moment after another one, on the clock of this computer. */
export function nextTime(cron: string, after: number) {
  const fields = cron.trim().split(/\s+/)
  if (fields.length !== 5) return
  const [minutes, hours, days, months, weekdays] = fields.map((x, i) => values(x, limits[i]))
  if (!minutes || !hours || !days || !months || !weekdays) return
  if (weekdays.has(7)) weekdays.add(0)
  const now = new Date(after)
  now.setSeconds(0, 0)
  now.setMinutes(now.getMinutes() + 1)
  // Both kinds of day count when both are given, as cron has always read them.
  const either = fields[2] !== '*' && fields[4] !== '*'
  const fits = () => {
    const [day, weekday] = [days.has(now.getDate()), weekdays.has(now.getDay())]
    return months.has(now.getMonth() + 1) && (either ? day || weekday : day && weekday)
  }
  for (let i = 0; i < 1500; i++) {
    if (fits()) {
      const date = now.getDate()
      while (now.getDate() === date) {
        if (hours.has(now.getHours()) && minutes.has(now.getMinutes())) return now.getTime()
        now.setMinutes(now.getMinutes() + 1)
      }
      continue
    }
    now.setDate(now.getDate() + 1)
    now.setHours(0, 0, 0, 0)
  }
}
