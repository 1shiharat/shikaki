export type Box = { x: number; y: number; width: number; height: number }
/** A line that shows why something stopped: `x` or `y`, and from where to where. */
export type Guide = { axis: 'x' | 'y'; at: number; from: number; to: number }
const edges = (start: number, size: number) => [start, start + size / 2, start + size]
/** Moves a box a little so that an edge or its middle meets one of the others. */
export function snap(box: Box, others: Box[], reach: number) {
  function along(axis: 'x' | 'y', size: 'width' | 'height') {
    let best: { by: number; at: number } | undefined
    for (const other of others)
      for (const at of edges(other[axis], other[size]))
        for (const mine of edges(box[axis], box[size])) {
          const by = at - mine
          if (Math.abs(by) <= reach && (!best || Math.abs(by) < Math.abs(best.by))) best = { by, at }
        }
    return best
  }
  const across = along('x', 'width')
  const down = along('y', 'height')
  const dx = across?.by ?? 0
  const dy = down?.by ?? 0
  const placed = { ...box, x: box.x + dx, y: box.y + dy }
  const guides: Guide[] = []
  function draw(axis: 'x' | 'y', at: number) {
    const [size, side, length] =
      axis === 'x' ? (['width', 'y', 'height'] as const) : (['height', 'x', 'width'] as const)
    const met = [placed, ...others.filter((o) => edges(o[axis], o[size]).some((e) => Math.abs(e - at) < 0.5))]
    guides.push({
      axis,
      at,
      from: Math.min(...met.map((b) => b[side])),
      to: Math.max(...met.map((b) => b[side] + b[length]))
    })
  }
  if (across) draw('x', across.at)
  if (down) draw('y', down.at)
  return { dx, dy, guides }
}
export const around = (boxes: Box[]): Box | undefined => {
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
export const meets = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
