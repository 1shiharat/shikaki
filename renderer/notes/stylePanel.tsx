import { useEffect, useRef, useState } from 'react'
import { Redo2, RotateCcw, Undo2 } from 'lucide-react'
import { hexOf } from '../../core/looks/values'
import { colors, numbers, rooms, sides, solid, stepped, typedStyle } from '../../core/notes/styles'
import type { StyleName, Styles } from '../../core/notes/shape'
import { tr } from '../i18n'
import { keyLabel } from '../shell/tooltip'
import type { DraftNow } from './draft'

const names = {
  'font-size': 'lookSize',
  'font-weight': 'lookWeight',
  'line-height': 'lookLine',
  opacity: 'lookOpacity',
  'border-radius': 'lookCorner',
  'border-width': 'lookEdgeWidth',
  gap: 'lookGap',
  color: 'lookColor',
  'background-color': 'lookGround',
  'border-color': 'lookEdgeColor'
} as const
const sideNames = { top: 'noteTop', right: 'noteRight', bottom: 'noteBottom', left: 'noteLeft' } as const
/** So far the pointer moves for one step. */
const perStep = 3

/** Tries out another look right on the page. What was changed goes into the note. */
export function StylePanel({
  draft,
  looks,
  refused,
  compare
}: {
  draft: DraftNow
  looks: { values: Styles; colors: string[] }
  refused: StyleName[]
  compare: (on: boolean) => void
}) {
  const styles = draft.open?.styles ?? {}
  const before = draft.open?.before ?? {}
  const [even, setEven] = useState(false)
  const [last, setLast] = useState<(typeof colors)[number]>('color')
  const valueOf = (name: StyleName) => styles[name] ?? before[name] ?? ''
  function set(wanted: Partial<Record<StyleName, string | undefined>>, key: string) {
    const next = { ...styles }
    for (const [name, value] of Object.entries(wanted) as [StyleName, string | undefined][])
      if (value === undefined || value === before[name]) delete next[name]
      else next[name] = value
    draft.change({ styles: next }, key)
  }
  const field = (name: StyleName) => ({
    name,
    value: valueOf(name),
    wrong: refused.includes(name),
    changed: name in styles,
    set: (value: string | undefined) => {
      const room = rooms.find((x) => name.startsWith(x + '-'))
      if (!room || !even) return set({ [name]: value }, name)
      set(Object.fromEntries(sides.map((side) => [`${room}-${side}`, value])), room)
    }
  })
  const count = Object.keys(styles).length
  return (
    <div className="noteStyles">
      <div className="noteStyleHead">
        <strong>
          {tr('noteStyles')}
          {count > 0 && ` (${count})`}
        </strong>
        <button
          type="button"
          className="noteText"
          data-id="note-compare"
          disabled={!count}
          title={tr('noteCompareHelp')}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            compare(true)
          }}
          onPointerUp={() => compare(false)}
          onPointerCancel={() => compare(false)}
          onKeyDown={(e) => [' ', 'Enter'].includes(e.key) && compare(true)}
          onKeyUp={() => compare(false)}
          onBlur={() => compare(false)}
        >
          {tr('noteCompare')}
        </button>
        <button
          type="button"
          className="noteIcon"
          title={`${tr('undoStep')} (${keyLabel('z')})`}
          disabled={!draft.canUndo}
          onClick={draft.undo}
        >
          <Undo2 />
        </button>
        <button
          type="button"
          className="noteIcon"
          title={`${tr('redoStep')} (${keyLabel('z', true)})`}
          disabled={!draft.canRedo}
          onClick={draft.redo}
        >
          <Redo2 />
        </button>
      </div>
      {numbers.map((name) => (
        <Row key={name} label={tr(names[name])} {...field(name)} scrubs>
          <Field label={tr(names[name])} {...field(name)} />
        </Row>
      ))}
      {colors.map((name) => (
        <Row key={name} label={tr(names[name])} {...field(name)}>
          <input
            type="color"
            aria-label={tr(names[name]) + ' · ' + tr('lookOther')}
            value={solid(valueOf(name))}
            onChange={(e) => field(name).set(e.target.value)}
            onFocus={() => setLast(name)}
          />
          <Field label={tr(names[name])} {...field(name)} near={() => setLast(name)} />
        </Row>
      ))}
      {looks.colors.length > 0 && (
        <div className="noteColors">
          <span>{tr('lookPalette')}</span>
          {looks.colors.map((color) => (
            <button
              key={color}
              type="button"
              title={color}
              style={{ background: color }}
              onClick={() => field(last).set(color)}
            />
          ))}
        </div>
      )}
      <div className="noteRooms">
        <div className="noteRoomHead">
          <span>{tr('noteSpace')}</span>
          <button
            type="button"
            className="noteText"
            data-id="note-even"
            aria-pressed={even}
            onClick={() => setEven(!even)}
          >
            {tr('noteEven')}
          </button>
        </div>
        <Room name="margin" field={field}>
          <Room name="padding" field={field}>
            <span className="noteCore">{tr('noteElement')}</span>
          </Room>
        </Room>
      </div>
    </div>
  )
}
type FieldProps = {
  name: StyleName
  value: string
  wrong: boolean
  changed: boolean
  set: (value: string | undefined) => void
}
function Room({
  name,
  field,
  children
}: {
  name: (typeof rooms)[number]
  field: (name: StyleName) => FieldProps
  children: React.ReactNode
}) {
  const word = tr(name === 'margin' ? 'lookMargin' : 'lookPadding')
  return (
    <div className="noteRoom" data-room={name}>
      <span className="noteRoomName">{word}</span>
      {sides.map((side) => (
        <div key={side} data-side={side}>
          <Field label={`${word} ${tr(sideNames[side])}`} {...field(`${name}-${side}`)} />
        </div>
      ))}
      <div className="noteWithin">{children}</div>
    </div>
  )
}
function Row({
  label,
  name,
  value,
  changed,
  set,
  scrubs,
  children
}: FieldProps & { label: string; scrubs?: boolean; children: React.ReactNode }) {
  const from = useRef<{ x: number; value: string }>(undefined)
  return (
    <>
      <span
        className="noteStyleName"
        data-scrubs={scrubs}
        onPointerDown={(e) => {
          if (!scrubs || e.button) return
          from.current = { x: e.clientX, value }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          const at = from.current
          const by = at && Math.trunc((e.clientX - at.x) / perStep)
          if (by) set(stepped(name, at.value, by))
        }}
        onPointerUp={() => {
          from.current = undefined
        }}
      >
        {label}
      </span>
      <div className="noteField">
        {children}
        {changed && (
          <button type="button" className="noteReset" title={tr('noteReset')} onClick={() => set(undefined)}>
            <RotateCcw />
          </button>
        )}
      </div>
    </>
  )
}
function Field({ label, name, value, wrong, set, near }: FieldProps & { label: string; near?: () => void }) {
  const shown = /color/.test(name) ? hexOf(value) : value
  const [text, setText] = useState(shown)
  const [bad, setBad] = useState(false)
  const writing = useRef(false)
  useEffect(() => {
    if (!writing.current) setText(shown)
  }, [shown])
  function write(typed: string) {
    setText(typed)
    if (!typed.trim()) return setBad(false)
    const next = typedStyle(name, typed, value)
    const fine = next !== undefined && CSS.supports(name, next)
    setBad(!fine)
    if (fine) set(next)
  }
  return (
    <input
      className="noteValue"
      aria-label={label}
      aria-invalid={bad || wrong || undefined}
      spellCheck={false}
      data-style={name}
      value={text}
      onFocus={(e) => {
        writing.current = true
        near?.()
        e.target.select()
      }}
      onBlur={() => {
        writing.current = false
        setBad(false)
        setText(shown)
      }}
      onChange={(e) => write(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) return e.preventDefault()
        if (/color/.test(name) || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return
        e.preventDefault()
        const next = stepped(name, value, e.key === 'ArrowUp' ? 1 : -1, e.shiftKey)
        setText(next)
        setBad(false)
        set(next)
      }}
    />
  )
}
