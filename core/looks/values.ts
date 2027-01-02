import { readColor, writeColor } from './color'

/** Colors as people write them. What cannot be read stays as it is. */
export function hexOf(value: string) {
  const color = readColor(value)
  if (!color) return value.trim()
  return color.a === 0 ? 'transparent' : writeColor(color)
}
export const round = (n: number, by = 10) => Math.round(n * by) / by
/** The number in a length such as `12.5px`. `normal`, `auto` and the like have none. */
export function amount(value: string | undefined) {
  const found = /^(-?[\d.]+(?:e-?\d+)?)(px|%|em|rem|vw|vh|deg)?$/.exec(value?.trim() ?? '')
  return found ? Number(found[1]) : undefined
}
export const unitOf = (value: string | undefined) => /[a-z%]+$/.exec(value?.trim() ?? '')?.[0]
/** What a length counts. What has no number, such as `auto`, would go on in pixels. */
export const lengthUnit = (value: string | undefined) =>
  amount(value) === undefined ? 'px' : (unitOf(value) ?? 'px')
/** Cuts at a sign that is in no brackets and no quotes. */
export function parts(text: string, sign: ',' | ' ') {
  const list: string[] = []
  let depth = 0
  let quote = ''
  let part = ''
  for (const c of text) {
    if (quote) quote = c === quote ? '' : quote
    else if (c === '"' || c === "'") quote = c
    else if (c === '(') depth++
    else if (c === ')') depth--
    if (c === sign && !depth && !quote) {
      list.push(part.trim())
      part = ''
    } else part += c
  }
  return [...list, part.trim()].filter(Boolean)
}
