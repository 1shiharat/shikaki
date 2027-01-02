import { readColor, typedColor, writeColor } from '../looks/color'
import { finest, typedNumber } from '../looks/number'
import { amount, round, unitOf } from '../looks/values'
import { most, type Change, type StyleName, type Styles } from './shape'

export const numbers = [
  'font-size',
  'font-weight',
  'line-height',
  'opacity',
  'border-radius',
  'border-width',
  'gap'
] as const satisfies StyleName[]
export const colors = ['color', 'background-color', 'border-color'] as const satisfies StyleName[]
export const rooms = ['margin', 'padding'] as const
export const sides = ['top', 'right', 'bottom', 'left'] as const
const isColor = (name: StyleName) => (colors as readonly string[]).includes(name)
const bare = (name: StyleName) => ['font-weight', 'line-height', 'opacity'].includes(name)

const units = ['px', '%', 'em', 'rem', 'vw', 'vh', 'ch']
const words = /^(?:auto|normal|none|fit-content|max-content|min-content|inherit|initial|unset)$/i
/** The six digits the picker of the system understands. */
export const solid = (value: string) => {
  const color = readColor(value)
  return color ? writeColor({ ...color, a: 1 }) : '#000000'
}
/** What was typed into a field, the way a style sheet understands it. Nothing when it means nothing. */
export function typedStyle(name: StyleName, text: string, now = '') {
  const value = text.trim().slice(0, most.styleValue)
  if (!value) return
  if (isColor(name)) return typedColor(value)
  if (words.test(value)) return value.toLowerCase()
  const plain = bare(name) ? '' : 'px'
  const n = amount(now)
  const typed = typedNumber(value, {
    now: n === undefined ? undefined : { n, unit: unitOf(now) ?? '' },
    units,
    plain
  })
  if (typed) return round(typed.n, finest(typed.unit)) + typed.unit
  // Several values, or something only the style sheet can work out.
  return /\s|\(/.test(value) ? value : undefined
}
/** The step of the arrow keys, which is a larger one with Shift. */
export function stepped(name: StyleName, now: string, by: number, large = false) {
  const found = /^(-?[\d.]+)([a-z%]*)$/.exec(now.trim())
  // `normal` has no number to go on from, but it stands for about this much.
  const [, amount, unit] = found ?? ['', name === 'line-height' ? '1.5' : '0', bare(name) ? '' : 'px']
  const small = name === 'opacity' || (name === 'line-height' && !unit)
  const step = name === 'font-weight' ? 100 : small ? (large ? 0.1 : 0.01) : large ? 10 : 1
  let next = Math.round((Number(amount) + by * step) * 100) / 100
  if (name === 'opacity') next = Math.min(1, next)
  if (name === 'font-weight') next = Math.max(100, Math.min(900, next))
  if (!name.startsWith('margin')) next = Math.max(0, next)
  return next + unit
}
/** What was changed, with four equal sides as one. */
export function changesOf(before: Styles, now: Styles): Change[] {
  const list = (Object.entries(now) as [StyleName, string][])
    .map(([name, to]): Change => ({ name, from: (before[name] ?? '').slice(0, most.styleValue), to }))
    .filter(({ from, to }) => from !== to)
  return rooms.reduce((left, room) => {
    const own = left.filter((x) => x.name.startsWith(room + '-'))
    const [first] = own
    if (own.length < 4 || own.some((x) => x.from !== first.from || x.to !== first.to)) return left
    return left.flatMap((x) => (x === first ? { ...first, name: room } : own.includes(x) ? [] : x))
  }, list)
}
