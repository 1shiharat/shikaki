import { useState } from 'react'
import { ChevronDown, Scaling } from 'lucide-react'
import type { Picked } from '../../../core/looks/edits'
import { shared } from '../../../core/looks/number'
import { amount, parts, round } from '../../../core/looks/values'
import { tr } from '../../i18n'
import { change, useDesk } from './bridge'
import { Nine, NumberField } from './fields'
import { Menu } from './menu'

const scaleOf = (x: Picked) => {
  const [a = 1] = (x.values.scale ?? '').split(' ').map((n) => parseFloat(n) || 1)
  return a
}
/** The point that stays where it is, as one of nine. */
function origin(x: Picked) {
  const at = (value: string | undefined, length: number) => {
    const n = amount(value) ?? 0
    return Math.max(
      0,
      Math.min(2, Math.round((value?.endsWith('%') ? n / 100 : length ? n / length : 0.5) * 2))
    )
  }
  const [a, b] = parts(x.values['transform-origin'] ?? '', ' ')
  return { x: at(a, x.box.width), y: at(b, x.box.height) }
}
const write = (n: number) => ({ scale: n === 1 ? 'none' : String(round(n, 10000)) })
/** Everything in it grows together, unlike with a new width. */
export function Scale() {
  const { picks } = useDesk()
  const [menu, setMenu] = useState<HTMLElement>()
  const side = (axis: 'width' | 'height') => (
    <NumberField
      name={'scale-' + axis}
      label={`${tr('lookScale')}: ${tr(axis === 'width' ? 'lookWidth' : 'lookHeight')}`}
      icon={axis === 'width' ? 'W' : 'H'}
      range={[0.01, 99999]}
      read={(x) => round(x.box[axis] * scaleOf(x), 100)}
      write={(x, n) => write(Math.max(0.01, Math.min(100, n / (x.box[axis] || 1))))}
    />
  )
  const places = picks.map(origin)
  const at = shared(places.map((x) => `${x.x}-${x.y}`))
  return (
    <div className="beside">
      <div>
        <div className="cells">
          {side('width')}
          {side('height')}
        </div>
        <NumberField
          name="scale"
          label={tr('lookTimes')}
          icon={<Scaling />}
          range={[0.01, 100]}
          joined="x"
          units={['x', '倍', '%']}
          read={scaleOf}
          unitOf={() => 'x'}
          worth={(_, one) => (one === '%' ? 0.01 : 1)}
          write={(_, n, one) => write(one === '%' ? n / 100 : n)}
        >
          <button
            type="button"
            className="tail"
            data-id="lookScales"
            title={tr('lookTimes')}
            aria-label={tr('lookTimes')}
            aria-haspopup="menu"
            aria-expanded={!!menu}
            onClick={(e) => setMenu(e.currentTarget)}
          >
            <ChevronDown />
          </button>
          {menu && (
            <Menu
              from={menu}
              close={() => setMenu(undefined)}
              list={[0.5, 0.75, 1, 1.5, 2].map((n) => ({
                id: 'lookScale-' + n,
                label: n + 'x',
                on: shared(picks.map(scaleOf)) === n,
                press: () => change(picks, () => write(n))
              }))}
            />
          )}
        </NumberField>
      </div>
      <Nine
        name="origin"
        label={tr('lookOrigin')}
        at={at === undefined ? undefined : places[0]}
        choose={(x, y) => change(picks, () => ({ 'transform-origin': `${x * 50}% ${y * 50}%` }))}
      />
    </div>
  )
}
