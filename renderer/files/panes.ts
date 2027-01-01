/** How several terminals share one tab. Pure state: rendering and processes live elsewhere. */
export type Way = 'row' | 'column'
export type Side = 'left' | 'right' | 'up' | 'down'
/** A terminal by its number, or two parts beside each other or one above the other. */
export type Shape = number | { way: Way; ratio: number; first: Shape; second: Shape }
export type Split = {
  shape: Shape
  /** The one that has the keyboard. */
  chosen: number
  /** The chosen one covers the others for a while. */
  big?: boolean
  /** The sizes from before they were made even. */
  before?: Shape
}
export type Box = { x: number; y: number; w: number; h: number }
export const mostPanes = 8
const least = 0.1
export const within = (ratio: number) => Math.max(least, Math.min(1 - least, ratio))

export const leaves = (shape: Shape): number[] =>
  typeof shape === 'number' ? [shape] : [...leaves(shape.first), ...leaves(shape.second)]

/** Where everything stands, in parts of the whole. A bar is named by the way to it. */
export function places(shape: Shape) {
  const panes = new Map<number, Box>()
  const bars: { path: string; way: Way; ratio: number; box: Box }[] = []
  const walk = (at: Shape, box: Box, path: string) => {
    if (typeof at === 'number') return void panes.set(at, box)
    const { way, ratio, first, second } = at
    bars.push({ path, way, ratio, box })
    const [w, h] = way === 'row' ? [box.w * ratio, box.h] : [box.w, box.h * ratio]
    walk(first, { ...box, w, h }, path + 'a')
    walk(
      second,
      way === 'row' ? { ...box, x: box.x + w, w: box.w - w } : { ...box, y: box.y + h, h: box.h - h },
      path + 'b'
    )
  }
  walk(shape, { x: 0, y: 0, w: 1, h: 1 }, '')
  return { panes, bars }
}
/** Puts a terminal at one side of another one. */
export function add(shape: Shape, at: number, pane: number, side: Side): Shape {
  if (typeof shape !== 'number')
    return { ...shape, first: add(shape.first, at, pane, side), second: add(shape.second, at, pane, side) }
  if (shape !== at) return shape
  const way = side === 'left' || side === 'right' ? 'row' : 'column'
  const [first, second] = side === 'left' || side === 'up' ? [pane, shape] : [shape, pane]
  return { way, ratio: 0.5, first, second }
}
/** Takes one away. Its neighbour gets the room. */
export function drop(shape: Shape, pane: number): Shape | undefined {
  if (typeof shape === 'number') return shape === pane ? undefined : shape
  const [first, second] = [drop(shape.first, pane), drop(shape.second, pane)]
  if (first === undefined) return second
  if (second === undefined) return first
  return first === shape.first && second === shape.second ? shape : { ...shape, first, second }
}
export function resized(shape: Shape, path: string, ratio: number): Shape {
  if (typeof shape === 'number') return shape
  if (!path) return { ...shape, ratio: within(ratio) }
  const part = path[0] === 'a' ? 'first' : 'second'
  return { ...shape, [part]: resized(shape[part], path.slice(1), ratio) }
}
/** Three beside each other are thirds, however they came to stand there. */
export function even(shape: Shape): Shape {
  const count = (at: Shape, way: Way): number =>
    typeof at === 'number'
      ? 1
      : at.way === way
        ? count(at.first, way) + count(at.second, way)
        : Math.max(count(at.first, way), count(at.second, way))
  if (typeof shape === 'number') return shape
  const { way, first, second } = shape
  const size = count(first, way)
  return { way, ratio: size / (size + count(second, way)), first: even(first), second: even(second) }
}
export function isEven(shape: Shape): boolean {
  const [now, then] = [places(shape).bars, places(even(shape)).bars]
  return now.every((bar, i) => Math.abs(bar.ratio - then[i].ratio) < 0.005)
}
/** The one that stands next to another, seen from its middle. */
export function beside(shape: Shape, pane: number, side: Side): number | undefined {
  const { panes } = places(shape)
  const from = panes.get(pane)
  if (!from) return
  const flat = side === 'left' || side === 'right'
  const middle = flat ? from.y + from.h / 2 : from.x + from.w / 2
  const far = [...panes].flatMap(([other, box]) => {
    const gap =
      side === 'left'
        ? from.x - box.x - box.w
        : side === 'right'
          ? box.x - from.x - from.w
          : side === 'up'
            ? from.y - box.y - box.h
            : box.y - from.y - from.h
    if (other === pane || gap < -0.001) return []
    const [start, size] = flat ? [box.y, box.h] : [box.x, box.w]
    const off = Math.max(start - middle, middle - start - size, 0)
    return [{ other, off, gap }]
  })
  const [next] = far.sort((a, b) => a.off - b.off || a.gap - b.gap)
  return next && next.off < 0.001 ? next.other : undefined
}
/** Which side of a terminal a point is nearest to, both in parts of its size. */
export function sideOf(x: number, y: number): Side {
  const off: [Side, number][] = [
    ['left', x],
    ['right', 1 - x],
    ['up', y],
    ['down', 1 - y]
  ]
  return off.sort((a, b) => a[1] - b[1])[0][0]
}

