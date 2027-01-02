import { useRef, useState } from 'react'
import { boxOf, pathOf, strokeWidth, type Point } from '../../core/notes/draw'
import { ask, onPage, room } from './bridge'
import type { Pen, Tool } from './toolbar'

export type Press = { x: number; y: number; shift: boolean }
/** Hears every move above the page, so that the page itself never does. */
export function Stage(props: {
  tool: Tool
  pen: Pen
  /** Whether what lies under the pointer gets a frame. */
  frames: boolean
  dragFrom: number
  clicked: (at: Press) => void
  framed: (from: Point, to: Point, more: boolean) => void
  drew: (points: Point[]) => Promise<void>
  rubbed: (at: Press) => void
}) {
  const { tool, pen, frames } = props
  const [live, setLive] = useState<Point[]>()
  const [onNote, setOnNote] = useState(false)
  const held = useRef<{ points: Point[]; dragged: boolean; shift: boolean }>(undefined)
  const wanted = useRef<Point>(undefined)
  const asking = useRef(false)
  const framing = useRef(frames)
  framing.current = frames
  const wheel = useRef({ dx: 0, dy: 0, waiting: false })

  /** One question at a time. Only the latest spot matters. */
  async function look(at: Point | undefined) {
    wanted.current = at
    if (asking.current) return
    asking.current = true
    while (wanted.current) {
      const [x, y] = wanted.current
      wanted.current = undefined
      const found = await onPage({ do: 'over', x, y, from: room(), frame: framing.current })
      setOnNote(!!found?.note)
    }
    asking.current = false
  }
  function away() {
    wanted.current = undefined
    void onPage({ do: 'away' })
  }
  const press = (e: React.PointerEvent): Press => ({ x: e.clientX, y: e.clientY, shift: e.shiftKey })
  function move(e: React.PointerEvent) {
    const at = held.current
    const spot: Point = [e.clientX, e.clientY]
    if (!at) return void look(spot)
    const [[x, y]] = at.points
    if (!at.dragged && Math.hypot(spot[0] - x, spot[1] - y) < props.dragFrom) return
    if (!at.dragged) away()
    at.dragged = true
    // A hand that moves fast leaves more points than events.
    const more = e.nativeEvent.getCoalescedEvents().map(({ clientX, clientY }): Point => [clientX, clientY])
    at.points.push(...(tool === 'draw' && more.length ? more : [spot]))
    setLive([...at.points])
  }
  async function release(e: React.PointerEvent) {
    const at = held.current
    held.current = undefined
    if (!at) return
    const last: Point = [e.clientX, e.clientY]
    if (!at.dragged) return props.clicked({ ...press(e), shift: at.shift })
    if (tool === 'draw') await props.drew([...at.points, last])
    else props.framed(at.points[0], last, at.shift)
    setLive(undefined)
  }
  function drop() {
    held.current = undefined
    setLive(undefined)
  }
  /** Many small turns of the wheel go to the page as one for every picture. */
  function roll(e: React.WheelEvent) {
    const sum = wheel.current
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1
    sum.dx += e.deltaX * unit
    sum.dy += e.deltaY * unit
    if (sum.waiting || e.ctrlKey) return
    sum.waiting = true
    const { clientX: x, clientY: y } = e
    requestAnimationFrame(() => {
      const { dx, dy } = sum
      wheel.current = { dx: 0, dy: 0, waiting: false }
      void ask('wheel', { x, y, dx, dy, from: room() }).catch(() => undefined)
    })
  }
  const box = live && tool !== 'draw' && boxOf(live[0], live[live.length - 1])
  return (
    <div
      className="noteStage"
      data-tool={tool}
      data-note={onNote}
      onPointerDown={(e) => {
        if (e.button) return
        // One thing for every press, however far the hand slips.
        if (tool === 'erase') return props.rubbed(press(e))
        e.currentTarget.setPointerCapture(e.pointerId)
        held.current = { points: [[e.clientX, e.clientY]], dragged: false, shift: e.shiftKey }
      }}
      onPointerMove={move}
      onPointerUp={(e) => void release(e)}
      onPointerCancel={drop}
      onPointerLeave={() => !held.current && away()}
      onWheel={roll}
      onContextMenu={(e) => e.preventDefault()}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => e.preventDefault()}
    >
      {box && (
        <div className="noteArea" style={{ left: box.x, top: box.y, width: box.width, height: box.height }}>
          <span>{`${Math.round(box.width)}×${Math.round(box.height)}`}</span>
        </div>
      )}
      {live && tool === 'draw' && (
        <svg className="noteLive">
          <path
            d={pathOf({
              ...pen,
              points: pen.shape === 'free' ? live : [live[0], live[live.length - 1]]
            })}
            stroke={pen.color}
            strokeWidth={strokeWidth}
          />
        </svg>
      )}
    </div>
  )
}
