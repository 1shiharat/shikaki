import type { Side } from './file'
import type { Box } from './snap'

type Point = { x: number; y: number }
const out: Record<Side, Point> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 }
}
export const portOf = (box: Box, side: Side): Point => ({
  x: box.x + (box.width * (1 + out[side].x)) / 2,
  y: box.y + (box.height * (1 + out[side].y)) / 2
})
/** Where a line leaves and arrives when nobody said so: on the sides that face each other. */
export function facing(a: Box, b: Box): [Side, Side] {
  const dx = b.x + b.width / 2 - a.x - a.width / 2
  const dy = b.y + b.height / 2 - a.y - a.height / 2
  // The free room between them counts, not how far their middles are apart.
  const wide = Math.abs(dx) - (a.width + b.width) / 2
  const high = Math.abs(dy) - (a.height + b.height) / 2
  if (wide >= high) return dx >= 0 ? ['right', 'left'] : ['left', 'right']
  return dy >= 0 ? ['bottom', 'top'] : ['top', 'bottom']
}
/** The side of a box that a point is closest to. */
export function nearestSide(box: Box, at: Point): Side {
  const list = Object.keys(out) as Side[]
  const far = (side: Side) => {
    const p = portOf(box, side)
    return Math.hypot(p.x - at.x, p.y - at.y)
  }
  return list.reduce((a, b) => (far(b) < far(a) ? b : a))
}
export type Curve = { path: string; middle: Point; start: Point; end: Point }
/** A line that leaves straight out of one side and arrives straight at the other. */
export function curve(start: Point, from: Side | undefined, end: Point, to: Side | undefined): Curve {
  const reach = Math.max(28, Math.min(220, Math.hypot(end.x - start.x, end.y - start.y) / 2))
  const bend = (p: Point, side?: Side) =>
    side ? { x: p.x + out[side].x * reach, y: p.y + out[side].y * reach } : p
  const a = bend(start, from)
  const b = bend(end, to)
  const mid = (key: 'x' | 'y') => (start[key] + 3 * a[key] + 3 * b[key] + end[key]) / 8
  return {
    path: `M${start.x} ${start.y}C${a.x} ${a.y} ${b.x} ${b.y} ${end.x} ${end.y}`,
    middle: { x: mid('x'), y: mid('y') },
    start,
    end
  }
}
/** Which way an arrow points that arrives at a side. */
export const angleAt = (side: Side) => ({ top: 90, right: 180, bottom: -90, left: 0 })[side]

/** How far a point is from the way between two others. */
function away(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const long = (bx - ax) ** 2 + (by - ay) ** 2
  const t = long ? Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / long)) : 0
  return Math.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay))
}
/** Leaves out the points that a line looks the same without. A hand gives far more of them than needed. */
export function lighter(points: number[], slack: number) {
  const n = points.length / 2
  if (n < 3) return points
  const keep = new Uint8Array(n)
  keep[0] = keep[n - 1] = 1
  const parts: [number, number][] = [[0, n - 1]]
  while (parts.length) {
    const [a, b] = parts.pop()!
    let far = 0
    let at = -1
    for (let i = a + 1; i < b; i++) {
      const d = away(
        points[i * 2],
        points[i * 2 + 1],
        points[a * 2],
        points[a * 2 + 1],
        points[b * 2],
        points[b * 2 + 1]
      )
      if (d > far) [far, at] = [d, i]
    }
    if (far <= slack) continue
    keep[at] = 1
    parts.push([a, at], [at, b])
  }
  return points.filter((_, i) => keep[i >> 1])
}
/** A soft line through what was drawn. */
export function strokePath(p: number[]) {
  if (p.length < 4) return `M${p[0]} ${p[1]}h.01`
  let path = `M${p[0]} ${p[1]}`
  for (let i = 2; i < p.length - 2; i += 2)
    path += `Q${p[i]} ${p[i + 1]} ${(p[i] + p[i + 2]) / 2} ${(p[i + 1] + p[i + 3]) / 2}`
  return path + `L${p[p.length - 2]} ${p[p.length - 1]}`
}
export function strokeBox({ points }: { points: number[] }): Box {
  const xs = points.filter((_, i) => !(i & 1))
  const ys = points.filter((_, i) => i & 1)
  const min = (list: number[]) => list.reduce((a, b) => Math.min(a, b))
  const max = (list: number[]) => list.reduce((a, b) => Math.max(a, b))
  return { x: min(xs), y: min(ys), width: max(xs) - min(xs), height: max(ys) - min(ys) }
}
export function touches({ points: p }: { points: number[] }, at: Point, reach: number) {
  if (p.length < 4) return Math.hypot(p[0] - at.x, p[1] - at.y) <= reach
  for (let i = 0; i < p.length - 2; i += 2)
    if (away(at.x, at.y, p[i], p[i + 1], p[i + 2], p[i + 3]) <= reach) return true
  return false
}
