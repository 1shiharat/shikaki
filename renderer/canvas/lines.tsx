import { memo, useMemo } from 'react'
import type { CanvasEdge, CanvasNode, Side, Stroke } from '../../core/canvas/file'
import { angleAt, curve, facing, portOf, strokePath, type Curve } from '../../core/canvas/lines'
import type { Box } from '../../core/canvas/snap'
import { tr } from '../i18n'
import { tint } from './card'

export type Route = Curve & { edge: CanvasEdge; from: Side; to: Side }
/** The way of a line between two cards as they are right now. */
export function routeOf(edge: CanvasEdge, a?: Box, b?: Box): Route | undefined {
  if (!a || !b) return
  const [from, to] = facing(a, b)
  const sides = [edge.fromSide ?? from, edge.toSide ?? to] as const
  return {
    edge,
    from: sides[0],
    to: sides[1],
    ...curve(portOf(a, sides[0]), sides[0], portOf(b, sides[1]), sides[1])
  }
}
export function useRoutes(nodes: CanvasNode[], edges: CanvasEdge[]) {
  return useMemo(() => {
    const byId = new Map(nodes.map((x) => [x.id, x]))
    return edges.flatMap((x) => routeOf(x, byId.get(x.fromNode), byId.get(x.toNode)) ?? [])
  }, [nodes, edges])
}
const head = 'M-11 -6L0 0L-11 6'
export const Lines = memo(function Lines({
  routes,
  picked,
  fresh
}: {
  routes: Route[]
  picked: ReadonlySet<string>
  fresh: ReadonlySet<string>
}) {
  return (
    <svg className="canvasLines" aria-hidden>
      {routes.map(({ edge, path, start, end, from, to }) => (
        <g
          key={edge.id}
          data-edge={edge.id}
          data-picked={picked.has(edge.id)}
          data-fresh={fresh.has(edge.id) || undefined}
          {...tint(edge.color)}
        >
          <path className="canvasReach" d={path} />
          <path d={path} />
          {edge.fromEnd === 'arrow' && (
            <path d={head} transform={`translate(${start.x} ${start.y}) rotate(${angleAt(from)})`} />
          )}
          {edge.toEnd !== 'none' && (
            <path d={head} transform={`translate(${end.x} ${end.y}) rotate(${angleAt(to)})`} />
          )}
        </g>
      ))}
    </svg>
  )
})
/** Labels are words, so they are drawn as such above the lines. */
export const Labels = memo(function Labels({
  routes,
  writing,
  write,
  done
}: {
  routes: Route[]
  writing?: string
  write: (id: string, label: string) => void
  done: () => void
}) {
  return routes.map(({ edge, middle }) =>
    writing === edge.id ? (
      <input
        key={edge.id}
        className="canvasEdgeLabel"
        style={{ left: middle.x, top: middle.y }}
        autoFocus
        defaultValue={edge.label ?? ''}
        maxLength={200}
        aria-label={tr('canvasLabel')}
        placeholder={tr('canvasLabel')}
        onChange={(e) => write(edge.id, e.target.value)}
        onBlur={done}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          e.stopPropagation()
          if (e.key === 'Enter' || e.key === 'Escape') done()
        }}
      />
    ) : (
      edge.label && (
        <span
          key={edge.id}
          className="canvasEdgeLabel"
          data-edge={edge.id}
          style={{ left: middle.x, top: middle.y }}
        >
          {edge.label}
        </span>
      )
    )
  )
})
export const Ink = memo(function Ink({
  strokes,
  picked,
  fresh,
  hidden
}: {
  strokes: Stroke[]
  picked: ReadonlySet<string>
  fresh: ReadonlySet<string>
  hidden?: ReadonlySet<string>
}) {
  return (
    <svg className="canvasInk" aria-hidden>
      {strokes.map((x) => (
        <g
          key={x.id}
          data-ink={x.id}
          data-picked={picked.has(x.id)}
          data-fresh={fresh.has(x.id) || undefined}
          data-rubbed={hidden?.has(x.id) || undefined}
          {...tint(x.color)}
        >
          <path className="canvasReach" d={strokePath(x.points)} />
          <path d={strokePath(x.points)} strokeWidth={x.width ?? 3} />
        </g>
      ))}
    </svg>
  )
})
