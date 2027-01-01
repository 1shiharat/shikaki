import { arrange } from './arrange'
import { around } from './snap'

/**
 * A canvas is an open JSON Canvas file (jsoncanvas.org), so that agents and other programs can read and write
 * it. Whatever is not known here is kept as it is. `shape` and `ink` are additions of ours.
 */
export type Side = 'top' | 'right' | 'bottom' | 'left'
export type End = 'none' | 'arrow'
export type Shape = 'plain' | 'rectangle' | 'ellipse' | 'diamond'
export type CanvasNode = {
  id: string
  type: string
  x: number
  y: number
  width: number
  height: number
  color?: string
  text?: string
  file?: string
  url?: string
  label?: string
  shape?: Shape
  [key: string]: unknown
}
export type CanvasEdge = {
  id: string
  fromNode: string
  toNode: string
  fromSide?: Side
  toSide?: Side
  fromEnd?: End
  toEnd?: End
  color?: string
  label?: string
  [key: string]: unknown
}
/** One stroke of the pen: x and y in turns. */
export type Stroke = { id: string; points: number[]; color?: string; width?: number; [key: string]: unknown }
export type Canvas = {
  nodes: CanvasNode[]
  edges: CanvasEdge[]
  ink: Stroke[]
  rest: Record<string, unknown>
}
export const emptyCanvas: Canvas = { nodes: [], edges: [], ink: [], rest: {} }
export const shapes: Shape[] = ['plain', 'rectangle', 'ellipse', 'diamond']
export const sides: Side[] = ['top', 'right', 'bottom', 'left']
type Raw = Record<string, unknown>
const isObject = (x: unknown): x is Raw => !!x && typeof x === 'object' && !Array.isArray(x)
const isNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const kindOf = (raw: Raw) =>
  typeof raw.type === 'string'
    ? raw.type
    : raw.text !== undefined
      ? 'text'
      : raw.file !== undefined
        ? 'file'
        : raw.url !== undefined
          ? 'link'
          : raw.label !== undefined
            ? 'group'
            : 'text'
/** How large something is that does not say so. A card has room for the text it holds. */
export function usualSize(node: { type: string; text?: unknown }) {
  if (node.type === 'group') return { width: 480, height: 320 }
  if (node.type === 'file') return { width: 320, height: 240 }
  if (node.type === 'link') return { width: 280, height: 90 }
  const text = typeof node.text === 'string' ? node.text : ''
  const rows = text
    .split('\n')
    .reduce((n, line) => n + Math.max(1, Math.ceil(line.replace(/[^\x00-\xff]/g, 'xx').length / 30)), 0)
  return { width: 260, height: Math.min(480, Math.max(80, 36 + rows * 24)) }
}
/**
 * What a file says, or nothing if it is no canvas. An empty file is an empty canvas. What an agent left out,
 * such as where something is, is filled in the same way every time.
 */
