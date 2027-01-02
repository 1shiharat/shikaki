import type { Looked, Picked, StyleKey } from './edits'
import { amount } from './values'

/**
 * How many pixels one of a unit is, for one property of one element. Nothing where the page alone could say so, such
 * as a share of a height that comes from what is in it.
 */
export function worthOf(
  x: Pick<Picked, 'values' | 'box' | 'block' | 'inner' | 'parent'>,
  key: StyleKey,
  unit: string,
  view: Looked['view']
): number | undefined {
  const letters = key === 'font-size' ? x.parent.font : amount(x.values['font-size'])
  const whole = () => {
    if (/^(?:font-size|line-height|letter-spacing)$/.test(key)) return letters
    if (/radius$/.test(key)) return x.box.width
    if (/gap$/.test(key)) return key === 'row-gap' ? x.inner.height : x.inner.width
    return /height$/.test(key) ? x.block.height : x.block.width
  }
  const found = {
    px: 1,
    vw: view.width / 100,
    vh: view.height / 100,
    rem: view.rem,
    em: letters,
    // How many times as large as the letters a line is.
    x: letters,
    '%': (whole() ?? 0) / 100
  }[unit]
  return found || undefined
}
