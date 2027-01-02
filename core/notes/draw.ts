import type { Box, Stroke } from './shape'

export type Point = [number, number]
export const strokeWidth = 3
const head = 14
/** How close the eraser has to come. */
const reach = 10

export const boxOf = ([ax, ay]: Point, [bx, by]: Point): Box => ({
  x: Math.min(ax, bx),
  y: Math.min(ay, by),
  width: Math.abs(ax - bx),
  height: Math.abs(ay - by)
})
export function around(boxes: Box[]): Box | undefined {
  if (!boxes.length) return
  const x = Math.min(...boxes.map((b) => b.x))
  const y = Math.min(...boxes.map((b) => b.y))
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y
  }
}
export const grown = (b: Box, by: number): Box => ({
  x: b.x - by,
  y: b.y - by,
  width: b.width + by * 2,
  height: b.height + by * 2
})
export const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

const last = <T>(list: T[]) => list[list.length - 1]
/** The two short lines at the end of an arrow. */
export function arrowHead([ax, ay]: Point, [bx, by]: Point, length = head): [Point, Point] {
  const angle = Math.atan2(by - ay, bx - ax)
  const wing = (turn: number): Point => [
    bx - length * Math.cos(angle + turn),
    by - length * Math.sin(angle + turn)
  ]
  return [wing(Math.PI / 7), wing(-Math.PI / 7)]
}
const r = (n: number) => Math.round(n * 10) / 10
const at = ([x, y]: Point) => r(x) + ' ' + r(y)
/** A line through the middles between the points, which turns the steps of a hand into a curve. */
function smooth(points: Point[]) {
  const [first] = points
  if (points.length < 3) return `M${at(first)}L${at(last(points))}`
  let d = `M${at(first)}`
  for (let i = 1; i < points.length - 1; i++) {
    const [x, y] = points[i]
    const [nx, ny] = points[i + 1]
    d += `Q${at(points[i])} ${at([(x + nx) / 2, (y + ny) / 2])}`
  }
  return d + `L${at(last(points))}`
}
/** The path of a stroke for an SVG, moved to where its page is now. */
export function pathOf({ shape, points }: Stroke, dx = 0, dy = 0) {
  const moved = points.map(([x, y]): Point => [x + dx, y + dy])
  const [a] = moved
  const b = last(moved)
  if (shape === 'free') return smooth(moved)
  if (shape === 'rect') return `M${at(a)}L${at([b[0], a[1]])}L${at(b)}L${at([a[0], b[1]])}Z`
  if (shape === 'line') return `M${at(a)}L${at(b)}`
  const [left, right] = arrowHead(a, b)
  return `M${at(a)}L${at(b)}M${at(left)}L${at(b)}L${at(right)}`
}
export function boundsOf({ points, shape }: Stroke): Box {
  const ends = shape === 'arrow' ? [...points, ...arrowHead(points[0], last(points))] : points
  const spot = around(ends.map(([x, y]) => ({ x, y, width: 0, height: 0 })))!
  return grown(spot, strokeWidth * 2)
}
function distance([x, y]: Point, [ax, ay]: Point, [bx, by]: Point) {
  const [dx, dy] = [bx - ax, by - ay]
  const length = dx * dx + dy * dy
  const t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0
  return Math.hypot(x - ax - t * dx, y - ay - t * dy)
}
export function touches({ shape, points }: Stroke, spot: Point, far = reach) {
  const [a] = points
  const b = last(points)
  const way: Point[] = shape === 'rect' ? [a, [b[0], a[1]], b, [a[0], b[1]], a] : points
  if (way.length === 1) return distance(spot, a, a) <= far
  return way.some((p, i) => i > 0 && distance(spot, way[i - 1], p) <= far)
}
/** Leaves out points that say nothing new, and keeps both ends. */
export function thinned(points: Point[], count: number, step = 2): Point[] {
  const kept: Point[] = []
  for (const [i, p] of points.entries()) {
    const before = last(kept)
    if (!before || i === points.length - 1 || Math.hypot(p[0] - before[0], p[1] - before[1]) >= step)
      kept.push(p)
  }
  if (kept.length <= count) return kept
  return Array.from({ length: count }, (_, i) => kept[Math.round((i * (kept.length - 1)) / (count - 1))])
}
