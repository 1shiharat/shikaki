import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  ArrowRight,
  Circle,
  Diamond,
  Ellipsis,
  Eraser,
  Hand,
  Heading,
  Image,
  Maximize,
  MessageSquarePlus,
  Minus,
  MousePointer2,
  MoveHorizontal,
  Pencil,
  Plus,
  Redo2,
  Spline,
  Square,
  SquareDashed,
  StickyNote,
  Tag,
  Trash2,
  Type,
  Undo2,
  type LucideIcon
} from 'lucide-react'
import { align, alterEdge, alterNode, heading, spread, type Align as AlignTo } from '../../core/canvas/edit'
import { sides, type Canvas, type CanvasNode, type Stroke } from '../../core/canvas/file'
import { portOf, strokeBox } from '../../core/canvas/lines'
import type { Box } from '../../core/canvas/snap'
import { tr } from '../i18n'
import { openMenu } from '../shell/menu'
import { keyLabel } from '../shell/tooltip'
import { isPicture, tint } from './card'
import type { Live, Tool } from './gestures'
import type { Route } from './lines'
import type { View } from './store'

export type Pens = { note?: string; pen?: string; width: number }
const colors = [
  'canvasRed',
  'canvasOrange',
  'canvasYellow',
  'canvasGreen',
  'canvasBlue',
  'canvasPurple'
] as const
function Swatches({ value, set }: { value?: string; set: (color?: string) => void }) {
  return (
    <div className="canvasSwatches" role="group" aria-label={tr('canvasColor')}>
      {[undefined, ...colors].map((name, i) => {
        const color = i ? String(i) : undefined
        return (
          <button
            key={i}
            className="canvasSwatch"
            title={tr(name ?? 'canvasPlainColor')}
            data-id={'canvasColor-' + i}
            aria-pressed={value === color}
            {...tint(color)}
            onClick={() => set(color)}
          />
        )
      })}
    </div>
  )
}
const spot = (box: Box, { x, y, zoom }: View) => ({
  left: box.x * zoom + x,
  top: box.y * zoom + y,
  width: box.width * zoom,
  height: box.height * zoom
})
const grips = ['n', 's', 'w', 'e', 'nw', 'ne', 'sw', 'se']
/** Frames and handles lie on the screen, not on the canvas, so that they are as easy to grab from far away. */
export function Handles({
  view,
  live,
  nodes,
  strokes,
  single,
  ports,
  route
}: {
  view: View
  live?: Live
  nodes: CanvasNode[]
  strokes: Stroke[]
  single?: CanvasNode
  ports?: CanvasNode
  route?: Route
}) {
  const { x, y, zoom } = view
  const guides = live?.kind === 'move' || live?.kind === 'size' ? live.guides : []
  const small = (n: CanvasNode) => Math.min(n.width, n.height) * zoom < 34
  const box = live?.kind === 'frame' || live?.kind === 'make' ? live.box : undefined
  return (
    <div className="canvasHandles">
      {nodes.map((n) => (
        <i key={n.id} className="canvasFrame" style={spot(n, view)} />
      ))}
      {strokes.map((s) => (
        <i key={s.id} className="canvasFrame" data-ink style={spot(strokeBox(s), view)} />
      ))}
      {single && (
        <div className="canvasGrips" data-node={single.id} style={spot(single, view)}>
          {(small(single) ? ['se'] : grips).map((g) => (
            <i key={g} data-grip={g} />
          ))}
        </div>
      )}
      {ports &&
        ports.type !== 'group' &&
        (live || !small(ports)) &&
        sides.map((side) => {
          const at = portOf(ports, side)
          return (
            <button
              key={side}
              className="canvasPort"
              tabIndex={-1}
              aria-hidden
              data-node={ports.id}
              data-port={side}
              data-aim={
                (live?.kind === 'line' &&
                  live.line[live.fixed === 'from' ? 'toSide' : 'fromSide'] === side) ||
                undefined
              }
              style={{ left: at.x * zoom + x, top: at.y * zoom + y }}
            />
          )
        })}
      {route &&
        (['from', 'to'] as const).map((end) => {
          const at = end === 'from' ? route.start : route.end
          return (
            <i
              key={end}
              className="canvasEnd"
              data-end={end}
              data-edge={route.edge.id}
              style={{ left: at.x * zoom + x, top: at.y * zoom + y }}
            />
          )
        })}
      {guides.map((g, i) => (
        <i
          key={i}
          className="canvasGuide"
          style={
            g.axis === 'x'
              ? { left: g.at * zoom + x, top: g.from * zoom + y, width: 1, height: (g.to - g.from) * zoom }
              : { left: g.from * zoom + x, top: g.at * zoom + y, height: 1, width: (g.to - g.from) * zoom }
          }
        />
      ))}
      {box && <i className="canvasMarquee" data-kind={live?.kind} style={spot(box, view)} />}
      {live?.kind === 'size' && (
        <span
          className="canvasSize tabular"
          style={{
            left: (live.box.x + live.box.width / 2) * zoom + x,
            top: (live.box.y + live.box.height) * zoom + y + 10
          }}
        >
          {live.box.width} × {live.box.height}
        </span>
      )}
    </div>
  )
}
const aligns: [AlignTo, LucideIcon, string][] = [
  ['left', AlignStartVertical, 'canvasLeft'],
  ['center', AlignCenterVertical, 'canvasCenter'],
  ['right', AlignEndVertical, 'canvasRight'],
  ['top', AlignStartHorizontal, 'canvasTop'],
  ['middle', AlignCenterHorizontal, 'canvasMiddle'],
  ['bottom', AlignEndHorizontal, 'canvasBottom']
]
/** What can be done with the chosen things, right above them. */
export function ChosenBar({
  box,
  view,
  size,
  canvas,
  picked,
  change,
  color,
  ask,
  write,
  frame,
  more,
  drop
}: {
  box: Box
  view: View
  size: { width: number; height: number }
  canvas: Canvas
  picked: ReadonlySet<string>
  change: (next: (canvas: Canvas) => Canvas) => void
  color: (color?: string) => void
  ask: () => void
  write: (id: string) => void
  frame: () => void
  more: (e: React.MouseEvent) => void
  drop: () => void
}) {
  const bar = useRef<HTMLDivElement>(null)
  const [wide, setWide] = useState({ width: 0, height: 0 })
  const [painting, setPainting] = useState(false)
  const nodes = canvas.nodes.filter((x) => picked.has(x.id))
  const edges = canvas.edges.filter((x) => picked.has(x.id))
  const ink = canvas.ink.filter((x) => picked.has(x.id))
  const all = [...nodes, ...edges, ...ink]
  const first = all[0]
  const one = all.length === 1 ? first : undefined
  const edge = edges.length === 1 && one ? edges[0] : undefined
  const text = nodes.length === 1 && one && nodes[0].type === 'text' ? nodes[0] : undefined
  const same = all.every((x) => x.color === first?.color) ? first?.color : ''
  // Pictures have no color of their own.
  const paintable = all.some((x) => !('file' in x) || !isPicture(x.file as string))
  useEffect(() => setPainting(false), [picked])
  const painted = useRef(false)
  // The buttons change places, so the focus goes to the one that stands there now.
  useEffect(() => {
    if (painting === painted.current) return
    painted.current = painting
    const at = painting ? '[aria-pressed=true]' : '[data-id=canvasColor]'
    const el = bar.current?.querySelector<HTMLElement>(at) ?? bar.current?.querySelector('button')
    el?.focus({ preventScroll: true })
  }, [painting])
  useLayoutEffect(() => {
    const { offsetWidth: width, offsetHeight: height } = bar.current!
    if (width !== wide.width || height !== wide.height) setWide({ width, height })
  })
  const at = spot(box, view)
  const gone =
    at.left > size.width || at.top > size.height || at.left + at.width < 0 || at.top + at.height < 0
  if (gone) return <div ref={bar} hidden />
  const left = Math.max(8, Math.min(size.width - wide.width - 8, at.left + at.width / 2 - wide.width / 2))
  const above = at.top - wide.height - 16
  const below = at.top + at.height + 16
  const top = above >= 8 ? above : below + wide.height < size.height - 64 ? below : 8
  const both = edge?.fromEnd === 'arrow' && edge.toEnd !== 'none'
  const lines = edge && (both ? 'both' : edge.toEnd === 'none' ? 'none' : 'one')
  const LineIcon = { both: MoveHorizontal, none: Minus, one: ArrowRight }[lines ?? 'one']
  return (
    <div
      ref={bar}
      className="canvasBar canvasChosen"
      role="toolbar"
      aria-label={tr('canvasSelected')}
      style={{ left, top, visibility: wide.width ? undefined : 'hidden' }}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || !painting) return
        e.stopPropagation()
        setPainting(false)
      }}
    >
      {painting ? (
        <Swatches
          value={same}
          set={(x) => {
            color(x)
            setPainting(false)
          }}
        />
      ) : (
        <>
          {paintable && (
            <button
              className="iconButton"
              title={tr('canvasColor')}
              data-id="canvasColor"
              onClick={() => setPainting(true)}
            >
              <i className="canvasSwatch" {...tint(same || undefined)} />
            </button>
          )}
          {text && (
            <button
              className="iconButton"
              title={tr('canvasHeading')}
              data-id="canvasHeadingBar"
              aria-pressed={/^#\s/.test(text.text ?? '')}
              onClick={() => change((c) => alterNode(c, text.id, { text: heading(text.text ?? '') }))}
            >
              <Heading />
            </button>
          )}
          {edge && (
            <button
              className="iconButton"
              title={tr('canvasArrow')}
              data-id="canvasArrow"
              onClick={() =>
                change((c) =>
                  alterEdge(
                    c,
                    edge.id,
                    {
                      one: { fromEnd: 'arrow' as const, toEnd: undefined },
                      both: { fromEnd: undefined, toEnd: 'none' as const },
                      none: { fromEnd: undefined, toEnd: undefined }
                    }[lines!]
                  )
                )
              }
            >
              <LineIcon />
            </button>
          )}
          {(edge || (one && nodes[0]?.type === 'group')) && (
            <button
              className="iconButton"
              title={tr('canvasLabel')}
              data-id="canvasLabel"
              onClick={() => write(one!.id)}
            >
              <Tag />
            </button>
          )}
          {nodes.length > 1 && (
            <button
              className="iconButton"
              title={tr('canvasAlign')}
              data-id="canvasAlign"
              onClick={(e) =>
                openMenu(e, [
                  ...aligns.map(([to, Icon, label]) => ({
                    label: tr(label),
                    id: 'canvasAlign-' + to,
                    icon: <Icon />,
                    run: () => change((c) => align(c, picked, to))
                  })),
                  ...(nodes.length > 2
                    ? ([
                        '-',
                        {
                          label: tr('canvasSpreadX'),
                          id: 'canvasSpread-x',
                          icon: <AlignHorizontalSpaceAround />,
                          run: () => change((c) => spread(c, picked, 'x'))
                        },
                        {
                          label: tr('canvasSpreadY'),
                          id: 'canvasSpread-y',
                          icon: <AlignVerticalSpaceAround />,
                          run: () => change((c) => spread(c, picked, 'y'))
                        }
                      ] as const)
                    : [])
                ])
              }
            >
              <AlignStartVertical />
            </button>
          )}
          {nodes.length > 1 && (
            <button
              className="iconButton"
              title={tr('canvasFrame')}
              data-keys={keyLabel('g')}
              data-id="canvasFrameBar"
              onClick={frame}
            >
              <SquareDashed />
            </button>
          )}
          <button className="iconButton" title={tr('canvasAsk')} data-id="canvasAsk" onClick={ask}>
            <MessageSquarePlus />
          </button>
          <button className="iconButton" title={tr('canvasRemove')} data-id="canvasDrop" onClick={drop}>
            <Trash2 />
          </button>
          {!edge && (
            <button className="iconButton" title={tr('actions')} data-id="canvasMore" onClick={more}>
              <Ellipsis />
            </button>
          )}
        </>
      )}
    </div>
  )
}
const shapeTools = [
  ['rectangle', Square, 'canvasRectangle', 'R'],
  ['ellipse', Circle, 'canvasEllipse', 'O'],
  ['diamond', Diamond, 'canvasDiamond', 'D']
] as const
export function ToolBar({
  tool,
  setTool,
  marks,
  setMarks,
  undo,
  redo,
  step,
  picture,
  ask
}: {
  tool: Tool
  setTool: (tool: Tool) => void
  marks: Pens
  setMarks: (pens: Pens) => void
  undo: boolean
  redo: boolean
  step: (back: boolean) => void
  picture: () => void
  ask: () => void
}) {
  const shape = shapeTools.find(([x]) => x === tool)
  const last = useRef<(typeof shapeTools)[number]>(shapeTools[0])
  if (shape) last.current = shape
  const ShapeIcon = last.current[1]
  const button = (name: Tool, Icon: LucideIcon, label: string, key: string) => (
    <button
      className="iconButton"
      title={tr(label)}
      data-keys={key}
      data-id={'canvasTool-' + name}
      aria-pressed={tool === name}
      onClick={() => setTool(tool === name && name !== 'select' ? 'select' : name)}
    >
      <Icon />
    </button>
  )
  return (
    <div className="canvasTools">
      {(tool === 'pen' || tool === 'note') && (
        <div className="canvasBar canvasPens" key={tool}>
          <Swatches
            value={tool === 'pen' ? marks.pen : marks.note}
            set={(color) => setMarks({ ...marks, [tool]: color })}
          />
          {tool === 'pen' && (
            <>
              <i className="lookRule" />
              {[2, 4, 9].map((n) => (
                <button
                  key={n}
                  className="iconButton canvasNib"
                  title={tr('canvasWidth')}
                  data-id={'canvasWidth-' + n}
                  aria-pressed={marks.width === n || (n === 2 && marks.width === 3)}
                  onClick={() => setMarks({ ...marks, width: n })}
                >
                  <i style={{ width: 4 + n * 1.4, height: 4 + n * 1.4 }} />
                </button>
              ))}
            </>
          )}
        </div>
      )}
      <div className="canvasBar" role="toolbar" aria-label={tr('canvasTools')}>
        {button('select', MousePointer2, 'canvasSelect', 'V')}
        <span className="canvasWide">{button('hand', Hand, 'canvasHand', 'H')}</span>
        <i className="lookRule" />
        {button('note', StickyNote, 'canvasNote', 'N')}
        {button('plain', Type, 'canvasText', 'T')}
        <button
          className="iconButton"
          title={tr('canvasShapes')}
          data-id="canvasShapes"
          aria-pressed={!!shape}
          onClick={(e) =>
            openMenu(e, [
              ...shapeTools.map(([name, Icon, label, key]) => ({
                label: tr(label),
                id: 'canvasTool-' + name,
                icon: <Icon />,
                hint: key,
                run: () => setTool(name)
              }))
            ])
          }
        >
          <ShapeIcon />
        </button>
        {button('line', Spline, 'canvasLine', 'C')}
        <button className="iconButton" title={tr('canvasPicture')} data-id="canvasPicture" onClick={picture}>
          <Image />
        </button>
        <i className="lookRule" />
        {button('pen', Pencil, 'canvasPen', 'P')}
        {button('eraser', Eraser, 'canvasEraser', 'E')}
        <i className="lookRule" />
        <button
          className="iconButton"
          title={tr('undoStep')}
          data-keys={keyLabel('z')}
          data-id="canvasUndo"
          disabled={!undo}
          onClick={() => step(true)}
        >
          <Undo2 />
        </button>
        <span className="canvasWide">
          <button
            className="iconButton"
            title={tr('redoStep')}
            data-keys={keyLabel('z', true)}
            data-id="canvasRedo"
            disabled={!redo}
            onClick={() => step(false)}
          >
            <Redo2 />
          </button>
        </span>
        <i className="lookRule" />
        <button className="iconButton" title={tr('canvasAskAll')} data-id="canvasAskWhole" onClick={ask}>
          <MessageSquarePlus />
        </button>
      </div>
    </div>
  )
}
export function Extent({
  zoom,
  zoomBy,
  fit,
  reset
}: {
  zoom: number
  zoomBy: (by: number, at: undefined, calm: boolean) => void
  fit: () => void
  reset: () => void
}) {
  return (
    <div className="canvasBar canvasExtent">
      <button
        className="iconButton"
        title={tr('zoomOut')}
        data-keys="−"
        data-id="canvasOut"
        onClick={() => zoomBy(0.8, undefined, true)}
      >
        <Minus />
      </button>
      <button
        className="canvasZoom tabular"
        title={tr('canvasActual')}
        data-id="canvasActual"
        onClick={reset}
      >
        {Math.round(zoom * 100)}%
      </button>
      <button
        className="iconButton"
        title={tr('zoomIn')}
        data-keys="+"
        data-id="canvasIn"
        onClick={() => zoomBy(1.25, undefined, true)}
      >
        <Plus />
      </button>
      <button className="iconButton" title={tr('canvasFit')} data-keys="⇧1" data-id="canvasFit" onClick={fit}>
        <Maximize />
      </button>
    </div>
  )
}
