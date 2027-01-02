import { useRef, useState } from 'react'
import {
  ALargeSmall,
  CaseUpper,
  Check,
  ChevronDown,
  Italic,
  Search,
  Strikethrough,
  TextAlignCenter,
  TextAlignEnd,
  TextAlignJustify,
  TextAlignStart,
  Type as Letter,
  Underline
} from 'lucide-react'
import type { Picked, StyleKey } from '../../../core/looks/edits'
import { shared } from '../../../core/looks/number'
import { worthOf } from '../../../core/looks/units'
import { amount, parts, round } from '../../../core/looks/values'
import { tr } from '../../i18n'
import { change, useDesk } from './bridge'
import { Choice, isChanged, NumberField, Row, Select } from './fields'

export const typeKeys: readonly StyleKey[] = [
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'line-height',
  'letter-spacing',
  'text-align',
  'text-decoration-line',
  'text-transform'
]
const weights = [
  'Thin',
  'Extra Light',
  'Light',
  'Regular',
  'Medium',
  'Semi Bold',
  'Bold',
  'Extra Bold',
  'Black'
].map((x, i) => [String((i + 1) * 100), `${x} ${(i + 1) * 100}`] as const)
/** Typefaces that come with the systems people read on. */
const usual = [
  'system-ui',
  'Hiragino Sans',
  'Hiragino Mincho ProN',
  'Yu Gothic',
  'Yu Mincho',
  'Meiryo',
  'Noto Sans JP',
  'Noto Serif JP',
  'Arial',
  'Helvetica Neue',
  'Georgia',
  'Times New Roman',
  'Verdana',
  'Courier New',
  'sans-serif',
  'serif',
  'monospace'
]
const plain = (name: string | undefined) => (name ?? '').replace(/^["']|["']$/g, '')
const familyOf = (x: Picked) => plain(parts(x.values['font-family'] ?? '', ',')[0])
/** What stands behind the first one goes on helping out. */
function family(x: Picked, name: string) {
  const said = /^(?:system-ui|ui-[a-z-]+|sans-serif|serif|monospace)$/.test(name) ? name : `"${name}"`
  const rest = parts(x.values['font-family'] ?? '', ',').filter((y) => plain(y) !== name)
  const generic = rest.filter((y, i) => i > 0 || /^(?:system-ui|sans-serif|serif|monospace)$/.test(y))
  return [said, ...generic].join(', ')
}
const lines = (x: Picked) => parts(x.values['text-decoration-line'] ?? '', ' ').filter((y) => y !== 'none')

export function Type() {
  const { picks, state } = useDesk()
  const style = (key: StyleKey, on: string, off: string) => {
    const all = picks.every((x) => x.values[key] === on)
    return { on: all, press: () => change(picks, () => ({ [key]: all ? off : on })) }
  }
  const line = (name: string) => {
    const all = picks.every((x) => lines(x).includes(name))
    return {
      on: all,
      press: () =>
        change(picks, (x) => {
          const rest = lines(x).filter((y) => y !== name)
          return { 'text-decoration-line': [...rest, ...(all ? [] : [name])].join(' ') || 'none' }
        })
    }
  }
  const aligned = (x: Picked) =>
    ({ start: 'left', end: 'right', '-webkit-auto': 'left' })[x.values['text-align'] ?? ''] ??
    x.values['text-align']
  const align = shared(picks.map(aligned))
  const auto = picks.every((x) => x.values['line-height'] === 'normal')
  return (
    <>
      <Family />
      <Row>
        <Select
          name="font-weight"
          label={tr('lookWeight')}
          value={shared(picks.map((x) => x.values['font-weight']))}
          changed={isChanged(picks, ['font-weight'])}
          options={weights}
          choose={(weight) => change(picks, () => ({ 'font-weight': weight }))}
        />
        <NumberField
          name="font-size"
          label={tr('lookSize')}
          icon={<Letter />}
          range={[1, 1024]}
          units={['px', 'rem', 'em', '%']}
          read={(x) => amount(x.values['font-size'])}
          worth={(x, unit) => worthOf(x, 'font-size', unit, state.view)}
          write={(_, n, unit) => ({ 'font-size': n + unit })}
        />
      </Row>
      <Row>
        <NumberField
          name="line-height"
          label={tr('lookLine')}
          icon={<LineHeight />}
          range={[0, 2048]}
          by={0.5}
          units={['px', '%', 'em', 'rem', 'x']}
          read={(x) => amount(x.values['line-height'])}
          start={(x) => Math.round((amount(x.values['font-size']) ?? 16) * 1.2)}
          worth={(x, unit) => worthOf(x, 'line-height', unit, state.view)}
          write={(_, n, unit) => ({ 'line-height': n + (unit === 'x' ? '' : unit) })}
        >
          <button
            type="button"
            className="tail"
            data-id="lookLineAuto"
            aria-pressed={auto}
            onClick={() => change(picks, () => ({ 'line-height': 'normal' }))}
          >
            {tr('lookAuto')}
          </button>
        </NumberField>
        <NumberField
          name="letter-spacing"
          label={tr('lookTracking')}
          icon={<LetterSpace />}
          range={[-100, 500]}
          by={0.1}
          units={['px', 'em', 'rem', '%']}
          read={(x) => round(amount(x.values['letter-spacing']) ?? 0, 100)}
          worth={(x, unit) => worthOf(x, 'letter-spacing', unit, state.view)}
          write={(_, n, unit) => ({
            'letter-spacing': unit === '%' ? round(n / 100, 10000) + 'em' : n + unit
          })}
        />
      </Row>
      <div className="cells">
        <Choice
          label={tr('lookAlign')}
          changed={isChanged(picks, ['text-align'])}
          list={(
            [
              ['left', 'alignLeft', <TextAlignStart />],
              ['center', 'alignCenter', <TextAlignCenter />],
              ['right', 'alignRight', <TextAlignEnd />],
              ['justify', 'alignBoth', <TextAlignJustify />]
            ] as const
          ).map(([to, word, icon]) => ({
            id: 'lookText-' + to,
            title: tr(word),
            icon,
            on: align === to,
            press: () => change(picks, () => ({ 'text-align': to }))
          }))}
        />
        <Choice
          label={tr('lookDecor')}
          changed={isChanged(picks, ['font-style', 'text-decoration-line', 'text-transform'])}
          list={[
            {
              id: 'lookItalic',
              title: tr('lookItalic'),
              icon: <Italic />,
              ...style('font-style', 'italic', 'normal')
            },
            { id: 'lookUnderline', title: tr('lookUnderline'), icon: <Underline />, ...line('underline') },
            { id: 'lookStrike', title: tr('lookStrike'), icon: <Strikethrough />, ...line('line-through') },
            {
              id: 'lookUpper',
              title: tr('lookUpper'),
              icon: <CaseUpper />,
              ...style('text-transform', 'uppercase', 'none')
            }
          ]}
        />
      </div>
    </>
  )
}
/** A letter between two lines, and two letters with room between them. */
const LineHeight = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M4 3h16M4 21h16M12 7v10M9.5 9.5 12 7l2.5 2.5M9.5 14.5 12 17l2.5-2.5" />
  </svg>
)
const LetterSpace = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M3 4v16M21 4v16M7 12h10M9.5 9.5 7 12l2.5 2.5M14.5 9.5 17 12l-2.5 2.5" />
  </svg>
)
function Family() {
  const { picks, state } = useDesk()
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const button = useRef<HTMLButtonElement>(null)
  const now = shared(picks.map(familyOf))
  const has = (x: string) => x.toLowerCase().includes(q.trim().toLowerCase())
  const own = state.fonts.filter(has)
  const other = usual.filter((x) => has(x) && !state.fonts.includes(x))
  const typed = q.trim() && ![...own, ...other].some((x) => x.toLowerCase() === q.trim().toLowerCase())
  const safe = /^[\p{L}\p{N} ._-]{1,80}$/u.test(q.trim())
  const all = [...own, ...other, ...(typed && safe ? [q.trim()] : [])]
  function close() {
    setOpen(false)
    setQ('')
    button.current?.focus()
  }
  const choose = (name: string | undefined) => {
    if (!name) return
    change(picks, (x) => ({ 'font-family': family(x, name) }))
    close()
  }
  const row = (name: string, text = name) => (
    <button
      key={name}
      id={'font-' + all.indexOf(name)}
      type="button"
      role="option"
      aria-selected={name === now}
      data-at={all[at] === name}
      data-font={name}
      tabIndex={-1}
      style={{ fontFamily: `"${name.replace(/"/g, '')}"` }}
      onPointerEnter={() => setAt(all.indexOf(name))}
      onClick={() => choose(name)}
    >
      <span className="clip">{text}</span>
      {name === now && <Check />}
    </button>
  )
  return (
    <>
      <button
        ref={button}
        type="button"
        className="field pickFont"
        data-id="look-font-family"
        data-changed={isChanged(picks, ['font-family'])}
        title={tr('lookFont')}
        aria-label={`${tr('lookFont')}: ${now ?? tr('mixed')}`}
        aria-expanded={open}
        onClick={() => {
          setOpen(!open)
          setAt(
            Math.max(0, [...state.fonts, ...usual.filter((x) => !state.fonts.includes(x))].indexOf(now ?? ''))
          )
        }}
      >
        <span className="grip still">
          <ALargeSmall />
        </span>
        <span className="clip">{now ?? tr('mixed')}</span>
        <ChevronDown />
      </button>
      {open && (
        <div className="fonts">
          <label className="field">
            <Search />
            <input
              autoFocus
              value={q}
              role="combobox"
              aria-expanded
              aria-controls="fonts"
              aria-activedescendant={'font-' + at}
              placeholder={tr('lookFindFont')}
              aria-label={tr('lookFindFont')}
              onChange={(e) => {
                setQ(e.target.value)
                setAt(0)
              }}
              onKeyDown={(e) => {
                const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
                if (by) {
                  e.preventDefault()
                  const next = (at + by + all.length) % (all.length || 1)
                  setAt(next)
                  document.getElementById('font-' + next)?.scrollIntoView({ block: 'nearest' })
                }
                if (e.key === 'Enter') {
                  e.preventDefault()
                  choose(all[at])
                }
                if (e.key === 'Escape') {
                  e.stopPropagation()
                  close()
                }
              }}
            />
          </label>
          <div id="fonts" role="listbox" aria-label={tr('lookFont')}>
            {own.length > 0 && <small>{tr('lookFontsHere')}</small>}
            {own.map((x) => row(x))}
            {other.length > 0 && <small>{tr('lookFontsUsual')}</small>}
            {other.map((x) => row(x))}
            {typed && safe && row(q.trim(), `“${q.trim()}”`)}
          </div>
        </div>
      )}
    </>
  )
}
