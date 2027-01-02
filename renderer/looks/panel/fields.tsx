import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import { finest, held, shared, typedNumber, type Typed } from '../../../core/looks/number'
import type { Kept, Picked, StyleKey, Styles } from '../../../core/looks/edits'
import { round } from '../../../core/looks/values'
import { tr } from '../../i18n'
import { change, nextRun, send, takesBack, useDesk, useDraft } from './bridge'

export const isChanged = (picks: Picked[], keys: readonly string[]) =>
  picks.some((x) => keys.some((key) => x.was[key as StyleKey] !== undefined))
type Session = {
  picks: Picked[]
  /** What was there, what the next thing typed goes on from, and what is there by now. */
  first: Typed[]
  from: Typed[]
  now: Typed[]
  run: number
  moved: boolean
}
export type NumberProps = {
  name: string
  label: string
  /** In front of it. Pulled to the side it changes the number. */
  icon: ReactNode
  read: (x: Picked) => number | undefined
  /** What the number counts. Without it, what is said behind it. */
  unitOf?: (x: Picked) => string | undefined
  /** How many pixels one of a unit is. Without it nothing else than its own unit can be worked with. */
  worth?: (x: Picked, unit: string) => number | undefined
  write: (x: Picked, n: number, unit: string) => Styles | undefined
  /** What is remembered next to it. */
  kept?: (x: Picked, n: number) => Kept | undefined
  /** In pixels where it is a length, whatever it is written in. */
  range: readonly [number, number]
  /** What one step of the hand adds. */
  by?: number
  /** Said behind the number. */
  unit?: string
  /** Written together with the number. */
  joined?: string
  /** What may be typed behind it. */
  units?: readonly string[]
  /** Said instead of a number, where there is none. */
  empty?: string
  /** Where pulling begins without a number. */
  start?: (x: Picked) => number
  disabled?: boolean
  struck?: string
  children?: ReactNode
  /** Instead of changing styles. */
  apply?: (picks: Picked[], values: number[], run: number) => void
}
/** A number to type, to step and to pull at. Where several elements differ, each goes on from its own. */
export function NumberField(props: NumberProps) {
  const { name, label, icon, read, unitOf, write, range, unit, empty, disabled, struck } = props
  const { joined = '', units = [unit ?? 'px'] } = props
  const { picks, say } = useDesk()
  const all = picks.map(read)
  const kinds = picks.map((x) => unitOf?.(x) ?? unit ?? 'px')
  /** What they all count in, if they do. */
  const kind = shared(kinds)
  const value = kind === undefined ? undefined : shared(all)
  const mixed = all.length > 1 && value === undefined && all.some((x) => x !== undefined)
  const by = props.by ?? (/^(?:r?em|x)$/.test(kind ?? '') ? 0.1 : 1)
  const [draft, setDraft] = useState<string>()
  const [wrong, setWrong] = useState(false)
  const session = useRef<Session>(undefined)
  /** What Enter has just settled, which the page may not have answered to yet. */
  const fresh = useRef<{ ids: string; values: Typed[]; at: number }>(undefined)
  const input = useRef<HTMLInputElement>(null)
  const pull = useRef<{ x: number; sum: number; on: boolean }>(undefined)
  const ids = picks.map((x) => x.id).join()
  const begin = () => {
    if (session.current) return session.current
    const last = fresh.current
    const late = last && last.ids === ids && Date.now() - last.at < 400
    // In another unit the page answers with another number.
    const known = late && last.values.every((x, i) => x.unit === kinds[i])
    const first = known
      ? last.values
      : all.map((x, i) => ({ n: x ?? props.start?.(picks[i]) ?? 0, unit: kinds[i] }))
    return (session.current = { picks, first, from: first, now: first, run: nextRun(), moved: false })
  }
  /** Once the page has answered, what it says counts, also where a step is taken back right after. */
  const answered = (values: Typed[]) => values.every((x, i) => x.n === all[i] && x.unit === kinds[i])
  useEffect(() => {
    if (fresh.current && answered(fresh.current.values)) fresh.current = undefined
  }, [all.join()])
  const worth = (x: Picked) => (one: string) => props.worth?.(x, one)
  /** All of them or none: where one cannot be worked out, nothing changes. */
  function put(next: (x: Picked, i: number) => Typed | undefined) {
    const now = begin()
    const values = now.picks.map((x, i) => {
      const found = next(x, i)
      return found && held(found, range, props.worth?.(x, found.unit))
    })
    if (!values.every((x) => x !== undefined)) return
    now.moved = true
    now.now = values
    if (props.apply) {
      const numbers = values.map((x) => x.n)
      props.apply(now.picks, numbers, now.run)
    } else
      change(
        now.picks,
        (x, i) => write(x, values[i].n, values[i].unit),
        now.run,
        (x, i) => props.kept?.(x, values[i].n) ?? {}
      )
    return values
  }
  function settle() {
    session.current = undefined
    setDraft(undefined)
  }
  /** As it was before the field was entered. */
  function drop() {
    const now = session.current
    if (now?.moved) send({ do: 'drop', run: now.run })
    if (now) Object.assign(now, { from: now.first, now: now.first, moved: false })
    fresh.current = undefined
  }
  function back() {
    drop()
    settle()
  }
  const say1 = (n: number, one = '') => round(n, finest(one)) + joined
  const shown = value === undefined ? '' : say1(value, kind)
  useLayoutEffect(() => {
    // The next number is typed over the one there, also over one that only came after the field was entered.
    if (draft === undefined && document.activeElement === input.current) input.current?.select()
  }, [shown])
  const reading = (text: string, sure?: boolean) => {
    const { from } = begin()
    return (x: Picked, i: number) =>
      typedNumber(text, { now: from[i], units, plain: kind ?? 'px', worth: sure ? () => 1 : worth(x) })
  }
  function type(text: string) {
    setDraft(text)
    setWrong(false)
    // Half of a number that is being deleted was never meant.
    if (!text.trim()) return drop()
    put(reading(text))
  }
  /** Whether what was written last stays. */
  function commit() {
    if (draft === undefined) {
      settle()
      return true
    }
    if (!draft.trim()) {
      back()
      return false
    }
    const now = begin()
    const bad = (sure?: boolean) => !now.picks.every(reading(draft, sure))
    if (draft !== shown && bad()) {
      if (!bad(true)) say(tr('lookCannot'))
      setWrong(true)
      setTimeout(() => setWrong(false), 900)
      back()
      return false
    }
    settle()
    return true
  }
  useDraft(draft !== undefined, () => void commit())
  const pace = (e: { shiftKey: boolean; altKey: boolean }) => by * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1)
  /** As many of their own unit further, or as many pixels where they do not share one. */
  const further = (from: Typed[], amount: number) => (x: Picked, i: number) => {
    const { n, unit } = from[i]
    if (kind !== undefined || unit === 'px') return { n: n + amount, unit }
    const one = props.worth?.(x, unit)
    return one ? { n: n + amount / one, unit } : undefined
  }
  // A step goes on from the one before, also where what the page shows has not come back yet.
  function step(amount: number) {
    const now = begin()
    const values = put(further(now.now, amount))
    if (!values) return say(tr('lookCannot'))
    now.from = values
    const [one] = values
    const same = values.every((x) => x.n === one.n && x.unit === one.unit)
    setDraft(same ? say1(one.n, one.unit) : undefined)
  }
  useEffect(() => {
    // Something else is picked. What was typed is with the one before already, and no part of this one.
    if (!pull.current) settle()
  }, [ids])
  /** A share of something is not taken for pixels. Where there is more in the field, that says it. */
  const behind = unit ?? (joined || props.children || kind === 'px' ? '' : (kind ?? ''))
  const changed = isChanged(picks, Object.keys(picks[0] ? (write(picks[0], 1, kinds[0]) ?? {}) : {}))
  return (
    <div
      className="field number"
      data-id={'look-' + name}
      data-changed={changed}
      data-wrong={wrong}
      data-struck={!!struck}
      data-disabled={disabled}
      title={struck ? `${label} — ${struck}` : label}
    >
      <span
        className="grip"
        aria-hidden
        onPointerDown={(e) => {
          if (e.button !== 0 || disabled) return
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
          settle()
          pull.current = { x: e.screenX, sum: 0, on: false }
        }}
        onPointerMove={(e) => {
          const at = pull.current
          if (!at) return
          const dx = Math.round(e.screenX - at.x)
          if (!dx || (!at.on && Math.abs(dx) < 2)) return
          at.on = true
          at.x += dx
          at.sum += dx * pace(e)
          if (!put(further(begin().from, at.sum))) say(tr('lookCannot'))
        }}
        onPointerUp={() => {
          const at = pull.current
          pull.current = undefined
          if (at?.on) return settle()
          input.current?.focus()
          input.current?.select()
        }}
        onPointerCancel={() => {
          pull.current = undefined
          back()
        }}
      >
        {icon}
      </span>
      <input
        ref={input}
        role="spinbutton"
        inputMode="decimal"
        autoComplete="off"
        spellCheck={false}
        aria-label={label}
        aria-valuenow={value}
        aria-valuetext={mixed ? tr('mixed') : value === undefined ? empty : shown + behind}
        aria-valuemin={range[0]}
        aria-valuemax={range[1]}
        aria-invalid={wrong || undefined}
        disabled={disabled}
        value={draft ?? shown}
        placeholder={mixed ? tr('mixed') : empty}
        onFocus={(e) => {
          session.current = undefined
          e.target.select()
        }}
        onChange={(e) => type(e.target.value)}
        onBlur={() => {
          commit()
          fresh.current = undefined
        }}
        onKeyDown={(e) => {
          if (takesBack(e, draft, back)) return
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            step(e.key === 'ArrowUp' ? pace(e) : -pace(e))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            const last = session.current
            const values = last?.moved ? last.now : undefined
            const late = values && !answered(values)
            fresh.current = commit() && late ? { ids, values, at: Date.now() } : undefined
            requestAnimationFrame(() => {
              // Selecting also takes the focus, which may be in the next field by now.
              if (document.activeElement === input.current) input.current?.select()
            })
          } else if (e.key === 'Escape') {
            e.stopPropagation()
            e.preventDefault()
            back()
            input.current?.blur()
          }
        }}
      />
      {behind && !mixed && value !== undefined && <i className="unit">{behind}</i>}
      {props.children}
    </div>
  )
}

