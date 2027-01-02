import { masked } from '../../../core/looks/request'
import { hexOf } from '../../../core/looks/values'
import { most, type Box, type ElementTarget, type PartTarget } from '../../../core/notes/shape'
import { quietUrl } from '../../../core/notes/text'
import * as dom from './dom'

const round = (n: number) => Math.round(n * 100) / 100
export const boxOf = ({ x, y, width, height }: DOMRect): Box => ({
  x: round(x),
  y: round(y),
  width: round(width),
  height: round(height)
})
export const inDocument = (b: Box): Box => ({ ...b, x: round(b.x + scrollX), y: round(b.y + scrollY) })
const tagOf = (el: Element) => dom.tagOf(el).slice(0, 60)
const short = (text: string, length: number) =>
  text.length > length ? text.slice(0, length - 1) + '…' : text
const handy = (name: string) => !!name && name.length < 60 && !/[a-f0-9]{20,}|@/i.test(name)
/** What stands next to the frame: enough to recognize it, and no more. */
export function labelOf(el: Element) {
  const id = dom.idOf(el)
  if (handy(id)) return `${tagOf(el)}#${id}`
  return (
    tagOf(el) +
    [...dom.classesOf(el)]
      .filter(handy)
      .slice(0, 2)
      .map((x) => '.' + x)
      .join('')
  )
}
const finds = (selector: string, el: Element) => {
  const found = dom.findAll(selector)
  return found.length === 1 && found[0] === el
}
function stepOf(el: Element) {
  const id = dom.idOf(el)
  if (handy(id)) return '#' + CSS.escape(id)
  const classes = [...dom.classesOf(el)].filter(handy).slice(0, 2)
  const name = tagOf(el) + classes.map((x) => '.' + CSS.escape(x)).join('')
  const parent = dom.parentOf(el)
  const twins = parent ? [...dom.childrenOf(parent)].filter((x) => dom.tagOf(x) === dom.tagOf(el)) : []
  return twins.length > 1 ? `${name}:nth-of-type(${twins.indexOf(el) + 1})` : name
}
/** The shortest way from the outside that leads to this element alone. */
export function selectorOf(el: Element) {
  let way = ''
  for (let at: Element | null = el; at; at = dom.parentOf(at)) {
    way = stepOf(at) + (way && ' > ' + way)
    if (finds(way, el) || way.length > most.selector) break
  }
  return way.slice(0, most.selector)
}
export function wordsOf(el: Element, length: number = most.words) {
  // What somebody typed is theirs.
  if (/^(?:input|textarea|select|script|style)$/i.test(tagOf(el))) return ''
  return short(masked(dom.textOf(el).slice(0, 5000).replace(/\s+/g, ' ').trim()), length)
}
const secret = /token|secret|passw|api-?key|session|csrf|nonce|auth/i
const addresses = new Set(['href', 'src', 'action', 'poster', 'formaction'])
/** An attribute as it may be passed on, or nothing. */
function plain({ name, value }: Attr) {
  if (/^on|^(?:value|srcdoc|style|nonce|integrity|srcset)$/i.test(name) || secret.test(name)) return
  if (/^data:/i.test(value)) return 'data:…'
  if (addresses.has(name))
    return /^(?:[#/.]|$)/.test(value) ? short(value.split('?')[0], 200) : quietUrl(value)
  return short(masked(value), 200)
}
export function attributesOf(el: Element) {
  const kept: Record<string, string> = {}
  const own = secret.test((dom.attributeOf(el, 'name') ?? '') + dom.idOf(el))
  for (const attribute of dom.attributesIn(el)) {
    const value = own && attribute.name === 'content' ? undefined : plain(attribute)
    if (value !== undefined && Object.keys(kept).length < 24) kept[attribute.name.slice(0, 60)] = value
  }
  const text = JSON.stringify(kept)
  return text === '{}' ? '' : short(text, most.html)
}
const dropped = 'script,style,noscript,template,link,meta'
export function htmlOf(el: Element) {
  let left = 300
  /** Copied by hand, so that nothing of it runs and a large page costs little. */
  function copy(node: Node): string {
    if (left-- < 0) return ''
    if (node instanceof Text) return masked(node.data.replace(/\s+/g, ' ')).replace(/</g, '&lt;')
    if (!(node instanceof Element) || dom.matches(node, dropped)) return ''
    const tag = tagOf(node)
    let open = '<' + tag
    for (const attribute of dom.attributesIn(node)) {
      const value = plain(attribute)
      if (value !== undefined) open += ` ${attribute.name}="${value.replace(/"/g, '&quot;')}"`
    }
    const inner = /^(?:textarea|select)$/.test(tag) ? '' : [...dom.nodesOf(node)].map(copy).join('')
    return `${open}>${inner}</${tag}>`
  }
  return short(copy(el).replace(/\s+/g, ' '), most.html)
}
/** What says most about how something looks, and the value that need not be told. */
const told: [string, RegExp][] = [
  ['display', /^block$/],
  ['position', /^static$/],
  ['width', /^auto$/],
  ['height', /^auto$/],
  ['margin', /^0px$/],
  ['padding', /^0px$/],
  ['gap', /^normal$/],
  ['flex-direction', /^row$/],
  ['justify-content', /^normal$/],
  ['align-items', /^normal$/],
  ['grid-template-columns', /^none$/],
  ['color', /^$/],
  ['background-color', /^rgba\(0, 0, 0, 0\)$/],
  ['border', /^0px/],
  ['border-radius', /^0px$/],
  ['box-shadow', /^none$/],
  ['opacity', /^1$/],
  ['font-family', /^$/],
  ['font-size', /^$/],
  ['font-weight', /^400$/],
  ['line-height', /^normal$/],
  ['letter-spacing', /^normal$/],
  ['text-align', /^start$/]
]
export function cssOf(el: Element) {
  const style = getComputedStyle(el)
  const parts = told.flatMap(([name, usual]) => {
    const value = style.getPropertyValue(name).trim()
    return !value || usual.test(value) ? [] : [`${name}: ${short(value, most.value)}`]
  })
  let text = ''
  for (const part of parts) if (text.length + part.length + 2 <= most.css) text += (text && '; ') + part
  return text
}
export function elementTarget(el: Element, ref: number): ElementTarget {
  const seen = boxOf(dom.rectOf(el))
  return {
    kind: 'element',
    ref,
    selector: selectorOf(el),
    tag: tagOf(el),
    words: wordsOf(el),
    html: htmlOf(el),
    attributes: attributesOf(el),
    css: cssOf(el),
    at: inDocument(seen),
    seen
  }
}
/** A part of the page with the element under its corner, which shows where it went when the page changes. */
export function partTarget(seen: Box, near: Element | undefined): PartTarget {
  const target: PartTarget = { kind: 'part', at: inDocument(seen), seen }
  if (!near) return target
  const spot = boxOf(dom.rectOf(near))
  target.near = {
    selector: selectorOf(near),
    tag: tagOf(near),
    words: wordsOf(near, most.fewWords),
    seen: spot,
    x: round(seen.x - spot.x),
    y: round(seen.y - spot.y)
  }
  return target
}
/** The colors that are seen most on the page. */
export function colorsOf(count: number) {
  const found = new Map<string, number>()
  const seen = [...dom.findAll('body, body *')].slice(0, 1500)
  for (const el of seen) {
    const style = getComputedStyle(el)
    for (const name of ['color', 'background-color']) {
      const color = hexOf(style.getPropertyValue(name))
      if (/^#[0-9a-f]{6}$/i.test(color)) found.set(color, (found.get(color) ?? 0) + 1)
    }
  }
  return [...found]
    .sort((a, b) => b[1] - a[1])
    .slice(0, count)
    .map(([color]) => color)
}
