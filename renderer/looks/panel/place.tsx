import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical
} from 'lucide-react'
import { alignments } from '../../../core/looks/edits'
import { tr } from '../../i18n'
import { send } from './bridge'
import { Choice, NumberField, Row } from './fields'

const icons = {
  left: AlignStartVertical,
  center: AlignCenterVertical,
  right: AlignEndVertical,
  top: AlignStartHorizontal,
  middle: AlignCenterHorizontal,
  bottom: AlignEndHorizontal
}
const words = {
  left: 'lookToLeft',
  center: 'lookToCenter',
  right: 'lookToRight',
  top: 'lookToTop',
  middle: 'lookToMiddle',
  bottom: 'lookToBottom'
}
const moved = (value: string | undefined) => (value ?? '').split(' ').map((n) => parseFloat(n) || 0)
/** Where it is, next to where the page had put it. */
export function Place() {
  const one = (to: (typeof alignments)[number]) => {
    const Icon = icons[to]
    return {
      id: 'lookAlign-' + to,
      title: tr(words[to]),
      icon: <Icon />,
      press: () => send({ do: 'align', to })
    }
  }
  const move = (at: 0 | 1) => (
    <NumberField
      name={at ? 'y' : 'x'}
      label={tr(at ? 'lookY' : 'lookX')}
      icon={at ? 'Y' : 'X'}
      range={[-9999, 9999]}
      read={(x) => moved(x.values.translate)[at] ?? 0}
      write={(x, n) => {
        const [a = 0, b = 0] = moved(x.values.translate)
        return { translate: at ? `${a}px ${n}px` : `${n}px ${b}px` }
      }}
    />
  )
  return (
    <>
      <Choice
        label={tr('lookAligned')}
        list={[...alignments.slice(0, 3).map(one), '|', ...alignments.slice(3).map(one)]}
      />
      <Row>
        {move(0)}
        {move(1)}
      </Row>
    </>
  )
}
