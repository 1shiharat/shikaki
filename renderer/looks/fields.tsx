import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link2, Unlink2 } from 'lucide-react'
import type { Looked, StyleKey } from '../../core/looks/edits'
import { amount, hexOf, round, typedAmount, typedColor } from '../../core/looks/values'
import { tr } from '../i18n'

export type Set = (styles: Looked['values'], run?: number) => void
let runs = 0
export const newRun = () => ++runs

/** A number that can be typed, stepped with the arrows and pulled at its label. */
export function NumberField({
  name,
  label,
  icon,
  value,
  unit = 'px',
  by = 1,
  scale = 1,
  min,
  changed,
  disabled,
  set
}: {
  name: string
  label: string
  icon?: ReactNode
  value: string | undefined
  /** Written behind the number. Empty for plain numbers. */
  unit?: string
  by?: number
  /** How much more is shown than is written, such as 100 for percent. */
  scale?: number
  min?: number
  changed: boolean
  disabled?: boolean
  set: (value: string, run?: number) => void
}) {
  const [draft, setDraft] = useState<string>()
  const now = amount(value)
  const fine = by < 1 ? 100 : 10
  const shown = value === undefined ? '' : now === undefined ? value : String(round(now * scale, fine))
  const run = useRef(0)
  const pull = useRef<{ x: number; from: number }>(undefined)
  /** Fits what the field showed when the typing began, which may be another element than now. */
  const typed = useRef<(draft: string) => void>(undefined)
  // While the field stays the same, small steps belong together.
  const bounded = (n: number) => (min === undefined ? n : Math.max(min, n))
  const put = (n: number, run?: number) => set(round(bounded(n) / scale, 1000) + unit, run)
  function take(draft: string) {
    const text = typedAmount(draft, now === undefined ? undefined : now * scale, scale === 1 ? unit : '')
    const number = amount(text)
    if (text === undefined || draft === shown) return
    if (number !== undefined && (scale !== 1 || text === round(number, 100) + unit)) put(number)
    else set(text)
  }
  function commit() {
    if (draft === undefined) return
    setDraft(undefined)
    typed.current?.(draft)
  }
  return (
    <label className="lookNumber" data-changed={changed} data-id={'look-' + name} title={label}>
      <span
        onPointerDown={(e) => {
          if (disabled || e.button) return
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
          run.current = newRun()
          pull.current = { x: e.clientX, from: (now ?? 0) * scale }
        }}
        onPointerMove={(e) => {
          const at = pull.current
          if (!at) return
          const steps = Math.round((e.clientX - at.x) / (e.shiftKey ? 1 : 3)) * (e.shiftKey ? 10 : 1)
          put(at.from + steps * by, run.current)
        }}
        onPointerUp={() => (pull.current = undefined)}
        onPointerCancel={() => (pull.current = undefined)}
      >
        {icon ?? label}
      </span>
      <input
        value={draft ?? shown}
        placeholder={value === undefined ? tr('mixed') : ''}
        aria-label={label}
        disabled={disabled}
        spellCheck={false}
        onFocus={(e) => {
          run.current = newRun()
          e.currentTarget.select()
        }}
        onChange={(e) => {
          if (draft === undefined) typed.current = take
          setDraft(e.target.value)
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
          if (e.key === 'Escape' && draft !== undefined) {
            e.stopPropagation()
            setDraft(undefined)
          }
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
          e.preventDefault()
          const from = amount(typedAmount(draft ?? '', undefined, '')) ?? (now ?? 0) * scale
          setDraft(undefined)
          put(from + (e.key === 'ArrowUp' ? 1 : -1) * by * (e.shiftKey ? 10 : 1), run.current)
        }}
      />
    </label>
  )
}

