/** Each part from 0 to 255, and how much of it covers what is behind, from 0 to 1. */
export type Color = { r: number; g: number; b: number; a: number }
/** What a hand moves when it looks for a color. `h` goes round, the others go from 0 to 1. */
export type Shade = { h: number; s: number; v: number }

const held = (n: number, most = 255) => Math.max(0, Math.min(most, n))
const share = (text: string | undefined) =>
  text === undefined ? 1 : held(parseFloat(text) / (text.endsWith('%') ? 100 : 1), 1)
/** Reads the forms a browser answers with, and the digits people write. */
export function readColor(value: string): Color | undefined {
  const text = value.trim().toLowerCase()
  if (text === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
  const hex = /^#([0-9a-f]{3,8})$/.exec(text)?.[1]
  if (hex) {
    if (![3, 4, 6, 8].includes(hex.length)) return
    const wide = hex.length < 5 ? [...hex].map((x) => x + x).join('') : hex
    const [r, g, b, a = 255] = wide.match(/../g)!.map((x) => parseInt(x, 16))
    return { r, g, b, a: a / 255 }
  }
  const [, kind, inner] = /^(rgba?|color)\((.*)\)$/.exec(text) ?? []
  if (!kind) return
  const plain = kind === 'color'
  if (plain && !inner.startsWith('srgb ')) return
  const numbers = inner.replace(/^srgb /, '').match(/-?[\d.]+(?:e-?\d+)?%?|none/g) ?? []
  if (numbers.length < 3) return
  const [r, g, b] = numbers
    .slice(0, 3)
    .map((x) => (x === 'none' ? 0 : held(parseFloat(x) * (x.endsWith('%') ? 2.55 : plain ? 255 : 1))))
  return { r, g, b, a: share(numbers[3]) }
}
const two = (n: number) => Math.round(held(n)).toString(16).padStart(2, '0')
export const writeColor = ({ r, g, b, a }: Color) =>
  '#' + two(r) + two(g) + two(b) + (a < 1 ? two(a * 255) : '')
/** The form with a share in hundredths, which eight digits cannot say exactly. */
export const cssColor = ({ r, g, b, a }: Color) => {
  const whole = [r, g, b].map((x) => Math.round(held(x)))
  return a >= 1 ? writeColor({ r, g, b, a: 1 }) : `rgba(${whole.join(', ')}, ${Math.round(a * 100) / 100})`
}

/** `before` keeps the hue of what has none of its own, such as grey. */
export function shadeOf({ r, g, b }: Color, before?: Shade): Shade {
  const top = Math.max(r, g, b)
  const span = top - Math.min(r, g, b)
  const turn = !span
    ? 0
    : top === r
      ? ((g - b) / span + 6) % 6
      : top === g
        ? (b - r) / span + 2
        : (r - g) / span + 4
  return {
    h: span ? turn * 60 : (before?.h ?? 0),
    s: top ? span / top : (before?.s ?? 0),
    v: top / 255
  }
}
export function colorOf({ h, s, v }: Shade, a = 1): Color {
  const at = (n: number) => {
    const k = (n + h / 60) % 6
    return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))
  }
  return { r: at(5), g: at(3), b: at(1), a }
}
export const colorForms = ['HEX', 'RGB', 'HSL', 'HSB'] as const
export type ColorForm = (typeof colorForms)[number]
/** The numbers of a color in the form a person reads it in. */
export function partsOf(color: Color, shade: Shade, form: Exclude<ColorForm, 'HEX'>) {
  if (form === 'RGB') return [color.r, color.g, color.b].map(Math.round)
  const { h, s, v } = shade
  if (form === 'HSB') return [h, s * 100, v * 100].map(Math.round)
  const l = v * (1 - s / 2)
  const sl = l && l < 1 ? (v - l) / Math.min(l, 1 - l) : 0
  return [h, sl * 100, l * 100].map(Math.round)
}
export function fromParts([x, y, z]: number[], form: Exclude<ColorForm, 'HEX'>, a: number): Color {
  if (form === 'RGB') return { r: held(x), g: held(y), b: held(z), a }
  const h = ((x % 360) + 360) % 360
  const s = held(y, 100) / 100
  const l = held(z, 100) / 100
  if (form === 'HSB') return colorOf({ h, s, v: l }, a)
  const v = l + s * Math.min(l, 1 - l)
  return colorOf({ h, s: v ? 2 * (1 - l / v) : 0, v }, a)
}
/** What a person typed as a color: `#fa0`, `fa0`, `rgb(…)` or a name, also with the wide letters of a keyboard. */
export const typedColor = (text: string) => {
  const value = text.normalize('NFKC').trim()
  return /^[0-9a-f]{3,8}$/i.test(value) && [3, 4, 6, 8].includes(value.length) ? '#' + value : value
}
