import { round } from './values'

/** A number and what it counts. */
export type Typed = { n: number; unit: string }
export type Reading = {
  /** What is there now. Without it nothing can go on from it. */
  now?: Typed
  /** What may stand behind a number. */
  units: readonly string[]
  /** What a number without anything behind it counts. */
  plain: string
  /** How much one of a unit is, next to the others. Nothing where that is not known. */
  worth?: (unit: string) => number | undefined
}
/** Something without a unit is a plain number until it is added to a length. */
type Part = { n: number; unit?: string }
const none: Part = { n: NaN }
/**
 * What a person typed next to what it stands for: `24`, `2rem`, `(8 + 2) * 3`. Beginning with a sign it goes on from
 * what is there, and `+10%` is a tenth more of that. What counts in different units is worked out in the unit that
 * is there.
 */
export function typedNumber(text: string, { now, units, plain, worth }: Reading): Typed | undefined {
  let rest = text
    .normalize('NFKC')
    .replace(/[×✕]/g, '*')
    .replace(/÷/g, '/')
    .replace(/[−–ー]/g, '-')
    .trim()
    // A sign at the end stands for how many times.
    .replace(/(\d)\*$/, '$1x')
    .toLowerCase()
    .replace(/(\d),(\d)/g, '$1.$2')
  const eat = (pattern: RegExp) => {
    const found = pattern.exec(rest)
    if (found) rest = rest.slice(found[0].length)
    return found
  }
  const size = ({ n, unit = plain }: Part) => n * (worth?.(unit) ?? NaN)
  function add(a: Part, b: Part, sign = 1): Part {
    const [one, two] = [a.unit ?? plain, b.unit ?? plain]
    if (one === two) return { n: a.n + sign * b.n, unit: a.unit ?? b.unit }
    const into = now?.unit ?? plain
    const n = (size(a) + sign * size(b)) / (worth?.(into) ?? NaN)
    return { n, unit: into }
  }
  /** As a factor, hundredths are only a part of something. */
  const factor = ({ n, unit }: Part) => (unit === '%' ? n / 100 : unit === undefined ? n : NaN)
  function times(a: Part, b: Part): Part {
    const by = factor(b)
    if (!Number.isNaN(by)) return { n: a.n * by, unit: a.unit }
    return a.unit === undefined ? { n: a.n * b.n, unit: b.unit } : none
  }
  function over(a: Part, b: Part): Part {
    const by = factor(b)
    if (!Number.isNaN(by)) return { n: a.n / by, unit: a.unit }
    if (a.unit === undefined) return none
    return { n: a.unit === b.unit ? a.n / b.n : size(a) / size(b) }
  }
  function value(): Part {
    if (eat(/^\s*-/)) {
      const { n, unit } = value()
      return { n: -n, unit }
    }
    if (eat(/^\s*\(/)) {
      const inner = sum(product(value()))
      return eat(/^\s*\)/) ? inner : none
    }
    const found = eat(/^\s*(\d+\.?\d*|\.\d+)\s*(%|[a-z°倍]+)?/)
    if (!found || (found[2] && !units.includes(found[2]))) return none
    return { n: Number(found[1]), unit: found[2] }
  }
  function product(from: Part): Part {
    let all = from
    for (let found; (found = eat(/^\s*([*/])/));) all = (found[1] === '*' ? times : over)(all, value())
    return all
  }
  function sum(from: Part): Part {
    let all = from
    for (let found; (found = eat(/^\s*([+-])/));) all = add(all, product(value()), found[1] === '+' ? 1 : -1)
    return all
  }
  let first: Part
  if (/^[*/]/.test(rest)) first = product(now ?? none)
  else if (eat(/^\+/)) {
    const more = product(value())
    first = !now ? none : more.unit === '%' ? { ...now, n: (now.n * (100 + more.n)) / 100 } : add(now, more)
  } else first = product(value())
  const { n, unit = plain } = sum(first)
  return !rest.trim() && Number.isFinite(n) ? { n, unit } : undefined
}
/** Pixels, degrees and hundredths of something whole are fine enough in hundredths. A letter is many pixels. */
export const finest = (unit: string) => (/^(?:px|°|)$/.test(unit) ? 100 : 10000)
export const within = (n: number, [least, most]: readonly [number, number], by = 100) =>
  Math.max(least, Math.min(most, round(n, by))) || 0
/** Kept in its range, which is counted in what `by` of the unit make up. */
export const held = ({ n, unit }: Typed, [least, most]: readonly [number, number], by = 1): Typed => ({
  n: within(n, [least / by, most / by], finest(unit)),
  unit
})
/** The value all of them share. Nothing where one differs from the others. */
export const shared = <T>(list: T[]) => (list.every((x) => x === list[0]) ? list[0] : undefined)
