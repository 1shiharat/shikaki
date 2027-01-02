import type { Picked, StyleKey, Styles } from './edits'
import { finest } from './number'
import { amount, round, unitOf } from './values'

export type Axis = 'width' | 'height'
/** Who decides how large something is: a number, what is in it, or the room around it. */
export const sizings = ['fixed', 'hug', 'fill'] as const
export type Sizing = (typeof sizings)[number]
type Sized = Pick<Picked, 'values' | 'replaced' | 'loose' | 'parent' | 'box' | 'less'>

/** How the room around something hands out its length in this direction. */
function room({ loose, parent, values }: Sized, axis: Axis) {
  if (loose) return 'free'
  if (/flex/.test(parent.display))
    return parent.direction.startsWith('row') === (axis === 'width') ? 'main' : 'cross'
  if (/grid/.test(parent.display)) return 'grid'
  return /^inline/.test(values.display ?? '') ? 'inline' : 'block'
}
const own = (axis: Axis): StyleKey => (axis === 'width' ? 'justify-self' : 'align-self')
const stretches = (value: string | undefined, above: string) =>
  /^(?:auto|normal)$/.test(value ?? 'auto') ? /^(?:normal|stretch|legacy)$/.test(above) : value === 'stretch'
export function sizingOf(x: Sized, axis: Axis): Sizing {
  const { values, parent, replaced } = x
  const written = values[axis] ?? 'auto'
  const at = room(x, axis)
  if (at === 'main' && Number(values['flex-grow']) > 0) return 'fill'
  if (/^(?:100%|stretch|-webkit-fill-available)$/.test(written)) return 'fill'
  if (written !== 'auto') return /content/.test(written) ? 'hug' : 'fixed'
  if (replaced) return 'hug'
  if (at === 'cross') return stretches(values['align-self'], parent.align) ? 'fill' : 'hug'
  if (at === 'grid')
    return stretches(values[own(axis)], axis === 'width' ? parent.justify : parent.align) ? 'fill' : 'hug'
  return at === 'block' && axis === 'width' ? 'fill' : 'hug'
}
/** In a row that hands out what is left, a length of its own only counts once it takes no part in that. */
const still = { 'flex-grow': '0', 'flex-basis': 'auto' } as const
export function resized(x: Sized, axis: Axis, sizing: Sizing): Styles {
  const at = room(x, axis)
  if (sizing === 'fixed') return lengthOf(x, axis, x.box[axis], 'px')
  if (sizing === 'hug') {
    if (at === 'main') return { [axis]: 'auto', ...still }
    const byItself = x.replaced || at === 'inline' || at === 'free' || (at === 'block' && axis === 'height')
    return { [axis]: byItself ? 'auto' : 'fit-content' }
  }
  if (at === 'main') return { [axis]: x.replaced ? '100%' : 'auto', 'flex-grow': '1', 'flex-basis': '0%' }
  if (x.replaced) return { [axis]: '100%' }
  if (at === 'cross') return { [axis]: 'auto', 'align-self': 'stretch' }
  if (at === 'grid') return { [axis]: 'auto', [own(axis)]: 'stretch' }
  return { [axis]: at === 'block' && axis === 'width' ? 'auto' : '100%' }
}
/** A length as it is seen. Where edges and padding come on top, they are taken off. */
export function lengthOf(x: Sized, axis: Axis, n: number, unit: string): Styles {
  const length = unit === 'px' ? Math.max(0, Math.round((n - x.less[axis]) * 100) / 100) : n
  return { [axis]: length + unit, ...(room(x, axis) === 'main' && grows(x) && still) }
}
/** As long as it is seen now, written in a unit one of which is that many pixels. */
export function measuredIn(x: Sized, axis: Axis, unit: string, worth: number | undefined) {
  if (unit === 'px') return lengthOf(x, axis, x.box[axis], unit)
  if (!worth) return
  return lengthOf(x, axis, round(Math.max(0, x.box[axis] - x.less[axis]) / worth, finest(unit)), unit)
}
const grows = ({ values }: Sized) =>
  Number(values['flex-grow']) > 0 || !/^(?:auto|)$/.test(values['flex-basis'] ?? '')
/** What belongs to a size, and goes back together with it. */
export const sizeKeys = (axis: Axis): StyleKey[] => [axis, 'flex-grow', 'flex-basis', own(axis)]
/** The number in the field: as it was written where it has a length, and else as it is seen. */
export function shownLength(x: Sized, axis: Axis) {
  const written = x.values[axis]
  const n = amount(written)
  const unit = unitOf(written)
  if (sizingOf(x, axis) !== 'fixed' || n === undefined || !unit || unit === 'px')
    return { n: x.box[axis], unit: 'px' }
  return { n, unit }
}
/** Why a written length is not the one that is seen. */
export function bounded(x: Sized, axis: Axis): 'limit' | 'room' | undefined {
  const written = x.values[axis]
  const n = unitOf(written) === 'px' ? amount(written) : undefined
  if (n === undefined || sizingOf(x, axis) !== 'fixed') return
  const meant = n + x.less[axis]
  const seen = x.box[axis]
  if (Math.abs(meant - seen) < 1) return
  const limit = amount(x.values[`${seen < meant ? 'max' : 'min'}-${axis}` as StyleKey])
  return limit !== undefined && Math.abs(limit + x.less[axis] - seen) < 1 ? 'limit' : 'room'
}
