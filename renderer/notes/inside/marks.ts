import type { Mark } from '../../../core/notes/commands'
import { overlap } from '../../../core/notes/draw'
import type { Box, Target } from '../../../core/notes/shape'
import { boxOf } from './describe'
import * as dom from './dom'
import { lines, made, put } from './layer'

/** Finds what a note is about, also after the page was loaded anew. */
export function finder(known: (ref: number) => Element | undefined) {
  const found = new WeakMap<Target, Element>()
  function search(selector: string, tag: string) {
    try {
      const el = dom.find(selector)
      return el && dom.tagOf(el) === tag ? el : undefined
    } catch {
      return undefined
    }
  }
  function elementOf(target: Target) {
    const before = found.get(target)
    if (before && dom.inPage(before)) return before
    const el =
      target.kind === 'element'
        ? ((target.ref && known(target.ref)) ?? search(target.selector, target.tag))
        : target.near && search(target.near.selector, target.near.tag)
    if (el) found.set(target, el)
    return el || undefined
  }
  /** Where it is in the window right now. */
  function spotOf(target: Target): Box {
    const el = elementOf(target)
    const rect = el && dom.inPage(el) ? boxOf(dom.rectOf(el)) : undefined
    if (rect && target.kind === 'element' && (rect.width || rect.height)) return rect
    if (rect && target.kind === 'part' && target.near)
      return { ...target.at, x: rect.x + target.near.x, y: rect.y + target.near.y }
    return { ...target.at, x: target.at.x - scrollX, y: target.at.y - scrollY }
  }
  return { elementOf, spotOf }
}
type Find = ReturnType<typeof finder>

/** The numbers of the notes that were kept, and what they belong to. */
export function marks(into: HTMLElement, find: Find) {
  let list: Mark[] = []
  let signs = new Map<string, HTMLElement>()
  function draw() {
    const view = { x: 0, y: 0, width: innerWidth, height: innerHeight }
    const parts: Element[] = []
    const strokes: Parameters<typeof lines>[0] = []
    const next = new Map<string, HTMLElement>()
    for (const mark of list) {
      const spots = mark.targets.map(find.spotOf)
      spots.forEach((spot, i) => {
        const part = mark.targets[i].kind === 'part'
        // One element says enough with its number. Everything further needs a frame to be seen.
        if ((!i && !part) || mark.drawn || !overlap(spot, view)) return
        const box = made('div', 'box')
        box.toggleAttribute(part ? 'data-part' : 'data-more', true)
        if (part) box.dataset.kept = ''
        put(box, spot)
        parts.push(box)
      })
      const [first] = mark.targets
      const dx = spots[0].x - first.at.x
      const dy = spots[0].y - first.at.y
      for (const stroke of mark.strokes)
        strokes.push({ stroke, dx: mark.drawn ? dx : -scrollX, dy: mark.drawn ? dy : -scrollY })
      if (!overlap(spots[0], view)) continue
      const sign = signs.get(mark.id) ?? made('b', 'mark')
      sign.textContent = String(mark.number)
      sign.style.left = Math.max(4, spots[0].x) + 'px'
      sign.style.top = Math.max(26, spots[0].y) + 'px'
      next.set(mark.id, sign)
    }
    signs = next
    into.replaceChildren(...parts, lines(strokes), ...signs.values())
  }
  const at = (x: number, y: number) =>
    [...signs].findLast(([, sign]) => {
      const { left, right, top, bottom } = sign.getBoundingClientRect()
      return x >= left && x <= right && y >= top && y <= bottom
    })?.[0]
  return {
    draw,
    at,
    set(next: Mark[]) {
      list = next
      draw()
    },
    light(id?: string) {
      for (const [x, sign] of signs) sign.toggleAttribute('data-over', x === id)
    },
    show(id: string) {
      const mark = list.find((x) => x.id === id)
      if (!mark) return false
      const el = find.elementOf(mark.targets[0])
      if (el) dom.scrollTo(el, { block: 'center', inline: 'nearest' })
      else scrollTo({ top: mark.targets[0].at.y - innerHeight / 2 })
      draw()
      const sign = signs.get(id)
      sign?.removeAttribute('data-flash')
      requestAnimationFrame(() => sign?.setAttribute('data-flash', ''))
      setTimeout(() => sign?.removeAttribute('data-flash'), 950)
      return true
    }
  }
}
