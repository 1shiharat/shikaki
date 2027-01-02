import { z } from 'zod'

/** The only words that change from one reading to the next. There are no expressions. */
export const slotWords = ['today', 'now', 'last', 'ago'] as const
export const slotForms = ['day', 'iso', 'seconds'] as const
export const slot = z.strictObject({
  $slot: z.enum(slotWords),
  form: z.enum(slotForms).default('iso'),
  days: z.number().int().min(1).max(365).optional()
})
export type Slot = z.output<typeof slot>
export const path = z.array(z.string().min(1).max(200)).max(12)
export type Path = z.output<typeof path>
/** A place in the item of the list, for the tool that is asked about each one. */
const itemPlace = z.strictObject({ $item: path.min(1) })
export type Args = Record<string, unknown>

const record = (value: unknown): value is Args =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
/** Every special place in the arguments, or nothing if one of them is not understood. */
function places(value: unknown, depth = 0): { slots: Slot[]; items: Path[] } | undefined {
  if (depth > 8) return
  if (record(value) && ('$slot' in value || '$item' in value)) {
    const word = slot.safeParse(value)
    if (word.success) return { slots: [word.data], items: [] }
    const item = itemPlace.safeParse(value)
    return item.success ? { slots: [], items: [item.data.$item] } : undefined
  }
  const all = { slots: [] as Slot[], items: [] as Path[] }
  for (const part of Array.isArray(value) ? value : record(value) ? Object.values(value) : []) {
    const inner = places(part, depth + 1)
    if (!inner) return
    all.slots.push(...inner.slots)
    all.items.push(...inner.items)
  }
  return all
}
const named = z
  .record(z.string().max(200), z.json())
  .refine((value) => JSON.stringify(value).length <= 8000, 'Too long')
export const listArgs = named.refine((value) => places(value)?.items.length === 0, 'Unknown word')
export const itemArgs = named.refine(
  (value) => !!places(value)?.items.length,
  'A place in the item is needed'
)

/** Looks up a place. A number picks one of a list. */
export function at(value: unknown, where: Path): unknown {
  let here = value
  for (const key of where) {
    if (typeof here !== 'object' || here === null || !Object.hasOwn(here, key)) return undefined
    here = (here as Record<string, unknown>)[key]
  }
  return here
}
/** What the arguments for one item take from it, which tells it apart from the others. */
export const askedOf = (args: Args, item: unknown) => (places(args)?.items ?? []).map((x) => at(item, x))
const two = (n: number) => String(n).padStart(2, '0')
const day = (d: Date) => d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate())
const midnight = (d: Date, ago = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ago)
/** How far the first reading looks back, and how much later ones overlap. */
const firstDays = 7
const overlap = 300000
export type Clock = { now: number; last?: number }
function word({ $slot, form, days = 1 }: Slot, { now, last }: Clock) {
  const today = new Date(now)
  const moment = {
    now: today,
    today: midnight(today),
    ago: midnight(today, days),
    last: last ? new Date(last - overlap) : midnight(today, firstDays)
  }[$slot]
  if (form === 'day') return day(moment)
  return form === 'iso' ? moment.toISOString() : Math.floor(moment.getTime() / 1000)
}
/** An item lacks what its second tool has to be asked with. */
export class Missing extends Error {}
/** Puts in the words, and gives numbers as text, or text as numbers, where the tool asks for that. */
export function fill(args: Args, clock: Clock, schema: unknown, item?: unknown): Args {
  const put = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(put)
    if (!record(value)) return value
    if ('$slot' in value) return word(slot.parse(value), clock)
    if ('$item' in value) {
      const found = at(item, itemPlace.parse(value).$item)
      if (found === undefined || found === null || found === '') throw new Missing()
      return found
    }
    return Object.fromEntries(Object.entries(value).map(([key, x]) => [key, put(x)]))
  }
  return Object.fromEntries(
    Object.entries(args).map(([key, value]) => {
      const filled = put(value)
      if (!record(value)) return [key, filled]
      const type = [at(schema, ['properties', key, 'type'])].flat()
      if (typeof filled === 'number' && type.includes('string')) return [key, String(filled)]
      if (
        typeof filled === 'string' &&
        !type.includes('string') &&
        /^(integer|number)$/.test(String(type[0]))
      )
        return [key, Number(filled)]
      return [key, filled]
    })
  )
}