/** What a person does with a group of terminals. */
export const single = (pane: number): Split => ({ shape: pane, chosen: pane })
export const divide = (split: Split, at: number, pane: number, side: Side): Split =>
  leaves(split.shape).length >= mostPanes ? split : { shape: add(split.shape, at, pane, side), chosen: pane }
/** One becomes four, itself at the top left. */
export function quarter(split: Split, at: number, fresh: number[]): Split {
  if (fresh.length < 3 || leaves(split.shape).length + 3 > mostPanes) return split
  const [below, right, last] = fresh
  let shape = add(split.shape, at, right, 'right')
  shape = add(shape, at, below, 'down')
  return { shape: add(shape, right, last, 'down'), chosen: at }
}
export function without(split: Split, pane: number): Split | undefined {
  const shape = drop(split.shape, pane)
  if (shape === undefined || shape === split.shape) return shape === undefined ? undefined : split
  const rest = leaves(shape)
  // The keyboard goes to the one that took the room, which stood right before or after it.
  const at = leaves(split.shape).indexOf(pane)
  const chosen = split.chosen === pane ? rest[Math.min(at, rest.length - 1)] : split.chosen
  return { shape, chosen, big: split.big && rest.length > 1 && split.chosen !== pane }
}
export function carry(split: Split, pane: number, to: number, side: Side): Split {
  const rest = pane === to ? undefined : drop(split.shape, pane)
  return rest === undefined ? split : { shape: add(rest, to, pane, side), chosen: pane }
}
/** Gives everyone the same room, and once more brings back how it was. */
export function levelled(split: Split): Split {
  if (!isEven(split.shape)) return { ...split, big: false, shape: even(split.shape), before: split.shape }
  return split.before ? { ...split, big: false, shape: split.before, before: undefined } : split
}
export function stepped(split: Split, by: number): Split {
  const all = leaves(split.shape)
  return { ...split, chosen: all[(all.indexOf(split.chosen) + by + all.length) % all.length] }
}
/** Reads what was written down. Anything that does not hold together is one terminal again. */
export function readSplit(value: unknown, own: number, most: number): Split | undefined {
  const seen = new Set<number>()
  const read = (at: unknown): Shape | undefined => {
    if (typeof at === 'number') {
      if (!Number.isInteger(at) || at < 0 || (at >= most && at !== own) || seen.has(at)) return
      if (seen.size >= mostPanes) return
      seen.add(at)
      return at
    }
    if (!at || typeof at !== 'object') return
    const { way, ratio, first, second } = at as Record<string, unknown>
    const [a, b] = [read(first), read(second)]
    if (a === undefined || b === undefined || (way !== 'row' && way !== 'column')) return
    return {
      way,
      ratio: typeof ratio === 'number' && ratio > 0 && ratio < 1 ? within(ratio) : 0.5,
      first: a,
      second: b
    }
  }
  const { shape: kept, chosen } = (value || {}) as Record<string, unknown>
  const shape = read(kept)
  if (shape === undefined || typeof shape === 'number' || !seen.has(own)) return
  return { shape, chosen: seen.has(chosen as number) ? (chosen as number) : own }
}
/** The same arrangement with other terminals in it, in their order. */
export function mapped(split: Split, to: number[]): Split {
  const all = leaves(split.shape)
  const read = (at: Shape): Shape =>
    typeof at === 'number' ? to[all.indexOf(at)] : { ...at, first: read(at.first), second: read(at.second) }
  return { shape: read(split.shape), chosen: to[all.indexOf(split.chosen)] ?? to[0] }
}
