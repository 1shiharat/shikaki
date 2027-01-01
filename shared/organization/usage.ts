import type { Query, Statistics } from './statistics'

/** One counted group of a directly connected database, which has no statistics of its own. */
export type Counted = {
  day: string
  team: string
  person: string
  project: string
  provider: string
  model: string
  outcome: string
  calls: number
  failures: number
  ms: number | null
  cost: number | null
  tokens: number | null
}
/** The groupings a plain usage report can answer. */
export const reportAxes = [
  'org',
  'team',
  'person',
  'project',
  'provider',
  'model',
  'outcome',
  'day'
] as const satisfies readonly Query['axis'][]
type ReportAxis = (typeof reportAxes)[number]
const isReportAxis = (axis: string): axis is ReportAxis => reportAxes.some((x) => x === axis)

const day = 86400000
const stamp = (time: number) => new Date(time).toISOString().slice(0, 10)
/** The period of equal length that ends the day before this one starts. */
export function before({ from, until }: { from: string; until: string }) {
  const length = Date.parse(until) - Date.parse(from) + day
  return { from: stamp(Date.parse(from) - length), until: stamp(Date.parse(from) - day) }
}
/** Every day of the period, so that days without any use keep their place. */
export function daysOf({ from, until }: { from: string; until: string }) {
  const list = []
  for (let time = Date.parse(from); time <= Date.parse(until) && list.length < 367; time += day)
    list.push(stamp(time))
  return list
}
/** An amount somebody could not price or measure makes the whole sum unknown rather than too small. */
export const sum = (values: (number | null)[]) =>
  values.reduce<number | null>((total, x) => (total === null || x === null ? null : total + x), 0)

export function aggregate(rows: Counted[], query: Query, org: { name: string; person: string }): Statistics {
  const past = before(query)
  const { axis } = query
  const groups = new Map<string, { now: Counted[]; earlier: Counted[] }>()
  const key = (row: Counted, field: ReportAxis) => (field === 'org' ? org.name : row[field])
  for (const row of rows) {
    if (!isReportAxis(axis) || row.day < past.from || row.day > query.until) continue
    if (query.mine && row.person !== org.person) continue
    const kept = Object.entries(query.filters).every(
      ([field, value]) => isReportAxis(field) && key(row, field) === value
    )
    if (!kept) continue
    const value = key(row, axis)
    const group = groups.get(value) ?? { now: [], earlier: [] }
    group[row.day < query.from ? 'earlier' : 'now'].push(row)
    groups.set(value, group)
  }
  const people = (list: Counted[]) => new Set(list.map((x) => x.person))
  return {
    rows: [...groups]
      .filter(([, group]) => group.now.length)
      .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
      .map(([value, { now, earlier }]) => {
        const active = people(now),
          known = people(earlier)
        return {
          value,
          name: value,
          active: active.size,
          retained: [...active].filter((x) => known.has(x)).length,
          calls: now.reduce((n, x) => n + x.calls, 0),
          prior: earlier.reduce((n, x) => n + x.calls, 0),
          failures: now.reduce((n, x) => n + x.failures, 0),
          denials: 0,
          cost: sum(now.map((x) => x.cost)),
          tokens: sum(now.map((x) => x.tokens)),
          ms: sum(now.map((x) => x.ms))
        }
      }),
    hidden: false,
    inactive: null
  }
}
/** Spending at the end of the month if the rest of it goes like the days so far. */
export function monthEnd(spent: number, now = new Date()) {
  const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate()
  return (spent * last) / now.getUTCDate()
}