const sides = ['top', 'right', 'bottom', 'left'] as const
/** The four sides of a box at once, or one by one. */
export function BoxField({
  box,
  looked,
  disabled,
  set
}: {
  box: 'padding' | 'margin'
  looked: Looked
  disabled: boolean
  set: Set
}) {
  const names = sides.map((x) => `${box}-${x}` as StyleKey)
  const values = names.map((x) => looked.values[x])
  const same = values.every((x) => x === values[0])
  const pick = looked.picks[0]?.id
  const [apart, setApart] = useState(!same)
  useEffect(() => setApart(!same), [pick])
  const arrows = { top: '↑', right: '→', bottom: '↓', left: '←' }
  const words = { top: tr('sideTop'), right: tr('sideRight'), bottom: tr('sideBottom'), left: tr('sideLeft') }
  const min = box === 'padding' ? 0 : undefined
  return (
    <div className="lookBox" role="group" aria-label={tr(box === 'padding' ? 'lookPadding' : 'lookMargin')}>
      <small>{tr(box === 'padding' ? 'lookPadding' : 'lookMargin')}</small>
      {apart ? (
        sides.map((side, i) => (
          <NumberField
            key={side}
            name={names[i]}
            label={`${tr(box === 'padding' ? 'lookPadding' : 'lookMargin')} ${words[side]}`}
            icon={arrows[side]}
            value={values[i]}
            changed={looked.changed.includes(names[i])}
            set={(value, run) => set({ [names[i]]: value }, run)}
            {...{ min, disabled }}
          />
        ))
      ) : (
        <NumberField
          name={box}
          label={tr(box === 'padding' ? 'lookPadding' : 'lookMargin')}
          icon="□"
          value={same ? values[0] : undefined}
          changed={names.some((x) => looked.changed.includes(x))}
          set={(value, run) => set(Object.fromEntries(names.map((x) => [x, value])), run)}
          {...{ min, disabled }}
        />
      )}
      <button
        className="iconButton"
        title={tr(apart ? 'sidesTogether' : 'sidesApart')}
        aria-pressed={apart}
        data-id={'look-' + box + '-apart'}
        onClick={() => setApart(!apart)}
      >
        {apart ? <Unlink2 /> : <Link2 />}
      </button>
    </div>
  )
}

/** One of a few, shown as marks. Choosing the one it has takes it away again where that means something. */
export function Choice<T extends string>({
  label,
  value,
  options,
  disabled,
  set
}: {
  label: string
  value: string | undefined
  options: { value: T; label: string; icon: ReactNode }[]
  disabled: boolean
  set: (value: T) => void
}) {
  return (
    <div className="segments lookChoice" role="group" aria-label={label}>
      {options.map((x) => (
        <button
          key={x.value}
          title={x.label}
          data-value={x.value}
          aria-pressed={value === x.value}
          disabled={disabled}
          onClick={() => set(x.value)}
        >
          {x.icon}
        </button>
      ))}
    </div>
  )
}

/** The color of something. Its own colors are one step away, below the fields. */
export function ColorField({
  name,
  label,
  value,
  changed,
  open,
  disabled,
  toggle,
  set
}: {
  name: StyleKey
  label: string
  value: string | undefined
  changed: boolean
  open: boolean
  disabled: boolean
  toggle: () => void
  set: (value: string) => void
}) {
  const [draft, setDraft] = useState<string>()
  const shown = value === undefined ? '' : hexOf(value)
  /** Fits what the field showed when the typing began, which may be another element than now. */
  const typed = useRef<(draft: string) => void>(undefined)
  const take = (draft: string) => {
    if (draft !== shown && draft.trim()) set(typedColor(draft))
  }
  const commit = () => {
    if (draft === undefined) return
    setDraft(undefined)
    typed.current?.(draft)
  }
  return (
    <div className="lookColor" data-changed={changed} data-id={'look-' + name} title={label}>
      <button
        className="lookSwatch"
        aria-expanded={open}
        aria-label={label}
        disabled={disabled}
        style={{ '--color': value ?? 'transparent' } as React.CSSProperties}
        onClick={toggle}
      />
      <input
        value={draft ?? shown}
        placeholder={tr('mixed')}
        aria-label={label}
        disabled={disabled}
        spellCheck={false}
        maxLength={60}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          if (draft === undefined) typed.current = take
          setDraft(e.target.value)
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
          if (e.key === 'Escape' && draft !== undefined) {
            e.stopPropagation()
            setDraft(undefined)
          }
        }}
      />
    </div>
  )
}
