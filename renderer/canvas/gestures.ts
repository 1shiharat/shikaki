import { useEffect, useRef, useState } from 'react'
import { moving, move, boxesOf } from '../../core/canvas/edit'
import type { Canvas, CanvasNode, Shape, Side } from '../../core/canvas/file'
import { lighter, nearestSide, portOf, strokeBox, touches } from '../../core/canvas/lines'
import { around, meets, snap, type Box, type Guide } from '../../core/canvas/snap'
import type { View } from './store'

export type Tool = 'select' | 'hand' | 'note' | 'line' | 'pen' | 'eraser' | Shape
type Point = { x: number; y: number }
export type Drawn = { from: string; to?: string; fromSide?: Side; toSide?: Side; edge?: string }
/** What a hand is doing right now. Nothing of it is in the canvas before the hand lets go. */
export type Live =
  | { kind: 'pan' }
  | { kind: 'move'; ids: ReadonlySet<string>; dx: number; dy: number; guides: Guide[] }
  | { kind: 'size'; id: string; box: Box; guides: Guide[] }
  | { kind: 'frame'; box: Box; ids: string[] }
  | { kind: 'make'; box: Box }
  | { kind: 'line'; line: Drawn; fixed: 'from' | 'to'; at: Point }
  | { kind: 'ink'; points: number[] }
  | { kind: 'erase'; ids: ReadonlySet<string> }
type Session = {
  /** Where the hand is by now, on the canvas and on the screen. */
  track: (at: Point, e: PointerEvent) => void
  /** Lets go. `moved` is false when it was only a press. */
  end: (at: Point, moved: boolean) => void
  /** The canvas moves on when the hand reaches its edge. */
  carries?: boolean
}
type Options = {
  surface: React.RefObject<HTMLDivElement | null>
  view: View
  setView: (view: View) => void
  canvas: Canvas
  picked: ReadonlySet<string>
  pick: (ids: string[]) => void
  tool: Tool
  /** The space bar is held, which turns any tool into a hand. */
  held: React.RefObject<boolean>
  change: (next: (canvas: Canvas) => Canvas) => void
  make: (tool: Tool, box: Box | undefined, at: Point) => void
  connect: (line: Drawn, at: Point) => void
  stroke: (points: number[]) => void
  erase: (ids: ReadonlySet<string>) => void
}
export const boxBetween = (a: Point, b: Point): Box => ({
  x: Math.min(a.x, b.x),
  y: Math.min(a.y, b.y),
  width: Math.abs(a.x - b.x),
  height: Math.abs(a.y - b.y)
})
const holds = (box: Box, at: Point, room = 0) =>
  at.x >= box.x - room &&
  at.x <= box.x + box.width + room &&
  at.y >= box.y - room &&
  at.y <= box.y + box.height + room
/** The card at a place. What is drawn last lies on top, and groups lie below everything. */
export const nodeAt = ({ nodes }: Canvas, at: Point, room = 0): CanvasNode | undefined =>
  nodes.findLast((x) => x.type !== 'group' && holds(x, at, room)) ??
  nodes.findLast((x) => x.type === 'group' && holds(x, at))
const isPicture = (node: CanvasNode) =>
  node.type === 'file' && /\.(png|jpe?g|webp|gif)$/i.test(node.file ?? '')

