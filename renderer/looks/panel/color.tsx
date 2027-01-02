import { useEffect, useRef, useState } from 'react'
import { Eye, EyeOff, Minus, Pipette } from 'lucide-react'
import {
  colorForms,
  colorOf,
  cssColor,
  fromParts,
  partsOf,
  readColor,
  shadeOf,
  typedColor,
  writeColor,
  type Color,
  type ColorForm,
  type Shade
} from '../../../core/looks/color'
import { shared, typedNumber } from '../../../core/looks/number'
import type { Kept, Picked, StyleKey, Styles } from '../../../core/looks/edits'
import { round } from '../../../core/looks/values'
import { tr } from '../../i18n'
import { change, nextRun, send, takesBack, useDesk, useDraft } from './bridge'
import { Icon, isChanged, NumberField } from './fields'

const black: Color = { r: 0, g: 0, b: 0, a: 1 }
let pen: CanvasRenderingContext2D | null | undefined
/** Forms that only a browser can read are drawn and looked at. */
export function toColor(value: string | undefined): Color | undefined {
  if (!value) return
  const known = readColor(value)
  if (known || !CSS.supports('color', value) || /var\(|currentcolor/i.test(value)) return known
  pen ??= document.createElement('canvas').getContext('2d', { willReadFrequently: true })
  if (!pen) return
  pen.clearRect(0, 0, 1, 1)
  pen.fillStyle = value
  pen.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data
  return { r, g, b, a: a / 255 }
}
const digits = (color: Color) =>
  writeColor({ ...color, a: 1 })
    .slice(1)
    .toUpperCase()
/** What lies behind shows through the right half only, so that a color can also be known by itself. */
export const swatch = (value: string | undefined) => {
  const color = toColor(value) ?? { ...black, a: 0 }
  return { '--full': writeColor({ ...color, a: 1 }), '--color': cssColor(color) } as React.CSSProperties
}
/** Takes what was typed as a color, and shows when it is none. */
function Digits({
  value,
  label,
  set,
  id
}: {
  id: string
  value: string
  label: string
  set: (x: Color) => void
}) {
  const [draft, setDraft] = useState<string>()
  const [wrong, setWrong] = useState(false)
  function commit() {
    if (draft === undefined || draft === value) return setDraft(undefined)
    const color = toColor(typedColor(draft))
    setDraft(undefined)
    if (color) return set(color)
    setWrong(true)
    setTimeout(() => setWrong(false), 900)
  }
  useDraft(draft !== undefined, commit)
  return (
    <input
      data-id={id}
      value={draft ?? value}
      placeholder={tr('mixed')}
      aria-label={label}
      aria-invalid={wrong || undefined}
      spellCheck={false}
      autoComplete="off"
      onFocus={(e) => e.target.select()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (takesBack(e, draft, () => setDraft(undefined))) return
        if (e.key === 'Enter') {
          commit()
          e.currentTarget.select()
        }
        if (e.key === 'Escape' && draft !== undefined) {
          e.stopPropagation()
          setDraft(undefined)
        }
      }}
    />
  )
}
/** What a color changes, and what is remembered next to it. */
export type Painted = { styles: Styles; kept?: Kept }
export type PaintProps = {
  name: string
  /** Stays with one of several, whose names go by their places. */
  mark?: number
  label: string
  icon?: React.ReactNode
  keys: readonly StyleKey[]
  read: (x: Picked) => string | undefined
  write: (x: Picked, color: string) => Painted
  off?: boolean
  hide?: () => void
  remove?: () => void
  /** What else can be chosen in the window for the color. */
  above?: (close: () => void) => React.ReactNode
}
/** For what is picked now, whatever it was like when the window for the color opened. */
const paint = (picks: Picked[], set: (x: Picked) => Painted, run?: number) => {
  const all = picks.map(set)
  change(
    picks,
    (_, i) => all[i].styles,
    run,
    (_, i) => all[i].kept ?? {}
  )
}
/** A color: how it looks, its digits, and how much of it covers what is behind. */
export function Paint({ name, mark, label, icon, keys, read, write, off, hide, remove, above }: PaintProps) {
  const { picks, open, popped } = useDesk()
  const all = picks.map(read)
  const value = shared(all)
  const color = toColor(value)
  const id = 'paint-' + (mark === undefined ? name : 'mark-' + mark)
  const covering = (x: Picked, n: number) =>
    write(x, cssColor({ ...(toColor(read(x)) ?? black), a: n / 100 }))
  return (
    <div className="paint" data-off={off} data-id={'look-' + name}>
      <div className="field color" data-changed={isChanged(picks, keys)} title={label}>
        {icon && <span className="grip still">{icon}</span>}
        <button
          type="button"
          className="swatch"
          style={swatch(value)}
          data-id={'lookSwatch-' + name}
          aria-label={`${label}: ${tr('lookPickColor')}`}
          aria-expanded={popped === id}
          onClick={(e) => {
            const run = nextRun()
            open(
              popped === id
                ? undefined
                : {
                    id,
                    title: label,
                    from: e.currentTarget.getBoundingClientRect().top,
                    undo: () => send({ do: 'drop', run }),
                    body: (close) => (
                      <>
                        {above?.(close)}
                        <Live {...{ read, write, run, close }} />
                      </>
                    )
                  }
            )
          }}
        />
        <Digits
          id={'lookHex-' + name}
          value={color ? digits(color) : value === undefined ? '' : value}
          label={label}
          set={(x) => paint(picks, (one) => write(one, cssColor({ ...x, a: x.a < 1 ? x.a : color?.a || 1 })))}
        />
      </div>
      <NumberField
        name={name + '-alpha'}
        label={`${label}: ${tr('lookOpacity')}`}
        icon={null}
        unit="%"
        range={[0, 100]}
        read={(x) => {
          const a = toColor(read(x))?.a
          return a === undefined ? undefined : Math.round(a * 100)
        }}
        write={(x, n) => covering(x, n).styles}
        kept={(x, n) => covering(x, n).kept}
      />
      {hide && (
        <Icon id={'lookHide-' + name} title={tr(off ? 'lookShowIt' : 'lookHideIt')} on={off} press={hide}>
          {off ? <EyeOff /> : <Eye />}
        </Icon>
      )}
      {hide && !remove && <i className="icon" />}
      {remove && (
        <Icon id={'lookDrop-' + name} title={tr('lookTakeAway')} press={remove}>
          <Minus />
        </Icon>
      )}
    </div>
  )
}
/** Closes a window once what it was opened for is gone. It may still be on its way when it opens. */
export function useGone(there: boolean, close: () => void) {
  const seen = useRef(false)
  useEffect(() => {
    if (there) seen.current = true
    else if (seen.current) close()
  }, [there])
}
/** The color as it is now, also after a step was taken back or something next to it was changed. */
function Live({
  read,
  write,
  run,
  close
}: Pick<PaintProps, 'read' | 'write'> & { run: number; close: () => void }) {
  const { picks } = useDesk()
  const value = picks[0] && read(picks[0])
  useGone(value !== undefined, close)
  return (
    <Mixer color={toColor(value) ?? black} put={(to) => paint(picks, (x) => write(x, cssColor(to)), run)} />
  )
}
const near = (a: Color, b: Color) =>
  Math.abs(a.r - b.r) < 1.01 && Math.abs(a.g - b.g) < 1.01 && Math.abs(a.b - b.b) < 1.01
