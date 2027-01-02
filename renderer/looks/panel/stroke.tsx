import { Menu, Plus, SquareDashedTopSolid } from 'lucide-react'
import type { Picked, Styles } from '../../../core/looks/edits'
import { shared } from '../../../core/looks/number'
import { amount } from '../../../core/looks/values'
import { tr } from '../../i18n'
import { change, useDesk } from './bridge'
import { Paint } from './color'
import { Choice, Icon, isChanged, NumberField, Row, Select } from './fields'

const sides = ['top', 'right', 'bottom', 'left'] as const
type Side = (typeof sides)[number]
const words = { top: 'sideTop', right: 'sideRight', bottom: 'sideBottom', left: 'sideLeft' }
const all = (part: 'width' | 'style' | 'color') => sides.map((side) => `border-${side}-${part}` as const)
/** A line that somebody has just made as thin as nothing is still there to be made wider. */
const seen = (x: Picked, side: Side) =>
  !/^(?:none|hidden|)$/.test(x.values[`border-${side}-style`] ?? '') &&
  ((amount(x.values[`border-${side}-width`]) ?? 0) > 0 || !!x.kept.line?.split(' ').includes(side))
/** What was hidden: the kind of line of each side that had one. */
const keptOf = (x: Picked) =>
  x.kept.edge ? (JSON.parse(x.kept.edge) as Partial<Record<Side, string>>) : undefined
const hidden = (x: Picked) => !!keptOf(x) && !sides.some((side) => seen(x, side))
const on = (x: Picked) => {
  const kept = hidden(x) ? keptOf(x) : undefined
  return sides.filter((side) => (kept ? kept[side] : seen(x, side)))
}
const each = (x: Picked, part: 'width' | 'style' | 'color', value: string): Styles =>
  Object.fromEntries(on(x).map((side) => [`border-${side}-${part}`, value]))
const first = (x: Picked, part: 'width' | 'color') =>
  shared(on(x).map((side) => x.values[`border-${side}-${part}`]))
const style = (x: Picked) =>
  hidden(x)
    ? shared(Object.values(keptOf(x)!))
    : shared(on(x).map((side) => x.values[`border-${side}-style`]))

export function StrokeTools() {
  const { picks } = useDesk()
  return (
    <Icon
      id="lookStrokeAdd"
      title={tr('lookStrokeAdd')}
      disabled={picks.every((x) => on(x).length > 0)}
      press={() =>
        change(
          picks.filter((x) => !on(x).length),
          () =>
            Object.fromEntries(
              sides.flatMap((side) => [
                [`border-${side}-style`, 'solid'],
                [`border-${side}-width`, '1px'],
                [`border-${side}-color`, '#000000']
              ])
            ),
          undefined,
          () => ({ edge: '' })
        )
      }
    >
      <Plus />
    </Icon>
  )
}
export const hasStroke = (x: Picked) => on(x).length > 0
export function Stroke() {
  const { picks } = useDesk()
  const list = picks.filter(hasStroke)
  const off = list.every(hidden)
  const none = (x: Picked, more?: Styles): Styles => ({
    ...Object.fromEntries(all('style').map((key) => [key, 'none'])),
    ...more
  })
  return (
    <>
      <Paint
        name="stroke"
        label={tr('lookEdgeColor')}
        keys={all('color')}
        read={(x) => first(x, 'color')}
        write={(x, color) => ({ styles: each(x, 'color', color) })}
        off={off}
        hide={() =>
          change(
            list,
            (x) => {
              const kept = keptOf(x)
              return hidden(x)
                ? Object.fromEntries(sides.map((side) => [`border-${side}-style`, kept?.[side] ?? 'none']))
                : none(x)
            },
            undefined,
            (x) => ({
              edge: hidden(x)
                ? ''
                : JSON.stringify(
                    Object.fromEntries(on(x).map((side) => [side, x.values[`border-${side}-style`]]))
                  )
            })
          )
        }
        remove={() =>
          change(
            list,
            // What was drawn around it before goes as well. Everything that was only added here leaves no trace.
            (x) => none(x, Object.fromEntries([...all('width'), ...all('color')].map((key) => [key, '']))),
            undefined,
            () => ({ edge: '', line: '' })
          )
        }
      />
      <Row>
        <NumberField
          name="border-width"
          label={tr('lookEdgeWidth')}
          icon={<Menu />}
          range={[0, 200]}
          read={(x) => amount(first(x, 'width'))}
          start={(x) => amount(x.values['border-top-width']) ?? 0}
          write={(x, n) => each(x, 'width', n + 'px')}
          kept={(x) => ({ line: on(x).join(' ') })}
        />
        <Select
          name="border-style"
          label={tr('lookEdgeKind')}
          value={shared(list.map(style))}
          changed={isChanged(picks, all('style'))}
          options={[
            ['solid', tr('edgeSolid')],
            ['dashed', tr('edgeDashed')],
            ['dotted', tr('edgeDotted')],
            ['double', tr('edgeDouble')]
          ]}
          choose={(kind) =>
            change(
              list,
              (x) => each(x, 'style', kind),
              undefined,
              () => ({ edge: '' })
            )
          }
        />
      </Row>
      <div className="named">
        <small>{tr('lookEdgeSides')}</small>
        <Choice
          label={tr('lookEdgeSides')}
          list={sides.map((side) => {
            const yes = list.every((x) => on(x).includes(side))
            return {
              id: 'lookEdge-' + side,
              title: tr(words[side]),
              icon: <SquareDashedTopSolid style={{ rotate: sides.indexOf(side) * 90 + 'deg' }} />,
              on: yes,
              disabled: off || (yes && list.every((x) => on(x).length === 1)),
              press: () =>
                change(list, (x) => {
                  const from = on(x)[0]
                  return yes
                    ? { [`border-${side}-style`]: 'none' }
                    : {
                        [`border-${side}-style`]: x.values[`border-${from}-style`],
                        [`border-${side}-width`]: x.values[`border-${from}-width`],
                        [`border-${side}-color`]: x.values[`border-${from}-color`]
                      }
                })
            }
          })}
        />
      </div>
    </>
  )
}
