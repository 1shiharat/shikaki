import { arrange } from './arrange'
import type { Canvas, CanvasEdge, CanvasNode, Shape, Stroke } from './file'
import { strokeBox } from './lines'
import { around, type Box } from './snap'

type Spot = { x: number; y: number }
export const boxesOf = ({ nodes, ink }: Pick<Canvas, 'nodes' | 'ink'>): Box[] => [
  ...nodes,
  ...ink.map(strokeBox)
]
const within = (a: Box, b: Box) =>
  a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height
/** What moves along when these are moved: everything that lies inside of a chosen group. */
export function moving({ nodes, ink }: Canvas, ids: ReadonlySet<string>) {
  const groups = nodes.filter((x) => x.type === 'group' && ids.has(x.id))
  const all = new Set(ids)
  for (const x of nodes)
    if (groups.some((g) => g !== x && within(x, g)) && !(x.type === 'group' && ids.has(x.id))) all.add(x.id)
  for (const x of ink) if (groups.some((g) => within(strokeBox(x), g))) all.add(x.id)
  return all
}
const moved = (x: Stroke, dx: number, dy: number) => ({
  ...x,
  points: x.points.map((n, i) => Math.round((n + (i & 1 ? dy : dx)) * 10) / 10)
})
export function move(canvas: Canvas, ids: ReadonlySet<string>, dx: number, dy: number): Canvas {
  if (!dx && !dy) return canvas
  return {
    ...canvas,
    nodes: canvas.nodes.map((x) => (ids.has(x.id) ? { ...x, x: x.x + dx, y: x.y + dy } : x)),
    ink: canvas.ink.map((x) => (ids.has(x.id) ? moved(x, dx, dy) : x))
  }
}
export function remove(canvas: Canvas, ids: ReadonlySet<string>): Canvas {
  const gone = new Set(canvas.nodes.filter((x) => ids.has(x.id)).map((x) => x.id))
  return {
    ...canvas,
    nodes: canvas.nodes.filter((x) => !ids.has(x.id)),
    edges: canvas.edges.filter((x) => !ids.has(x.id) && !gone.has(x.fromNode) && !gone.has(x.toNode)),
    ink: canvas.ink.filter((x) => !ids.has(x.id))
  }
}
/** The chosen part on its own, with the lines that run between its cards. */
export function part(canvas: Canvas, ids: ReadonlySet<string>): Canvas {
  const nodes = canvas.nodes.filter((x) => ids.has(x.id))
  const known = new Set(nodes.map((x) => x.id))
  return {
    nodes,
    edges: canvas.edges.filter((x) => known.has(x.fromNode) && known.has(x.toNode)),
    ink: canvas.ink.filter((x) => ids.has(x.id)),
    rest: {}
  }
}
/** Puts a copy of a part into a canvas. Everything in it gets a name of its own. */
export function insert(canvas: Canvas, piece: Canvas, by: Spot, newId: () => string) {
  const names = new Map([...piece.nodes, ...piece.edges, ...piece.ink].map((x) => [x.id, newId()]))
  const name = (id: string) => names.get(id)!
  const next: Canvas = {
    ...canvas,
    nodes: [
      ...canvas.nodes,
      ...piece.nodes.map((x) => ({ ...x, id: name(x.id), x: x.x + by.x, y: x.y + by.y }))
    ],
    edges: [
      ...canvas.edges,
      ...piece.edges.map((x) => ({
        ...x,
        id: name(x.id),
        fromNode: name(x.fromNode),
        toNode: name(x.toNode)
      }))
    ],
    ink: [...canvas.ink, ...piece.ink.map((x) => ({ ...moved(x, by.x, by.y), id: name(x.id) }))]
  }
  return { canvas: next, ids: [...piece.nodes, ...piece.ink].map((x) => name(x.id)) }
}
export type NodeChange = Partial<Pick<CanvasNode, 'x' | 'y' | 'width' | 'height' | 'text' | 'label'>> & {
  color?: string
  shape?: Shape
}
/** `undefined` takes a property away, so that nothing without a meaning is left in the file. */
function altered<T extends object>(item: T, by: object): T {
  const next = { ...item, ...by } as Record<string, unknown>
  for (const key of Object.keys(next)) if (next[key] === undefined) delete next[key]
  return next as T
}
export const alterNode = (canvas: Canvas, id: string, by: NodeChange): Canvas => ({
  ...canvas,
  nodes: canvas.nodes.map((x) => (x.id === id ? altered(x, by) : x))
})
export const alterEdge = (canvas: Canvas, id: string, by: Partial<CanvasEdge>): Canvas => ({
  ...canvas,
  edges: canvas.edges.map((x) => (x.id === id ? altered(x, by) : x))
})
export const paint = (canvas: Canvas, ids: ReadonlySet<string>, color?: string): Canvas => {
  const dye = <T extends { id: string }>(x: T) => (ids.has(x.id) ? altered(x, { color }) : x)
  return {
    ...canvas,
    nodes: canvas.nodes.map(dye),
    edges: canvas.edges.map(dye),
    ink: canvas.ink.map(dye)
  }
}
/** What is later in the file lies on top. */
export function restack(canvas: Canvas, ids: ReadonlySet<string>, front: boolean): Canvas {
  const chosen = canvas.nodes.filter((x) => ids.has(x.id))
  const others = canvas.nodes.filter((x) => !ids.has(x.id))
  return { ...canvas, nodes: front ? [...others, ...chosen] : [...chosen, ...others] }
}
export type Align = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom'
/** Moves cards one by one. A group takes along what is in it. */
function shift(canvas: Canvas, spots: Map<string, Spot>): Canvas {
  let next = canvas
  for (const [id, to] of spots) {
    const now = canvas.nodes.find((x) => x.id === id)
    if (now) next = move(next, moving(canvas, new Set([id])), to.x - now.x, to.y - now.y)
  }
  return next
}
/** The chosen cards that are not inside of a chosen group, which speaks for them. */
export function tops(canvas: Canvas, ids: ReadonlySet<string>) {
  const chosen = canvas.nodes.filter((x) => ids.has(x.id))
  const groups = chosen.filter((x) => x.type === 'group')
  return chosen.filter((x) => !groups.some((g) => g !== x && within(x, g) && !(within(g, x) && g.id > x.id)))
}
export function align(canvas: Canvas, ids: ReadonlySet<string>, how: Align): Canvas {
  const list = tops(canvas, ids)
  const box = around(list)
  if (!box || list.length < 2) return canvas
  const at = (x: CanvasNode): Spot => {
    switch (how) {
      case 'left':
        return { x: box.x, y: x.y }
      case 'center':
        return { x: Math.round(box.x + (box.width - x.width) / 2), y: x.y }
      case 'right':
        return { x: box.x + box.width - x.width, y: x.y }
      case 'top':
        return { x: x.x, y: box.y }
      case 'middle':
        return { x: x.x, y: Math.round(box.y + (box.height - x.height) / 2) }
      case 'bottom':
        return { x: x.x, y: box.y + box.height - x.height }
    }
  }
  return shift(canvas, new Map(list.map((x) => [x.id, at(x)])))
}
/** The same room between all of them. The first and the last stay where they are. */
export function spread(canvas: Canvas, ids: ReadonlySet<string>, axis: 'x' | 'y'): Canvas {
  const size = axis === 'x' ? 'width' : 'height'
  const list = tops(canvas, ids).sort((a, b) => a[axis] + a[size] / 2 - b[axis] - b[size] / 2)
  if (list.length < 3) return canvas
  const first = list[0]
  const last = list[list.length - 1]
  const room = last[axis] + last[size] - first[axis] - list.reduce((n, x) => n + x[size], 0)
  let at = first[axis]
  const spots = new Map<string, Spot>()
  for (const x of list) {
    spots.set(x.id, { x: x.x, y: x.y, [axis]: Math.round(at) })
    at += x[size] + room / (list.length - 1)
  }
  return shift(canvas, spots)
}
/** Puts the chosen cards, or all of them, in order along their lines. */
export function tidy(canvas: Canvas, ids?: ReadonlySet<string>): Canvas {
  const list = tops(canvas, ids ?? new Set(canvas.nodes.map((x) => x.id)))
  const box = around(list)
  if (!box) return canvas
  const top = new Map<string, string>()
  for (const x of list) for (const id of moving(canvas, new Set([x.id]))) if (!top.has(id)) top.set(id, x.id)
  for (const x of list) top.set(x.id, x.id)
  const links = canvas.edges.map((x) => ({
    fromNode: top.get(x.fromNode) ?? '',
    toNode: top.get(x.toNode) ?? ''
  }))
  return shift(canvas, arrange(list, links, box))
}
/** A frame around the chosen cards, a little larger than they are. */
export function group(canvas: Canvas, ids: ReadonlySet<string>, id: string): Canvas {
  const box = around(boxesOf(part(canvas, ids)))
  if (!box) return canvas
  const frame: CanvasNode = {
    id,
    type: 'group',
    x: Math.floor(box.x - 24),
    y: Math.floor(box.y - 24),
    width: Math.ceil(box.width + 48),
    height: Math.ceil(box.height + 48)
  }
  // Before the others, so that it lies below them wherever the file is opened.
  return { ...canvas, nodes: [frame, ...canvas.nodes] }
}
export const ungroup = (canvas: Canvas, ids: ReadonlySet<string>) =>
  remove(canvas, new Set(canvas.nodes.filter((x) => x.type === 'group' && ids.has(x.id)).map((x) => x.id)))
/** A free place for a card next to another one, on the side where a new line would go. */
export function beside(canvas: Canvas, from: Box, size: { width: number; height: number }): Spot {
  const spot = { x: from.x + from.width + 90, y: Math.round(from.y + (from.height - size.height) / 2) }
  const others = canvas.nodes.filter((x) => x.type !== 'group')
  for (;;) {
    const hit = others.find(
      (o) =>
        spot.x < o.x + o.width + 16 &&
        o.x < spot.x + size.width + 16 &&
        spot.y < o.y + o.height + 16 &&
        o.y < spot.y + size.height + 16
    )
    if (!hit) return spot
    spot.y = hit.y + hit.height + 24
  }
}
/** Turns the first line of a text into a heading, or back. */
export const heading = (text: string) => (/^#\s/.test(text) ? text.replace(/^#\s+/, '') : '# ' + text)