/** Turns presses and movements on the surface into what they mean for the canvas. */
export function useGestures(options: Options) {
  const now = useRef(options)
  now.current = options
  const [live, setLive] = useState<Live>()
  const stop = useRef<(() => void) | undefined>(undefined)
  useEffect(() => () => stop.current?.(), [])
  function world(e: { clientX: number; clientY: number }): Point {
    const box = now.current.surface.current!.getBoundingClientRect()
    const { x, y, zoom } = now.current.view
    return { x: (e.clientX - box.left - x) / zoom, y: (e.clientY - box.top - y) / zoom }
  }
  function begin(first: PointerEvent, session: Session) {
    const surface = now.current.surface.current!
    let last = first
    let moved = false
    let timer: ReturnType<typeof setInterval> | undefined
    const push = () => {
      const box = surface.getBoundingClientRect()
      const near = (at: number, from: number, to: number) =>
        at < from + 28
          ? Math.min(14, (from + 28 - at) / 2)
          : at > to - 28
            ? -Math.min(14, (at - to + 28) / 2)
            : 0
      const dx = near(last.clientX, box.left, box.right)
      const dy = near(last.clientY, box.top, box.bottom)
      if (!dx && !dy) return
      const { view, setView } = now.current
      now.current.view = { ...view, x: view.x + dx, y: view.y + dy }
      setView(now.current.view)
      session.track(world(last), last)
    }
    const go = (e: PointerEvent) => {
      if (e.pointerId !== first.pointerId) return
      last = e
      if (!moved) {
        if (Math.hypot(e.clientX - first.clientX, e.clientY - first.clientY) < 3) return
        moved = true
        surface.setPointerCapture(first.pointerId)
        if (session.carries) timer = setInterval(push, 16)
      }
      session.track(world(e), e)
    }
    const finish = () => {
      clearInterval(timer)
      surface.removeEventListener('pointermove', go)
      removeEventListener('pointerup', up)
      surface.removeEventListener('pointercancel', cancel)
      stop.current = undefined
      setLive(undefined)
    }
    const up = (e: PointerEvent) => {
      if (e.pointerId !== first.pointerId) return
      finish()
      session.end(world(e), moved)
    }
    const cancel = () => finish()
    stop.current?.()
    stop.current = finish
    surface.addEventListener('pointermove', go)
    addEventListener('pointerup', up)
    surface.addEventListener('pointercancel', cancel)
  }
  function pan(e: PointerEvent) {
    const { view } = now.current
    setLive({ kind: 'pan' })
    begin(e, {
      track: (_, to) =>
        now.current.setView({
          ...view,
          x: view.x + to.clientX - e.clientX,
          y: view.y + to.clientY - e.clientY
        }),
      end: () => undefined
    })
  }
  function moveCards(e: PointerEvent, id: string) {
    const { canvas, picked, pick, view } = now.current
    const start = world(e)
    const already = picked.has(id)
    const chosen = already ? picked : new Set(e.shiftKey ? [...picked, id] : [id])
    if (!already) pick([...chosen])
    const ids = moving(canvas, chosen)
    const box = around(
      boxesOf({
        nodes: canvas.nodes.filter((x) => ids.has(x.id)),
        ink: canvas.ink.filter((x) => ids.has(x.id))
      })
    )!
    const size = now.current.surface.current!.getBoundingClientRect()
    let by = { dx: 0, dy: 0 }
    begin(e, {
      carries: true,
      track(at, to) {
        let dx = at.x - start.x
        let dy = at.y - start.y
        if (to.shiftKey) {
          if (Math.abs(dx) > Math.abs(dy)) dy = 0
          else dx = 0
        }
        const { x, y, zoom } = now.current.view
        const seen = { x: -x / zoom, y: -y / zoom, width: size.width / zoom, height: size.height / zoom }
        const others = canvas.nodes.filter((n) => !ids.has(n.id) && meets(n, seen))
        const met = to.altKey
          ? { dx: 0, dy: 0, guides: [] }
          : snap({ ...box, x: box.x + dx, y: box.y + dy }, others, 6 / view.zoom)
        by = { dx: Math.round(dx + met.dx), dy: Math.round(dy + met.dy) }
        setLive({ kind: 'move', ids, ...by, guides: met.guides })
      },
      end(_, moved) {
        if (moved) return now.current.change((c) => move(c, ids, by.dx, by.dy))
        // A press alone chooses only this one, or lets go of it.
        if (e.shiftKey) {
          if (already) now.current.pick([...picked].filter((x) => x !== id))
        } else if (picked.size > 1) now.current.pick([id])
      }
    })
  }
  function size(e: PointerEvent, node: CanvasNode, grip: string) {
    const { canvas } = now.current
    const start = world(e)
    const others = canvas.nodes.filter((x) => x.id !== node.id)
    const least = { width: 60, height: 36 }
    let box: Box = node
    begin(e, {
      carries: true,
      track(at, to) {
        const [west, east, north, south] = [...'wens'].map((x) => grip.includes(x))
        let dx = at.x - start.x
        let dy = at.y - start.y
        let guides: Guide[] = []
        const lock = isPicture(node) !== to.shiftKey && grip.length === 2
        if (!to.altKey && !lock) {
          const corner = {
            x: (west ? node.x : node.x + node.width) + dx,
            y: (north ? node.y : node.y + node.height) + dy,
            width: 0,
            height: 0
          }
          const met = snap(corner, others, 6 / now.current.view.zoom)
          guides = met.guides.filter((g) => (g.axis === 'x' ? west || east : north || south))
          dx += met.dx
          dy += met.dy
        }
        let width = Math.max(least.width, node.width + (east ? dx : west ? -dx : 0))
        let height = Math.max(least.height, node.height + (south ? dy : north ? -dy : 0))
        if (lock) {
          const by = Math.max(width / node.width, height / node.height)
          width = node.width * by
          height = node.height * by
        }
        width = Math.round(width)
        height = Math.round(height)
        box = {
          x: west ? node.x + node.width - width : node.x,
          y: north ? node.y + node.height - height : node.y,
          width,
          height
        }
        setLive({ kind: 'size', id: node.id, box, guides })
      },
      end: (_, moved) =>
        moved &&
        now.current.change((c) => ({
          ...c,
          nodes: c.nodes.map((x) => (x.id === node.id ? { ...x, ...box } : x))
        }))
    })
  }
  function frame(e: PointerEvent) {
    const { picked, pick } = now.current
    const start = world(e)
    const kept = e.shiftKey ? [...picked] : []
    if (!e.shiftKey && picked.size) pick([])
    let ids: string[] = []
    begin(e, {
      carries: true,
      track(at) {
        const box = boxBetween(start, at)
        const { nodes, ink } = now.current.canvas
        const whole = (x: Box) => holds(box, x) && holds(box, { x: x.x + x.width, y: x.y + x.height })
        ids = [
          ...nodes.filter((x) => (x.type === 'group' ? whole(x) : meets(x, box))),
          ...ink.filter((x) => whole(strokeBox(x)))
        ].map((x) => x.id)
        setLive({ kind: 'frame', box, ids })
      },
      end: (_, moved) => moved && now.current.pick([...new Set([...kept, ...ids])])
    })
  }
  function line(e: PointerEvent, begun: Drawn, fixed: 'from' | 'to') {
    const other = fixed === 'from' ? 'to' : 'from'
    let drawn = begun
    begin(e, {
      carries: true,
      track(at) {
        const { canvas, view } = now.current
        const over = nodeAt(canvas, at, 14 / view.zoom)
        const target = over && over.id !== begun[fixed] ? over : undefined
        const side = target && nearestSide(target, at)
        const port = target && side && portOf(target, side)
        const near = port && Math.hypot(port.x - at.x, port.y - at.y) < 18 / view.zoom
        // Only what is let go on a side stays on that side. Otherwise the line finds the best way itself.
        drawn = { ...begun, [other]: target?.id, [other + 'Side']: near ? side : undefined }
        setLive({ kind: 'line', line: drawn, fixed, at })
      },
      end: (at, moved) => moved && now.current.connect(drawn, at)
    })
  }
  function drawInk(e: PointerEvent) {
    const start = world(e)
    const points = [start.x, start.y]
    setLive({ kind: 'ink', points: [...points] })
    begin(e, {
      track(_, to) {
        for (const x of to.getCoalescedEvents?.() ?? [to]) {
          const at = world(x)
          points.push(at.x, at.y)
        }
        setLive({ kind: 'ink', points: [...points] })
      },
      end() {
        const { view, stroke } = now.current
        stroke(lighter(points, 0.7 / view.zoom).map((n) => Math.round(n * 10) / 10))
      }
    })
  }
  function wipe(e: PointerEvent) {
    const ids = new Set<string>()
    const rub = (at: Point) => {
      const { canvas, view } = now.current
      for (const x of canvas.ink) if (touches(x, at, 7 / view.zoom + (x.width ?? 3) / 2)) ids.add(x.id)
      setLive({ kind: 'erase', ids: new Set(ids) })
    }
    rub(world(e))
    begin(e, {
      track: (_, to) => {
        for (const x of to.getCoalescedEvents?.() ?? [to]) rub(world(x))
      },
      end: () => ids.size && now.current.erase(ids)
    })
  }
  function down(e: React.PointerEvent) {
    const target = e.target as Element
    if (target.closest('textarea, input, button:not([data-grip], [data-port], [data-end])')) return
    const { canvas, tool, held, surface, picked, make } = now.current
    const at = world(e)
    const native = e.nativeEvent
    if (e.button === 1 || (e.button === 0 && (held.current || tool === 'hand'))) {
      e.preventDefault()
      return pan(native)
    }
    if (e.button !== 0) return
    const id = target.closest<HTMLElement>('[data-node]')?.dataset.node
    const node = canvas.nodes.find((x) => x.id === id)
    // The press would move the focus by itself, and scroll there.
    e.preventDefault()
    const card = target.closest<HTMLElement>('[data-node][tabindex]') ?? surface.current
    card?.focus({ preventScroll: true })
    const part = target.closest<HTMLElement>('[data-grip], [data-port], [data-end]')?.dataset
    if (part?.grip && node) return size(native, node, part.grip)
    if (part?.port && node) return line(native, { from: node.id, fromSide: part.port as Side }, 'from')
    if (part?.end) {
      const edge = canvas.edges.find((x) => x.id === part.edge)
      if (!edge) return
      const { fromNode: from, toNode: to, fromSide, toSide } = edge
      return line(native, { from, to, fromSide, toSide, edge: edge.id }, part.end === 'to' ? 'from' : 'to')
    }
    if (tool === 'pen') return drawInk(native)
    if (tool === 'eraser') return wipe(native)
    if (tool === 'line') {
      const from = node ?? nodeAt(canvas, at)
      return from ? line(native, { from: from.id }, 'from') : undefined
    }
    if (tool !== 'select') {
      let box: Box | undefined
      return begin(native, {
        carries: true,
        track(to) {
          box = boxBetween(at, to)
          setLive({ kind: 'make', box })
        },
        end: (_, moved) => make(tool, moved ? box : undefined, at)
      })
    }
    const other = target.closest<HTMLElement>('[data-edge], [data-ink]')?.dataset
    if (node) return moveCards(native, node.id)
    if (other?.ink) return moveCards(native, other.ink)
    if (other?.edge)
      return now.current.pick(
        !e.shiftKey
          ? [other.edge]
          : picked.has(other.edge)
            ? [...picked].filter((x) => x !== other.edge)
            : [...picked, other.edge]
      )
    frame(native)
  }
  return { live, down, world, cancel: () => stop.current?.() }
}