type Dropper = { open: () => Promise<{ sRGBHex: string }> }
type Droppers = { EyeDropper?: new () => Dropper }
/** A plane of shades, all hues, how much covers, and the numbers of it. */
export function Mixer({ color, put }: { color: Color; put: (to: Color) => void }) {
  const { state, say } = useDesk()
  const [form, setForm] = useState<ColorForm>('HEX')
  // Grey has no hue and black no strength, so what the hand had chosen is kept here.
  const [shade, setShade] = useState<Shade>(() => shadeOf(color))
  const own = useRef(color)
  useEffect(() => {
    if (!near(own.current, color)) setShade((old) => shadeOf(color, old))
    own.current = color
  }, [color.r, color.g, color.b])
  function mix(next: Shade, a = color.a) {
    setShade(next)
    own.current = colorOf(next, a)
    put(own.current)
  }
  const set = (to: Color) => {
    setShade((old) => shadeOf(to, old))
    own.current = to
    put(to)
  }
  const held = (n: number) => Math.max(0, Math.min(1, n))
  const drag =
    (move: (x: number, y: number) => void) =>
    (e: React.PointerEvent<HTMLElement>): void => {
      if (e.type === 'pointerdown') {
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        e.currentTarget.focus()
      } else if (!e.buttons) return
      const box = e.currentTarget.getBoundingClientRect()
      move(held((e.clientX - box.x) / box.width), held((e.clientY - box.y) / box.height))
    }
  const area = drag((s, y) => mix({ ...shade, s, v: 1 - y }))
  const hue = drag((x) => mix({ ...shade, h: Math.min(359.9, x * 360) }))
  const alpha = drag((a) => mix(shade, round(a, 100)))
  const steps = (e: React.KeyboardEvent) => {
    const by = e.shiftKey ? 10 : 1
    return {
      x: e.key === 'ArrowRight' ? by : e.key === 'ArrowLeft' ? -by : 0,
      y: { ArrowUp: by, ArrowDown: -by, PageUp: 10, PageDown: -10 }[e.key] ?? 0
    }
  }
  const pure = writeColor(colorOf({ h: shade.h, s: 1, v: 1 }))
  const latest = useRef({ color, set })
  latest.current = { color, set }
  /** Asked in the window that was pressed in, as the browser wants it. */
  async function drop(e: React.MouseEvent) {
    const from = e.currentTarget.ownerDocument.defaultView as Droppers | null
    try {
      const { sRGBHex } = await new from!.EyeDropper!().open()
      const { color, set } = latest.current
      set({ ...(toColor(sRGBHex) ?? color), a: color.a || 1 })
    } catch (error) {
      // Whoever presses Escape knows that nothing was taken.
      if ((error as Error).name !== 'AbortError') say(tr('lookDropperFailed'))
    }
  }
  return (
    <div className="mixer">
      <div
        className="area"
        role="slider"
        tabIndex={0}
        data-id="lookArea"
        aria-label={tr('lookShade')}
        aria-valuenow={Math.round(shade.s * 100)}
        aria-valuetext={`S ${Math.round(shade.s * 100)}%, B ${Math.round(shade.v * 100)}%`}
        style={{ background: `linear-gradient(#0000, #000), linear-gradient(90deg, #fff, #fff0), ${pure}` }}
        onPointerDown={area}
        onPointerMove={area}
        onKeyDown={(e) => {
          const { x, y } = steps(e)
          if (!x && !y) return
          e.preventDefault()
          mix({ ...shade, s: held(shade.s + x / 100), v: held(shade.v + y / 100) })
        }}
      >
        <i
          style={{
            left: shade.s * 100 + '%',
            top: (1 - shade.v) * 100 + '%',
            background: writeColor({ ...color, a: 1 })
          }}
        />
      </div>
      <div className="slides">
        {'EyeDropper' in window && (
          <Icon id="lookDropper" title={tr('lookDropper')} press={(e) => void drop(e)}>
            <Pipette />
          </Icon>
        )}
        <div>
          <div
            className="slide hue"
            role="slider"
            tabIndex={0}
            data-id="lookHue"
            aria-label={tr('lookHue')}
            aria-valuemin={0}
            aria-valuemax={360}
            aria-valuenow={Math.round(shade.h)}
            onPointerDown={hue}
            onPointerMove={hue}
            onKeyDown={(e) => {
              const by = steps(e)
              if (!by.x && !by.y) return
              e.preventDefault()
              mix({ ...shade, h: (shade.h + by.x + by.y + 360) % 360 })
            }}
          >
            <i style={{ left: (shade.h / 360) * 100 + '%', background: pure }} />
          </div>
          <div
            className="slide alpha"
            role="slider"
            tabIndex={0}
            data-id="lookAlpha"
            aria-label={tr('lookOpacity')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(color.a * 100)}
            style={swatch(writeColor({ ...color, a: 1 }))}
            onPointerDown={alpha}
            onPointerMove={alpha}
            onKeyDown={(e) => {
              const by = steps(e)
              if (!by.x && !by.y) return
              e.preventDefault()
              mix(shade, held(round(color.a + (by.x + by.y) / 100, 100)))
            }}
          >
            <i style={{ left: color.a * 100 + '%', background: writeColor({ ...color, a: 1 }) }} />
          </div>
        </div>
      </div>
      <div className="forms">
        <select
          data-id="lookForm"
          aria-label={tr('lookForm')}
          value={form}
          onChange={(e) => setForm(e.target.value as ColorForm)}
        >
          {colorForms.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <div className="field">
          {form === 'HEX' ? (
            <Digits
              id="lookHex"
              value={digits(color)}
              label="HEX"
              set={(x) => set({ ...x, a: x.a < 1 ? x.a : color.a || 1 })}
            />
          ) : (
            [...form].map((letter, i) => (
              <Part
                key={letter}
                label={letter}
                value={partsOf(color, shade, form)[i]}
                most={form === 'RGB' ? 255 : i ? 100 : 360}
                set={(n) => {
                  const all = partsOf(color, shade, form)
                  all[i] = n
                  const next = fromParts(all, form, color.a)
                  setShade((old) => ({ ...shadeOf(next, old), ...(form !== 'RGB' && !i && { h: n % 360 }) }))
                  own.current = next
                  put(next)
                }}
              />
            ))
          )}
          <Part
            label={tr('lookOpacity')}
            unit="%"
            value={Math.round(color.a * 100)}
            most={100}
            set={(n) => mix(shade, n / 100)}
          />
        </div>
      </div>
      {state.colors.length > 0 && (
        <div className="palette" role="group" aria-label={tr('lookPalette')}>
          <small className="name">{tr('lookPalette')}</small>
          {state.colors.map((x) => (
            <button
              key={x}
              type="button"
              className="swatch"
              style={swatch(x)}
              title={x.toUpperCase()}
              aria-label={x}
              aria-pressed={x === writeColor(color)}
              onClick={() => set({ ...toColor(x)!, a: color.a || 1 })}
            />
          ))}
        </div>
      )}
    </div>
  )
}
/** One number of a color. */
function Part({
  label,
  value,
  most,
  unit,
  set
}: {
  label: string
  value: number
  most: number
  unit?: string
  set: (n: number) => void
}) {
  const [draft, setDraft] = useState<string>()
  const put = (n: number) => set(Math.max(0, Math.min(most, Math.round(n))))
  const typed = () =>
    draft === undefined
      ? undefined
      : typedNumber(draft, { now: { n: value, unit: '' }, units: ['%', '°'], plain: '' })?.n
  function commit() {
    const n = typed()
    setDraft(undefined)
    if (n !== undefined && n !== value) put(n)
  }
  useDraft(draft !== undefined, commit)
  return (
    <span className="piece">
      <input
        role="spinbutton"
        aria-label={label}
        title={label}
        aria-valuenow={value}
        value={draft ?? value}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (takesBack(e, draft, () => setDraft(undefined))) return
          const by = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0
          if (by) {
            e.preventDefault()
            setDraft(undefined)
            // It goes on from what is typed there, like every other number.
            put((typed() ?? value) + by * (e.shiftKey ? 10 : 1))
          }
          if (e.key === 'Enter') commit()
          if (e.key === 'Escape' && draft !== undefined) {
            e.stopPropagation()
            setDraft(undefined)
          }
        }}
      />
      {unit && <i className="unit">{unit}</i>}
    </span>
  )
}