export function readCanvas(body: string): Canvas | undefined {
  if (!body.trim()) return emptyCanvas
  let raw: unknown
  try {
    raw = JSON.parse(body)
  } catch {
    return
  }
  if (!isObject(raw)) return
  const { nodes = [], edges = [], ink = [], ...rest } = raw
  if (![nodes, edges, ink].every((x) => Array.isArray(x) && x.every(isObject))) return
  const taken = new Set<string>()
  function idOf(item: Raw, letter: string, i: number) {
    let id = typeof item.id === 'string' && item.id ? item.id : isNumber(item.id) ? String(item.id) : ''
    if (!id || taken.has(id)) {
      const stem = id || letter + (i + 1)
      let n = id ? 2 : 0
      do id = n ? `${stem}-${n}` : stem
      while (taken.has(id) && ++n)
    }
    taken.add(id)
    return id
  }
  const loose = new Set<string>()
  const placed = (nodes as Raw[]).map((x, i): CanvasNode => {
    const type = kindOf(x)
    const usual = usualSize({ type, text: x.text })
    const node = {
      ...x,
      id: idOf(x, 'n', i),
      type,
      x: isNumber(x.x) ? x.x : 0,
      y: isNumber(x.y) ? x.y : 0,
      width: isNumber(x.width) && x.width > 0 ? x.width : usual.width,
      height: isNumber(x.height) && x.height > 0 ? x.height : usual.height
    } as CanvasNode
    for (const key of ['text', 'file', 'url', 'label', 'color'] as const)
      if (node[key] !== undefined && typeof node[key] !== 'string') node[key] = String(node[key])
    if (node.shape !== undefined && !shapes.includes(node.shape)) delete node.shape
    if (!isNumber(x.x) || !isNumber(x.y)) loose.add(node.id)
    return node
  })
  const lines = (edges as Raw[]).map((x, i): CanvasEdge => {
    const edge = {
      ...x,
      id: idOf(x, 'e', i),
      fromNode: String(x.fromNode ?? ''),
      toNode: String(x.toNode ?? '')
    } as CanvasEdge
    for (const key of ['fromSide', 'toSide'] as const)
      if (edge[key] !== undefined && !sides.includes(edge[key])) delete edge[key]
    for (const key of ['fromEnd', 'toEnd'] as const)
      if (edge[key] !== undefined && edge[key] !== 'none' && edge[key] !== 'arrow') delete edge[key]
    for (const key of ['label', 'color'] as const)
      if (edge[key] !== undefined && typeof edge[key] !== 'string') edge[key] = String(edge[key])
    return edge
  })
  const strokes = (ink as Raw[])
    .filter((x) => Array.isArray(x.points) && x.points.length >= 2 && x.points.every(isNumber))
    .map((x, i) => {
      const points = x.points as number[]
      return { ...x, id: idOf(x, 's', i), points: points.slice(0, points.length & ~1) } as Stroke
    })
  if (!loose.size) return { nodes: placed, edges: lines, ink: strokes, rest }
  const box = around(placed.filter((x) => !loose.has(x.id)))
  const at = arrange(
    placed.filter((x) => loose.has(x.id)),
    lines,
    box ? { x: box.x, y: box.y + box.height + 60 } : { x: 0, y: 0 }
  )
  return {
    nodes: placed.map((x) => ({ ...x, ...at.get(x.id) })),
    edges: lines,
    ink: strokes,
    rest
  }
}
/** One line for each thing, so that a difference between two versions shows what was changed. */
export function writeCanvas({ nodes, edges, ink, rest }: Canvas) {
  const list = (items: object[]) =>
    items.length ? `[\n${items.map((x) => '\t\t' + JSON.stringify(x)).join(',\n')}\n\t]` : '[]'
  const parts = [`"nodes":${list(nodes)}`, `"edges":${list(edges)}`]
  if (ink.length) parts.push(`"ink":${list(ink)}`)
  for (const [key, value] of Object.entries(rest))
    parts.push(`${JSON.stringify(key)}:${JSON.stringify(value)}`)
  return `{\n\t${parts.join(',\n\t')}\n}\n`
}
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b)
function fields<T extends Raw>(base: Raw, mine: T, theirs: T): T {
  const out: Raw = {}
  for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    const value = same(base[key], mine[key]) ? theirs[key] : mine[key]
    if (value !== undefined) out[key] = value
  }
  return out as T
}
function lists<T extends { id: string; [key: string]: unknown }>(base: T[], mine: T[], theirs: T[]) {
  const [b, m, t] = [base, mine, theirs].map((x) => new Map(x.map((y) => [y.id, y])))
  const order = (list: T[]) =>
    list
      .filter((x) => b.has(x.id) && m.has(x.id) && t.has(x.id))
      .map((x) => x.id)
      .join('\n')
  const [first, second] = order(base) === order(mine) ? [theirs, mine] : [mine, theirs]
  const ids = new Set([...first, ...second].map((x) => x.id))
  return [...ids].flatMap((id): T[] => {
    const [old, my, their] = [b.get(id), m.get(id), t.get(id)]
    if (my && their) return [fields(old ?? {}, my, their)]
    const left = (my ?? their)!
    // What one side threw away stays only if the other side has worked on it since.
    return !old || !same(old, left) ? [left] : []
  })
}
/** Brings together what two sides made of the same canvas. Where both changed one thing, `mine` stays. */
export function mergeCanvas(base: Canvas, mine: Canvas, theirs: Canvas): Canvas {
  if (same(base, mine) || same(mine, theirs)) return theirs
  if (same(base, theirs)) return mine
  const nodes = lists(base.nodes, mine.nodes, theirs.nodes)
  const known = new Set(nodes.map((x) => x.id))
  const once = new Set([...base.nodes, ...mine.nodes, ...theirs.nodes].map((x) => x.id))
  const gone = (id: string) => once.has(id) && !known.has(id)
  return {
    nodes,
    edges: lists(base.edges, mine.edges, theirs.edges).filter((x) => !gone(x.fromNode) && !gone(x.toNode)),
    ink: lists(base.ink, mine.ink, theirs.ink),
    rest: fields(base.rest, mine.rest, theirs.rest)
  }
}
/** Everything that is new or different from before. */
export function changedIds(before: Canvas, after: Canvas) {
  const out: string[] = []
  for (const key of ['nodes', 'edges', 'ink'] as const) {
    const old = new Map(before[key].map((x) => [x.id, x]))
    for (const x of after[key]) if (!same(old.get(x.id), x)) out.push(x.id)
  }
  return out
}
