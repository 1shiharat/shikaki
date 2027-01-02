import { useState } from 'react'
import { ChevronDown, Link, X } from 'lucide-react'
import type { Picked, StyleKey, Styles } from '../../../core/looks/edits'
import { shared } from '../../../core/looks/number'
import {
  bounded,
  lengthOf,
  measuredIn,
  resized,
  shownLength,
  sizeKeys,
  sizingOf,
  type Axis,
  type Sizing
} from '../../../core/looks/size'
import { worthOf } from '../../../core/looks/units'
import { amount, lengthUnit, round } from '../../../core/looks/values'
import { tr } from '../../i18n'
import { change, useDesk } from './bridge'
import { Icon, NumberField, Row, Select } from './fields'
import { Menu, type Item } from './menu'

const units = ['px', '%', 'vw', 'vh', 'rem'] as const
const limits = (axis: Axis) => [`min-${axis}`, `max-${axis}`] as const
const hasLimit = (x: Picked, key: StyleKey) => !/^(?:auto|none|0px|)$/.test(x.values[key] ?? '')
const words = {
  fixed: 'lookFixed',
  hug: 'lookHug',
  fill: 'lookFillWidth'
} as const
/** Back to the sizing it had means back to what was written. */
function sized(x: Picked, axis: Axis, sizing: Sizing): Styles {
  const before = { ...x, values: { ...x.values, ...x.was } }
  if (sizing !== 'fixed' && sizingOf(before, axis) === sizing)
    return Object.fromEntries(sizeKeys(axis).map((key) => [key, '']))
  return resized(x, axis, sizing)
}
export function Size({ ratio }: { ratio: boolean }) {
  return (
    <>
      <Row>
        <Length axis="width" ratio={ratio} />
        <Length axis="height" ratio={ratio} />
      </Row>
      <Limits />
      <Overflow />
    </>
  )
}
export const Ratio = ({ on, set }: { on: boolean; set: (on: boolean) => void }) => (
  <Icon id="lookRatio" title={tr('lookRatio')} on={on} press={() => set(!on)}>
    <Link />
  </Icon>
)
function Length({ axis, ratio }: { axis: Axis; ratio: boolean }) {
  const { picks, state, say } = useDesk()
  const [menu, setMenu] = useState<HTMLElement>()
  const wide = axis === 'width'
  const other = wide ? 'height' : 'width'
  const sizing = shared(picks.map((x) => sizingOf(x, axis)))
  const unit = shared(picks.map((x) => shownLength(x, axis).unit))
  const why = picks.length === 1 ? bounded(picks[0], axis) : undefined
  const pixels = (x: Picked, one: string) => worthOf(x, axis, one, state.view)
  function write(x: Picked, n: number, one: string): Styles {
    const next = lengthOf(x, axis, n, one)
    const worth = pixels(x, one)
    if (!ratio || !x.box[axis] || !worth) return next
    // Only pixels are counted from edge to edge.
    const by = (n * worth + (one === 'px' ? 0 : x.less[axis])) / x.box[axis]
    return { ...next, ...lengthOf(x, other, round(x.box[other] * by, 100), 'px') }
  }
  /** As large as it is, said in another unit. */
  function counted(to: string) {
    const sets = picks.map((x) => measuredIn(x, axis, to, pixels(x, to)))
    if (sets.some((x) => !x)) return say(tr('lookCannot'))
    change(picks, (_, i) => sets[i])
  }
  const list: Item[] = [
    ...(['fixed', 'hug', 'fill'] as const).map((to) => ({
      id: `lookSizing-${axis}-${to}`,
      label: tr(
        to === 'fill' ? (wide ? 'lookFillWidth' : 'lookFillHeight') : to === 'hug' ? 'lookHugLong' : words[to]
      ),
      on: sizing === to,
      press: () => change(picks, (x) => sized(x, axis, to))
    })),
    // A unit says something only about a length of its own.
    ...(sizing === 'fixed'
      ? [
          '-' as const,
          ...units.map((to) => ({
            id: `lookUnit-${axis}-${to}`,
            label: to,
            on: unit === to,
            press: () => counted(to)
          }))
        ]
      : []),
    '-',
    ...limits(axis).map((key, i) => {
      const on = picks.some((x) => hasLimit(x, key))
      return {
        id: 'lookLimit-' + key,
        label: tr(on ? (i ? 'lookNoMost' : 'lookNoLeast') : i ? 'lookAddMost' : 'lookAddLeast'),
        press: () =>
          change(picks, (x) => ({ [key]: on ? free(x, key) : Math.round(x.box[axis] - x.less[axis]) + 'px' }))
      }
    })
  ]
  return (
    <NumberField
      name={axis}
      label={tr(wide ? 'lookWidth' : 'lookHeight')}
      icon={wide ? 'W' : 'H'}
      range={[0, 9999]}
      units={units}
      read={(x) => shownLength(x, axis).n}
      unitOf={(x) => shownLength(x, axis).unit}
      worth={pixels}
      write={write}
      struck={why && tr(why === 'limit' ? 'lookLimited' : 'lookSqueezed')}
    >
      <button
        type="button"
        className="tail"
        data-id={'lookSizing-' + axis}
        title={tr('lookSizing')}
        aria-label={`${tr(wide ? 'lookWidth' : 'lookHeight')}: ${tr('lookSizing')}`}
        aria-haspopup="menu"
        aria-expanded={!!menu}
        onClick={(e) => setMenu(e.currentTarget)}
      >
        {sizing === 'hug'
          ? tr('lookHug')
          : sizing === 'fill'
            ? tr(wide ? 'lookFillRoom' : 'lookFillTall')
            : unit !== 'px' && unit}
        <ChevronDown />
      </button>
      {menu && <Menu {...{ list }} from={menu} close={() => setMenu(undefined)} />}
    </NumberField>
  )
}
/** Without a limit: as it was where there was none, and else with the word that means none. */
const free = (x: Picked, key: StyleKey) => {
  const was = x.was[key] ?? x.values[key] ?? ''
  return /^(?:auto|none|0px)$/.test(was) ? '' : key.startsWith('min') ? 'auto' : 'none'
}
function Limits() {
  const { picks, state } = useDesk()
  const keys = (['width', 'height'] as const).flatMap(limits)
  const shown = keys.filter((key) => picks.some((x) => hasLimit(x, key)))
  const names = {
    'min-width': 'lookLeastWidth',
    'max-width': 'lookMostWidth',
    'min-height': 'lookLeastHeight',
    'max-height': 'lookMostHeight'
  }
  if (!shown.length) return null
  return (
    <div className="cells">
      {shown.map((key) => {
        const unit = shared(picks.map((x) => lengthUnit(x.values[key])))
        return (
          <NumberField
            key={key}
            name={key}
            label={tr(names[key])}
            icon={<small>{tr(names[key])}</small>}
            range={[0, 9999]}
            units={units}
            unit={unit === 'px' ? undefined : unit}
            read={(x) => amount(x.values[key])}
            unitOf={(x) => lengthUnit(x.values[key])}
            worth={(x, one) => worthOf(x, key, one, state.view)}
            write={(_, n, one) => ({ [key]: n + one })}
          >
            <button
              type="button"
              className="tail"
              title={tr(key.startsWith('min') ? 'lookNoLeast' : 'lookNoMost')}
              aria-label={tr(key.startsWith('min') ? 'lookNoLeast' : 'lookNoMost')}
              onClick={() => change(picks, (x) => ({ [key]: free(x, key) }))}
            >
              <X />
            </button>
          </NumberField>
        )
      })}
    </div>
  )
}
function Overflow() {
  const { picks } = useDesk()
  return (
    <Select
      name="overflow"
      label={tr('lookOverflow')}
      icon={<small>{tr('lookOverflow')}</small>}
      value={shared(picks.map((x) => x.values.overflow?.replace('clip', 'hidden')))}
      changed={picks.some((x) => x.was.overflow !== undefined)}
      options={[
        ['visible', tr('overflowShown')],
        ['hidden', tr('overflowCut')],
        ['auto', tr('overflowScroll')]
      ]}
      choose={(overflow) => change(picks, () => ({ overflow }))}
    />
  )
}
