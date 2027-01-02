import { amount, hexOf, parts, round } from './values'

// ── Pictures and gradients behind something ──────────────────────────────────────────
export const gradientKinds = ['linear', 'radial', 'conic'] as const
export type GradientKind = (typeof gradientKinds)[number]
export type Stop = { color: string; at: number }
export type Gradient = { kind: GradientKind; angle: number; round: string; repeat: boolean; stops: Stop[] }
/** One thing painted behind something. The first one lies on top. */
export type Layer = { image: string; size: string; position: string; repeat: string; off?: boolean }

const sides: { [side: string]: number } = {
  'to top': 0,
  'to top right': 45,
  'to right top': 45,
  'to right': 90,
  'to bottom right': 135,
  'to right bottom': 135,
  'to bottom': 180,
  'to bottom left': 225,
  'to left bottom': 225,
  'to left': 270,
  'to top left': 315,
  'to left top': 315
}
/** Only gradients whose stops stand at hundredths can be changed here. */
export function readGradient(image: string): Gradient | undefined {
  const [, again, kind, inner] = /^(repeating-)?(linear|radial|conic)-gradient\((.*)\)$/s.exec(image) ?? []
  if (!kind) return
  const list = parts(inner, ',')
  let angle = kind === 'linear' ? 180 : 0
  let shape = ''
  const head = list[0] ?? ''
  const turned = /^(?:from )?(-?[\d.]+)deg(?: (at .*))?$/.exec(head)
  if (turned) {
    angle = Number(turned[1])
    shape = turned[2] ?? ''
    list.shift()
  } else if (head in sides) {
    angle = sides[head]
    list.shift()
  } else if (/^(?:at|circle|ellipse|closest|farthest)\b/.test(head)) shape = list.shift()!
  const stops: (Omit<Stop, 'at'> & { at?: number })[] = []
  for (const part of list) {
    const words = parts(part, ' ')
    const places = words.slice(1)
    if (!places.length) stops.push({ color: words[0] })
    for (const place of places) {
      const turn = /deg$/.test(place)
        ? (amount(place) ?? NaN) / 3.6
        : /%$/.test(place)
          ? amount(place)
          : undefined
      if (turn === undefined || Number.isNaN(turn)) return
      stops.push({ color: words[0], at: turn })
    }
  }
  if (stops.length < 2) return
  stops[0].at ??= 0
  stops[stops.length - 1].at ??= 100
  stops.forEach((x, i) => {
    if (x.at !== undefined) return
    const next = stops.findIndex((y, n) => n > i && y.at !== undefined)
    const from = stops[i - 1].at!
    x.at = from + (stops[next].at! - from) / (next - i + 1)
  })
  return {
    kind: kind as GradientKind,
    angle: ((angle % 360) + 360) % 360,
    round: shape,
    repeat: !!again,
    stops: stops.map((x) => ({ color: x.color, at: round(x.at!) }))
  }
}
export function writeGradient({ kind, angle, round: shape, repeat, stops }: Gradient) {
  const head =
    kind === 'linear'
      ? `${round(angle)}deg`
      : kind === 'conic'
        ? `from ${round(angle)}deg ${shape}`.trim()
        : shape
  const list = [...stops].sort((a, b) => a.at - b.at).map((x) => `${x.color} ${round(x.at)}%`)
  return `${repeat ? 'repeating-' : ''}${kind}-gradient(${[head, ...list].filter(Boolean).join(', ')})`
}
/** The same for what was written and for what a browser makes of it. */
export const sayStop = ({ color, at }: Stop) => `${hexOf(color)} ${round(at)}`
export function sayLayer({ image }: Layer) {
  const found = readGradient(image)
  if (!found) return image
  const { stops, angle, ...rest } = found
  return JSON.stringify([rest, round(angle), stops.map(sayStop)])
}
const nth = (text: string | undefined, i: number, usual: string) => {
  const list = parts(text ?? '', ',')
  return list.length ? list[i % list.length] : usual
}
type Values = { [name: string]: string | undefined }
/** `kept` is what was written here before, with the layers that were hidden. It counts while the rest still fits. */
export function readLayers(values: Values, kept?: string): Layer[] {
  const image = values['background-image']
  const now = (!image || image === 'none' ? [] : parts(image, ',')).map((x, i) => ({
    image: x,
    size: nth(values['background-size'], i, 'auto'),
    position: nth(values['background-position'], i, '0% 0%'),
    repeat: nth(values['background-repeat'], i, 'repeat')
  }))
  return known(kept, now, sayLayer)
}
export function writeLayers(list: Layer[]) {
  const on = list.filter((x) => !x.off)
  const each = (name: 'image' | 'size' | 'position' | 'repeat') => on.map((x) => x[name]).join(', ')
  return {
    'background-image': on.length ? each('image') : 'none',
    'background-size': on.length ? each('size') : '',
    'background-position': on.length ? each('position') : '',
    'background-repeat': on.length ? each('repeat') : ''
  }
}
/** With the hidden ones that were written down, as long as the shown ones are still the same. */
function known<T extends { off?: boolean }>(kept: string | undefined, now: T[], say: (x: T) => string) {
  if (!kept) return now
  const list = JSON.parse(kept) as T[]
  const shown = list.filter((x) => !x.off)
  if (shown.length !== now.length || !shown.every((x, i) => say(x) === say(now[i]))) return now
  return list.map((x) => (x.off ? x : now[shown.indexOf(x)]))
}

// ── Effects ──────────────────────────────────────────────────────────────────────────
export type Shadow = {
  x: number
  y: number
  blur: number
  spread: number
  color: string
  inner: boolean
  off?: boolean
}
export const usualShadow: Shadow = {
  x: 0,
  y: 4,
  blur: 4,
  spread: 0,
  color: 'rgba(0, 0, 0, 0.25)',
  inner: false
}
const writeShadow = ({ x, y, blur, spread, color, inner }: Shadow) =>
  `${color} ${x}px ${y}px ${blur}px ${spread}px${inner ? ' inset' : ''}`
export const sayShadow = (x: Shadow) => writeShadow({ ...x, color: hexOf(x.color) })
export const writeShadows = (list: Shadow[]) =>
  list
    .filter((x) => !x.off)
    .map(writeShadow)
    .join(', ') || 'none'
export function readShadows(value: string | undefined, kept?: string): Shadow[] | undefined {
  const list: Shadow[] = []
  for (const part of !value || value === 'none' ? [] : parts(value, ',')) {
    const words = parts(part, ' ')
    const inner = words.includes('inset')
    const numbers = words
      .filter((x) => /^-?[\d.]+(?:e-?\d+)?(?:px)?$/.test(x))
      .map((x) => round(parseFloat(x), 100))
    const color = words.find((x) => x !== 'inset' && !/^-?[\d.]/.test(x))
    const [x, y, blur = 0, spread = 0] = numbers
    if (y === undefined || !color) return
    list.push({ x, y, blur, spread, color, inner })
  }
  return known(kept, list, sayShadow)
}
/** How much something is blurred, next to whatever else a filter does to it. */
export function readBlur(value: string | undefined) {
  const list = !value || value === 'none' ? [] : parts(value, ' ')
  const found = list.find((x) => x.startsWith('blur('))
  return {
    blur: found ? round(parseFloat(found.slice(5)), 100) : undefined,
    rest: list.filter((x) => x !== found)
  }
}
export const writeBlur = (blur: number | undefined, rest: string[]) =>
  [...(blur === undefined ? [] : [`blur(${blur}px)`]), ...rest].join(' ') || 'none'
