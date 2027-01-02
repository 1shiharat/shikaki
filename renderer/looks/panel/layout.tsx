import {
  AlignHorizontalSpaceAround,
  AlignHorizontalSpaceBetween,
  AlignVerticalSpaceAround,
  AlignVerticalSpaceBetween,
  ArrowDown,
  ArrowLeftRight,
  ArrowRight,
  Baseline,
  Maximize,
  Minus,
  PanelBottomDashed,
  PanelLeftDashed,
  PanelRightDashed,
  PanelTopDashed,
  Plus,
  StretchHorizontal,
  SquareDashed,
  WrapText
} from 'lucide-react'
import {
  arranged,
  directed,
  directionOf,
  flows,
  gapKey,
  inGrid,
  lineKey,
  loosened,
  placedAt,
  spotIn,
  spots,
  spreads,
  turned,
  wraps
} from '../../../core/looks/flow'
import { shared } from '../../../core/looks/number'
import type { Picked, StyleKey } from '../../../core/looks/edits'
import { worthOf } from '../../../core/looks/units'
import { amount, lengthUnit } from '../../../core/looks/values'
import { tr } from '../../i18n'
import { change, useDesk } from './bridge'
import { Choice, Icon, isChanged, Nine, NumberField, Row } from './fields'

const sides = ['left', 'top', 'right', 'bottom'] as const
type Side = (typeof sides)[number]
const sideIcons = {
  left: PanelLeftDashed,
  top: PanelTopDashed,
  right: PanelRightDashed,
  bottom: PanelBottomDashed
}
const sideWords = { left: 'sideLeft', top: 'sideTop', right: 'sideRight', bottom: 'sideBottom' }
export const evenPadding = (x: Picked) =>
  x.values['padding-left'] === x.values['padding-right'] &&
  x.values['padding-top'] === x.values['padding-bottom']
export const hasMargin = (x: Picked) => sides.some((side) => parseFloat(x.values[`margin-${side}`] ?? '0'))

