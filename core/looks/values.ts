/** Colors as people write them. What cannot be read stays as it is. */
export function hexOf(value: string) {
  const text = value.trim()
  const parts = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/i.exec(text)
  if (!parts) return text
  const two = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0')
  const alpha = parts[4] === undefined ? 1 : Number(parts[4]) / (parts[5] ? 100 : 1)
  if (alpha === 0) return 'transparent'
  return (
    '#' +
    [parts[1], parts[2], parts[3]].map((x) => two(Number(x))).join('') +
    (alpha < 1 ? two(alpha * 255) : '')
  )
}
/** What a person typed as a color: `#fa0`, `fa0`, `rgb(…)` or a name. */
export const typedColor = (text: string) => {
  const value = text.trim()
  return /^[0-9a-f]{3,8}$/i.test(value) && [3, 4, 6, 8].includes(value.length) ? '#' + value : value
}
/** The six digits the picker of the system understands. */
export function solid(value: string) {
  const hex = hexOf(value)
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])[0-9a-f]?$/i.exec(hex)
  if (short)
    return (
      '#' +
      short
        .slice(1)
        .flatMap((x) => [x, x])
        .join('')
    )
  return /^#[0-9a-f]{6}/i.test(hex) ? hex.slice(0, 7) : '#000000'
}
export const round = (n: number, by = 10) => Math.round(n * by) / by
/** The number in a length such as `12.5px`. `normal`, `auto` and the like have none. */
export function amount(value: string | undefined) {
  const found = /^(-?[\d.]+)(px|%|em|rem|vw|vh)?$/.exec(value?.trim() ?? '')
  return found ? Number(found[1]) : undefined
}
/** Reads what was typed into a field of numbers: `24`, `24px`, `1.5em`, `50%`, `+4`, `*2`. */
export function typedAmount(text: string, now: number | undefined, unit: string) {
  const value = text.trim().replace(',', '.')
  const sum = /^([+*/])\s*([\d.]+)$/.exec(value)
  if (sum && now !== undefined) {
    const by = Number(sum[2])
    const next = sum[1] === '+' ? now + by : sum[1] === '*' ? now * by : by ? now / by : NaN
    return Number.isFinite(next) ? round(next, 100) + unit : undefined
  }
  const plain = /^(-?(?:\d+\.?\d*|\.\d+))\s*(px|%|em|rem|vw|vh|ch)?$/i.exec(value)
  if (plain) return round(Number(plain[1]), 100) + (plain[2]?.toLowerCase() ?? unit)
  return /^(?:auto|normal|none|fit-content|max-content|min-content|inherit|initial|unset)$/i.test(value)
    ? value.toLowerCase()
    : undefined
}
