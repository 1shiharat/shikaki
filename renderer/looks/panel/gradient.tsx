import { useRef, useState } from 'react'
import { ArrowLeftRight, Minus } from 'lucide-react'
import { colorOf, cssColor, shadeOf, type Color } from '../../../core/looks/color'
import {
  gradientKinds,
  sayStop,
  writeGradient,
  type Gradient,
  type GradientKind,
  type Stop
} from '../../../core/looks/paints'
import { round } from '../../../core/looks/values'
import { tr } from '../../i18n'
import { Mixer, swatch, toColor } from './color'
import { Icon, NumberField } from './fields'
import { marks } from './marks'

export const gradientWords: { [kind in GradientKind]: string } = {
  linear: 'gradientLinear',
  radial: 'gradientRadial',
  conic: 'gradientConic'
}
/** One color going over into the same one without any of it. */
export const faded = (color: Color): Gradient => ({
  kind: 'linear',
  angle: 180,
  round: '',
  repeat: false,
  stops: [
    { color: cssColor({ ...color, a: color.a || 1 }), at: 0 },
    { color: cssColor({ ...color, a: 0 }), at: 100 }
  ]
})
export const KindOf = ({
  value,
  choose
}: {
  value: 'solid' | GradientKind
  choose: (kind: 'solid' | GradientKind) => void
}) => (
  <select
    className="kind"
    data-id="lookKind"
    aria-label={tr('lookKind')}
    value={value}
    onChange={(e) => choose(e.target.value as 'solid')}
  >
    <option value="solid">{tr('lookSolid')}</option>
    {gradientKinds.map((x) => (
      <option key={x} value={x}>
        {tr(gradientWords[x])}
      </option>
    ))}
  </select>
)
/** The points of a gradient on a line, and the color of the one that is chosen. */
export function Gradients({
  gradient,
  name,
  put,
  solid
}: {
  gradient: Gradient
  /** Which gradient it is, so that its points are known again. */
  name: string
  put: (next: Gradient) => void
  solid: (color: string) => void
}) {
  const [at, setAt] = useState<number>()
  const bar = useRef<HTMLDivElement>(null)
  const held = useRef<number>(undefined)
  const own = marks(name, sayStop)
  const stops = own.of(gradient.stops)
  const chosen = Math.max(
    0,
    stops.findIndex((x) => x.mark === at)
  )
  const { mark: which, it: stop } = stops[chosen]
  const color = toColor(stop.color) ?? { r: 0, g: 0, b: 0, a: 1 }
  const place = (x: number) => {
    const box = bar.current!.getBoundingClientRect()
    return round(Math.max(0, Math.min(100, ((x - box.x) / box.width) * 100)), 1)
  }
  /** In the order the page will answer with. */
  const write = (next: typeof stops) =>
    put({ ...gradient, stops: own.put(next.toSorted((a, b) => a.it.at - b.it.at)) })
  const move = (mark: number, to: Partial<Stop>) =>
    write(stops.map((x) => (x.mark === mark ? { mark, it: { ...x.it, ...to } } : x)))
  const remove = (mark: number) => {
    if (stops.length < 3) return
    const i = stops.findIndex((x) => x.mark === mark)
    write(stops.toSpliced(i, 1))
    setAt(stops[i ? i - 1 : 1].mark)
  }
  function add(x: number) {
    const where = place(x)
    const sorted = gradient.stops.toSorted((a, b) => a.at - b.at)
    const after = sorted.find((y) => y.at >= where) ?? sorted.at(-1)!
    const before = sorted.findLast((y) => y.at <= where) ?? sorted[0]
    const part = after.at === before.at ? 0 : (where - before.at) / (after.at - before.at)
    const [a, b] = [toColor(before.color), toColor(after.color)]
    const mixed: Color | undefined = a &&
      b && {
        r: a.r + (b.r - a.r) * part,
        g: a.g + (b.g - a.g) * part,
        b: a.b + (b.b - a.b) * part,
        a: a.a + (b.a - a.a) * part
      }
    const next = own.mark({ color: mixed ? cssColor(mixed) : before.color, at: where })
    write([...stops, next])
    setAt(next.mark)
  }
  return (
    <div className="gradient">
      <div className="kinds">
        <KindOf
          value={gradient.kind}
          choose={(kind) => (kind === 'solid' ? solid(stop.color) : put({ ...gradient, kind, round: '' }))}
        />
        {gradient.kind !== 'radial' && (
          <NumberField
            name="angle"
            label={tr('lookAngle')}
            icon="∠"
            unit="°"
            range={[-360, 360]}
            read={() => round(gradient.angle)}
            write={() => undefined}
            apply={(_, [angle]) => put({ ...gradient, angle: (angle + 360) % 360 })}
          />
        )}
        <Icon
          id="lookFlip"
          title={tr('lookFlip')}
          press={() =>
            write(stops.map((x) => ({ ...x, it: { ...x.it, at: round(100 - x.it.at) } })).reverse())
          }
        >
          <ArrowLeftRight />
        </Icon>
        <Icon
          id="lookStopDrop"
          title={tr('lookStopDrop')}
          disabled={stops.length < 3}
          press={() => remove(which)}
        >
          <Minus />
        </Icon>
      </div>
      <div
        ref={bar}
        className="stops"
        data-id="lookStops"
        title={tr('lookStopAdd')}
        style={
          {
            '--line': writeGradient({ ...gradient, kind: 'linear', angle: 90, round: '', repeat: false })
          } as React.CSSProperties
        }
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) add(e.clientX)
        }}
      >
        {stops
          .map(({ mark, it }, i) => ({ mark, i, x: it }))
          // One that is moved past another would fall out of the hand if it changed its place in the page.
          .sort((a, b) => a.mark - b.mark)
          .map(({ mark, i, x }) => (
            <button
              key={mark}
              type="button"
              className="swatch"
              role="slider"
              data-stop={i}
              aria-label={`${tr('lookStop')} ${i + 1}`}
              aria-valuenow={x.at}
              aria-pressed={mark === which}
              style={{ ...swatch(x.color), left: x.at + '%' }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId)
                held.current = mark
                setAt(mark)
              }}
              onPointerMove={(e) => {
                if (held.current === mark && e.buttons) move(mark, { at: place(e.clientX) })
              }}
              onPointerUp={() => {
                held.current = undefined
              }}
              onKeyDown={(e) => {
                const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
                if (by) {
                  e.preventDefault()
                  setAt(mark)
                  move(mark, { at: Math.max(0, Math.min(100, x.at + by * (e.shiftKey ? 10 : 1))) })
                }
                if (e.key === 'Delete' || e.key === 'Backspace') remove(mark)
              }}
            />
          ))}
      </div>
      <Mixer key={which} color={color} put={(to) => move(which, { color: cssColor(to) })} />
    </div>
  )
}
/** A color to begin with that is seen on what is there. */
export const grey = cssColor(colorOf(shadeOf({ r: 217, g: 217, b: 217, a: 1 })))