/** Nothing in it could be given a place, as in a picture or a field. */
const hollow = (x: Picked) => x.replaced && !x.text && !x.down
/** Everything that begins or ends handing out places. */
export function LayoutTools({ margin, setMargin }: { margin: boolean; setMargin: (on: boolean) => void }) {
  const { picks } = useDesk()
  const on = picks.every(flows)
  return (
    <>
      <Icon
        id="lookMargins"
        title={tr('lookMargin')}
        on={margin}
        changed={isChanged(
          picks,
          sides.map((x) => 'margin-' + x)
        )}
        press={() => setMargin(!margin)}
      >
        <SquareDashed />
      </Icon>
      <Icon
        id="lookFlow"
        title={tr(on ? 'lookFlowOff' : 'lookFlowOn')}
        disabled={picks.some((x) => inGrid(x) || hollow(x) || x.values.display === 'none')}
        press={() => change(picks, on ? loosened : arranged)}
      >
        {on ? <Minus /> : <Plus />}
      </Icon>
    </>
  )
}
export function Layout({
  margin,
  apart,
  setApart
}: {
  margin: boolean
  apart: boolean
  setApart: (on: boolean) => void
}) {
  const { picks, state } = useDesk()
  const length = (name: string, label: string, icon: React.ReactNode, keys: StyleKey[], least = 0) => (
    <NumberField
      key={name}
      name={name}
      label={label}
      icon={icon}
      range={[least, 9999]}
      units={['px', '%', 'rem', 'em']}
      read={(x) => {
        const value = shared(keys.map((key) => x.values[key]))
        return value === undefined ? undefined : amount(value)
      }}
      start={(x) => amount(x.values[keys[0]]) ?? 0}
      unitOf={(x) => lengthUnit(x.values[keys[0]])}
      worth={(x, unit) => worthOf(x, keys[0], unit, state.view)}
      write={(_, n, unit) => Object.fromEntries(keys.map((key) => [key, n + unit]))}
    />
  )
  const each = (box: 'padding' | 'margin') =>
    sides.map((side: Side) => {
      const Icon = sideIcons[side]
      return length(
        `${box}-${side}`,
        `${tr(box === 'padding' ? 'lookPadding' : 'lookMargin')}: ${tr(sideWords[side])}`,
        <Icon />,
        [`${box}-${side}`],
        box === 'margin' ? -9999 : 0
      )
    })
  return (
    <>
      {picks.every(flows) ? (
        <Flow />
      ) : (
        picks.some(inGrid) && <small className="note">{tr('lookInGrid')}</small>
      )}
      <Row
        tail={
          <Icon
            id="lookSides"
            title={tr(apart ? 'sidesTogether' : 'sidesApart')}
            on={apart}
            press={() => setApart(!apart)}
          >
            <Maximize />
          </Icon>
        }
      >
        {apart ? (
          each('padding')
        ) : (
          <>
            {length('padding-x', tr('lookPaddingX'), <AlignHorizontalSpaceAround />, [
              'padding-left',
              'padding-right'
            ])}
            {length('padding-y', tr('lookPaddingY'), <AlignVerticalSpaceAround />, [
              'padding-top',
              'padding-bottom'
            ])}
          </>
        )}
      </Row>
      {margin && (
        <>
          <small className="name">{tr('lookMargin')}</small>
          <Row tail={<i className="icon" />}>{each('margin')}</Row>
        </>
      )}
    </>
  )
}
function Flow() {
  const { picks } = useDesk()
  const direction = shared(picks.map(directionOf))
  const wrap = picks.every(wraps)
  const auto = picks.every(spreads)
  const places = picks.map(spotIn)
  const at = shared(places.map((x) => x.x + x.y))
  const align = shared(picks.map((x) => x.values['align-items']))
  const stretch = align === 'stretch' || align === 'normal'
  const column = direction === 'column'
  return (
    <>
      <div className="cells">
        <Choice
          label={tr('lookDirection')}
          changed={isChanged(picks, ['flex-direction', 'flex-wrap'])}
          list={[
            {
              id: 'lookDown',
              title: tr('rowDown'),
              icon: <ArrowDown />,
              on: column,
              press: () => change(picks, (x) => directed(x, 'column'))
            },
            {
              id: 'lookAcross',
              title: tr('rowAcross'),
              icon: <ArrowRight />,
              on: direction === 'row',
              press: () => change(picks, (x) => directed(x, 'row'))
            },
            {
              id: 'lookWrap',
              title: tr('rowWrap'),
              icon: <WrapText />,
              on: wrap,
              press: () => change(picks, () => ({ 'flex-wrap': wrap ? 'nowrap' : 'wrap' }))
            }
          ]}
        />
        <Choice
          label={tr('lookAcrossAlign')}
          changed={isChanged(picks, ['align-items'])}
          list={[
            {
              id: 'lookStretch',
              title: tr('rowStretch'),
              icon: <StretchHorizontal style={{ rotate: column ? '90deg' : undefined }} />,
              on: stretch,
              press: () => change(picks, () => ({ 'align-items': stretch ? 'flex-start' : 'stretch' }))
            },
            {
              id: 'lookBaseline',
              title: tr('rowBaseline'),
              icon: <Baseline />,
              on: align === 'baseline',
              disabled: column,
              press: () =>
                change(picks, () => ({ 'align-items': align === 'baseline' ? 'flex-start' : 'baseline' }))
            },
            {
              id: 'lookReverse',
              title: tr('rowReverse'),
              icon: <ArrowLeftRight style={{ rotate: column ? '90deg' : undefined }} />,
              on: picks.every(turned),
              press: () =>
                change(picks, (x) => ({ 'flex-direction': directionOf(x) + (turned(x) ? '' : '-reverse') }))
            }
          ]}
        />
      </div>
      <div className="flow">
        <Nine
          name="places"
          label={tr('lookPlaces')}
          at={at === undefined ? undefined : { x: spots.indexOf(places[0].x), y: spots.indexOf(places[0].y) }}
          choose={(x, y, run) => change(picks, (one) => placedAt(one, { x: spots[x], y: spots[y] }), run)}
          twice={(run) =>
            change(picks, () => ({ 'justify-content': auto ? 'flex-start' : 'space-between' }), run)
          }
          mark={
            <span className="bars" data-column={column} data-at={places[0]?.[column ? 'x' : 'y']}>
              <i />
              <i />
              <i />
            </span>
          }
        />
        <div>
          <Row
            tail={
              <Icon
                id="lookSpread"
                title={tr('lookGapAuto')}
                on={auto}
                press={() =>
                  change(picks, () => ({ 'justify-content': auto ? 'flex-start' : 'space-between' }))
                }
              >
                {column ? <AlignVerticalSpaceBetween /> : <AlignHorizontalSpaceBetween />}
              </Icon>
            }
          >
            <Gap name="gap" label={tr('lookGap')} along disabled={auto} />
          </Row>
          {wrap && (
            <Row tail={<i className="icon" />}>
              <Gap name="line-gap" label={tr('lookLineGap')} />
            </Row>
          )}
        </div>
      </div>
    </>
  )
}
function Gap({
  name,
  label,
  along,
  disabled
}: {
  name: string
  label: string
  along?: boolean
  disabled?: boolean
}) {
  const { picks, state } = useDesk()
  const key = (x: Picked) => (along ? gapKey : lineKey)(directionOf(x))
  const down = picks[0] && key(picks[0]) === 'row-gap'
  return (
    <NumberField
      {...{ name, label, disabled }}
      icon={down ? <AlignVerticalSpaceBetween /> : <AlignHorizontalSpaceBetween />}
      range={[0, 9999]}
      units={['px', 'rem', 'em', '%']}
      empty={tr('lookAuto')}
      read={(x) => (disabled ? undefined : (amount(x.values[key(x)]) ?? 0))}
      unitOf={(x) => lengthUnit(x.values[key(x)])}
      worth={(x, unit) => worthOf(x, key(x), unit, state.view)}
      write={(x, n, unit) => ({ [key(x)]: n + unit })}
    />
  )
}