export function Icon({
  id,
  title,
  on,
  changed,
  disabled,
  press,
  children
}: {
  id?: string
  title: string
  on?: boolean
  changed?: boolean
  disabled?: boolean
  press: (e: React.MouseEvent<HTMLButtonElement>) => void
  children: ReactNode
}) {
  return (
    <button
      type="button"
      className="icon"
      data-id={id}
      data-changed={changed}
      title={title}
      aria-label={title}
      aria-pressed={on}
      disabled={disabled}
      onClick={press}
    >
      {children}
    </button>
  )
}
/** Some of a few, side by side. */
export function Choice({
  label,
  list,
  changed
}: {
  label: string
  changed?: boolean
  list: (
    | {
        id: string
        title: string
        icon: ReactNode
        on?: boolean
        disabled?: boolean
        press: () => void
      }
    | '|'
  )[]
}) {
  return (
    <div className="choice" role="group" aria-label={label} data-changed={changed}>
      {list.map((x, i) =>
        x === '|' ? (
          <i key={i} className="rule" />
        ) : (
          <button
            key={x.id}
            type="button"
            data-id={x.id}
            title={x.title}
            aria-label={x.title}
            aria-pressed={x.on}
            disabled={x.disabled}
            onClick={x.press}
          >
            {x.icon}
          </button>
        )
      )}
    </div>
  )
}
export function Select({
  name,
  label,
  value,
  options,
  choose,
  icon,
  changed
}: {
  name: string
  label: string
  /** Nothing where several differ. */
  value: string | undefined
  options: readonly (readonly [string, string])[]
  choose: (value: string) => void
  icon?: ReactNode
  changed?: boolean
}) {
  const known = value === undefined || options.some(([x]) => x === value)
  return (
    <label className="field select" title={label} data-changed={changed}>
      {icon && <span className="grip still">{icon}</span>}
      <select
        data-id={'look-' + name}
        aria-label={label}
        value={value ?? ''}
        onChange={(e) => e.target.value && choose(e.target.value)}
      >
        {value === undefined && <option value="">{tr('mixed')}</option>}
        {!known && <option value={value}>{value}</option>}
        {options.map(([x, text]) => (
          <option key={x} value={x}>
            {text}
          </option>
        ))}
      </select>
      <ChevronDown />
    </label>
  )
}
/** Nine places, and where something stands or is held. */
export function Nine({
  label,
  at,
  choose,
  twice,
  mark,
  name
}: {
  name: string
  label: string
  /** From 0 to 2, across and down. */
  at: { x: number; y: number } | undefined
  choose: (x: number, y: number, run?: number) => void
  twice?: (run: number) => void
  mark?: ReactNode
}) {
  /** What a second press would do, as it was before the first one, and together with it one step. */
  const pressed = useRef<() => void>(undefined)
  const names = ['lookTop', 'lookMiddle', 'lookBottom']
  const sides = ['alignLeft', 'alignCenter', 'alignRight']
  return (
    <div
      className="nine"
      role="group"
      aria-label={label}
      data-id={'look-' + name}
      onDoubleClick={() => pressed.current?.()}
      onKeyDown={(e) => {
        const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
        if (!step) return
        e.preventDefault()
        const held = (n: number) => Math.max(0, Math.min(2, n))
        const x = held((at?.x ?? 1) + step[0])
        const y = held((at?.y ?? 1) + step[1])
        choose(x, y)
        e.currentTarget.querySelectorAll('button')[y * 3 + x]?.focus()
      }}
    >
      {[0, 1, 2].flatMap((y) =>
        [0, 1, 2].map((x) => {
          const on = at?.x === x && at.y === y
          const title = `${tr(names[y])} ${tr(sides[x])}`
          return (
            <button
              key={x + '-' + y}
              type="button"
              data-at={`${x}-${y}`}
              tabIndex={on || (!at && x === 1 && y === 1) ? 0 : -1}
              aria-label={title}
              aria-pressed={on}
              onClick={(e) => {
                if (twice && e.detail > 1) return
                const run = nextRun()
                pressed.current = () => twice?.(run)
                choose(x, y, run)
              }}
            >
              {on && mark ? mark : <i />}
            </button>
          )
        })
      )}
    </div>
  )
}
export const Row = ({ children, tail }: { children: ReactNode; tail?: ReactNode }) => (
  <div className="row">
    <div className="cells">{children}</div>
    {tail}
  </div>
)
/** One part of the panel, which closes when its name is pressed. */
export function Section({
  name,
  title,
  tools,
  children,
  folded,
  fold
}: {
  name: string
  title: string
  tools?: ReactNode
  children?: ReactNode
  folded: boolean
  fold: () => void
}) {
  const id = useId()
  return (
    <section className="part" data-part={name} data-folded={folded}>
      <header>
        <button
          type="button"
          aria-expanded={!folded}
          aria-controls={id}
          onClick={fold}
          data-id={'lookFold-' + name}
        >
          {title}
          <ChevronDown />
        </button>
        {tools}
      </header>
      {!folded && children && (
        <div id={id} className="body">
          {children}
        </div>
      )}
    </section>
  )
}
