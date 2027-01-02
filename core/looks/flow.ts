import type { Picked, Styles } from './edits'

type Flowing = Pick<Picked, 'values' | 'flow'>
export type Spot = 'start' | 'center' | 'end'
export const spots: readonly Spot[] = ['start', 'center', 'end']
export type Direction = 'row' | 'column'

export const flows = ({ values }: Flowing) => /flex/.test(values.display ?? '')
export const inGrid = ({ values }: Flowing) => /grid/.test(values.display ?? '')
export const directionOf = ({ values }: Flowing): Direction =>
  values['flex-direction']?.startsWith('column') ? 'column' : 'row'
export const turned = ({ values }: Flowing) => !!values['flex-direction']?.endsWith('reverse')
export const wraps = ({ values }: Flowing) => /^wrap/.test(values['flex-wrap'] ?? '')
export const spreads = ({ values }: Flowing) => values['justify-content'] === 'space-between'
/** The gap between one thing and the next, and the one between lines. */
export const gapKey = (direction: Direction) => (direction === 'row' ? 'column-gap' : 'row-gap')
export const lineKey = (direction: Direction) => (direction === 'row' ? 'row-gap' : 'column-gap')

const spotOf = (value: string | undefined): Spot =>
  /end$|^right$/.test(value ?? '') ? 'end' : value === 'center' ? 'center' : 'start'
const other = { start: 'end', center: 'center', end: 'start' } as const
const written = { start: 'flex-start', center: 'center', end: 'flex-end' } as const
/** Where everything stands in it, seen from outside: how far to the right, and how far down. */
export function spotIn(x: Flowing): { x: Spot; y: Spot } {
  const along = spotOf(x.values['justify-content'])
  const main = turned(x) ? other[along] : along
  const cross = spotOf(x.values['align-items'])
  return directionOf(x) === 'row' ? { x: main, y: cross } : { x: cross, y: main }
}
export function placedAt(x: Flowing, at: { x: Spot; y: Spot }): Styles {
  const row = directionOf(x) === 'row'
  const main = row ? at.x : at.y
  return {
    ...(!spreads(x) && { 'justify-content': written[turned(x) ? other[main] : main] }),
    'align-items': written[row ? at.y : at.x]
  }
}
/** Begins to hand out places, the way the children stand already. */
export const arranged = (x: Flowing): Styles => ({
  display: /^inline/.test(x.values.display ?? '') ? 'inline-flex' : 'flex',
  'flex-direction': x.flow
})
/** Nothing stays of it. What it was before is known to the page. */
export const loosened = (x: Flowing & Pick<Picked, 'was'>): Styles => ({
  display: x.was.display ?? (/^inline/.test(x.values.display ?? '') ? 'inline-block' : 'block'),
  'flex-direction': '',
  'flex-wrap': '',
  'justify-content': '',
  'align-items': '',
  'align-content': '',
  'row-gap': '',
  'column-gap': ''
})
/** Things keep their places and their gap when they are put below each other instead of beside. */
export function directed(x: Flowing, direction: Direction): Styles {
  if (directionOf(x) === direction) return {}
  const was = directionOf(x)
  const gap = x.values[gapKey(was)]
  const line = x.values[lineKey(was)]
  const next = direction + (turned(x) ? '-reverse' : '')
  const at = spotIn(x)
  const stretch = /^(?:normal|stretch|baseline)$/.test(x.values['align-items'] ?? 'normal')
  const moved = placedAt({ ...x, values: { ...x.values, 'flex-direction': next } }, at)
  return {
    'flex-direction': next,
    ...(gap !== line && { [gapKey(direction)]: gap, [lineKey(direction)]: line }),
    ...moved,
    // What fills the line goes on doing so.
    ...(stretch && { 'align-items': 'stretch' })
  }
}
