import type { StyleKey } from '../../core/looks/edits'
import { css, type Shaped } from './facts'

/** What an element was made to be, and what its `style` said before. */
export type Meant = {
  el: Shaped
  name: string
  mark: number
  styles: readonly StyleKey[]
  own: ReadonlyMap<string, { value: string; strong: string }>
  texts: readonly { to: string; whole: boolean }[]
  picture?: string
  gone: boolean
}
type Said = Map<string, string>
function said(style: string | null | undefined) {
  const { style: list } = document.createElement('i')
  list.cssText = style ?? ''
  const found: Said = new Map()
  for (const name of list)
    found.set(name, `${list.getPropertyValue(name)}${list.getPropertyPriority(name) && ' !important'}`)
  return found
}
/** Single letters of a change, such as both directions of `overflow`. */
const of = (name: string, keys: readonly StyleKey[]) =>
  keys.some((key) => name === key || name.startsWith(key + '-'))
const wordsOf = (el: Element, whole: boolean) => {
  const text = [...el.childNodes]
    .map((x) => (x instanceof Text || x.nodeType === 3 ? x.nodeValue : x.nodeName === 'BR' ? '\n' : '\0'))
    .join('')
  return whole ? text : text.replace(/[\t\n\r ]+/g, ' ')
}
/** Reads for a moment what an element looks like with another `style`, without anything moving there. */
function tried<T>(el: Shaped, style: string, read: () => T) {
  const now = el.getAttribute('style')
  const quiet = (text: string) => {
    el.setAttribute('style', text)
    el.style.setProperty('transition', 'none', 'important')
  }
  quiet(style)
  const found = read()
  quiet(now ?? '')
  css(el, 'color')
  if (now === null) el.removeAttribute('style')
  else el.setAttribute('style', now)
  return found
}
/**
 * Reads a file that was just written, and compares it with what is on screen. `copy` is that file, and `base` the
 * one it came from, both with the numbers of their elements. Answers what would not look the way it does here.
 */
export function unlike(copy: string, base: string, list: readonly Meant[]) {
  const read = new DOMParser()
  const [now, old] = [copy, base].map((x) => read.parseFromString(x, 'text/html'))
  const wrong: { name: string; what: string }[] = []
  for (const { el, name, mark, styles, own, texts, picture, gone } of list) {
    const missing = (what: string) => wrong.push({ name, what })
    const at = `[data-shikaki-mark="${mark}"]`
    const [next, was] = [now.querySelector(at), old.querySelector(at)]
    if (gone || !next || !was) {
      if (!gone || next) missing('')
      continue
    }
    for (const { to, whole } of texts) {
      const plain = whole ? to : to.replace(/[\t\n\r ]+/g, ' ').trim()
      if (!wordsOf(next, whole).includes(plain)) missing('text')
    }
    if (picture !== undefined) {
      const src = next.getAttribute('src')
      const lead = (x: string) => URL.parse(x, location.href)?.href
      if (src === null || lead(src) !== lead(picture) || next.hasAttribute('srcset')) missing('picture')
    }
    if (!styles.length) continue
    const before = said(was.getAttribute('style'))
    const after = said(next.getAttribute('style'))
    for (const key of new Set([...before.keys(), ...after.keys()]))
      if (!of(key, styles) && before.get(key) !== after.get(key)) missing(key)
    // What the scripts of the page wrote there is no part of the file, and counts on both sides.
    const live = document.createElement('i').style
    live.cssText = el.getAttribute('style') ?? ''
    for (const [key, { value, strong }] of own)
      if (value) live.setProperty(key, value, strong)
      else live.removeProperty(key)
    const scripted = [...said(live.cssText)].filter(([key, x]) => !of(key, styles) && before.get(key) !== x)
    const wanted = styles.map((key) => css(el, key))
    const found = tried(
      el,
      [next.getAttribute('style') ?? '', ...scripted.map((x) => x.join(': '))].join('; '),
      () => styles.map((key) => css(el, key))
    )
    styles.forEach((key, i) => void (wanted[i] !== found[i] && missing(key)))
  }
  return wrong
}
