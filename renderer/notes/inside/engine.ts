import type { NoteCommand, NoteDo, NoteReply, scrollKeys } from '../../../core/notes/commands'
import { around, grown, overlap, touches } from '../../../core/notes/draw'
import { styleNames, type Box, type Size, type Stroke, type Target } from '../../../core/notes/shape'
import { hexOf } from '../../../core/looks/values'
import * as dom from './dom'
import { colorsOf, elementTarget, labelOf, partTarget } from './describe'
import { layer, lines, made, put } from './layer'
import { finder, marks } from './marks'
import { wardrobe } from './wear'

const padding = 8
const pressable = 'a[href],button,input,select,textarea,summary,[role=button],[role=link]'
type Spot = { x: number; y: number; from: Size }
const frame = () => new Promise<void>((ok) => requestAnimationFrame(() => ok()))
/** What was changed is on the screen. A page that is not shown has no frames to wait for. */
export const painted = () =>
  Promise.race([frame().then(frame), new Promise<void>((ok) => setTimeout(ok, 200))])

/**
 * The part of writing notes that has to be inside of a page: finding what lies under a spot, and drawing frames
 * that move along with it. It hears nothing and holds no words of the person.
 */
export function inside() {
  const refs = new Map<number, Element>()
  const numbers = new WeakMap<Element, number>()
  let count = 0
  const sheet = layer()
  const find = finder((ref) => refs.get(ref))
  const kept = marks(sheet.kept, find)
  const clothes = wardrobe()
  let targets: Target[] = []
  let strokes: Stroke[] = []
  let over: Element | undefined
  let quiet = false
  const trail = new WeakMap<Element, Element>()

  const isPdf = () => dom.kindOfPage() === 'application/pdf'
  /** The part of the page that is seen, which is less of it after zooming in with two fingers. */
  function view() {
    const seen = visualViewport
    if (!seen || Math.abs(seen.scale - 1) < 0.01)
      return { x: 0, y: 0, width: innerWidth, height: innerHeight }
    return { x: seen.offsetLeft, y: seen.offsetTop, width: seen.width, height: seen.height }
  }
  const scaleOf = (from: Size) => {
    const k = view().width / (from.width || 1)
    sheet.scale(Math.max(1, Math.min(6, k)))
    return k
  }
  function toPage({ x, y, from }: Spot): [number, number] {
    const k = scaleOf(from)
    const seen = view()
    return [seen.x + x * k, seen.y + y * k]
  }
  function toWindow(b: Box, from: Size): Box {
    const k = scaleOf(from)
    const seen = view()
    return { x: (b.x - seen.x) / k, y: (b.y - seen.y) / k, width: b.width / k, height: b.height / k }
  }
  function boxToPage(b: Box, from: Size): Box {
    const k = scaleOf(from)
    const [x, y] = toPage({ ...b, from })
    return { x, y, width: b.width * k, height: b.height * k }
  }

  // ── Finding ──────────────────────────────────────────────────────────────────────────
  const refOf = (el: Element) => {
    const known = numbers.get(el)
    if (known) return known
    numbers.set(el, ++count)
    refs.set(count, el)
    return count
  }
  const describe = (el: Element) => elementTarget(el, refOf(el))
  function elementAt(x: number, y: number) {
    if (isPdf()) return
    const el = dom.elementsAt(x, y).find((found) => found !== sheet.host)
    // The shapes inside of a drawing mean nothing to anybody.
    return el && (dom.around(el, 'svg') ?? el)
  }
  function within(area: Box, most: number) {
    const found: { el: Element; size: number }[] = []
    for (const el of dom.findAll('body *')) {
      const whole = dom.matches(el, pressable + ',svg,img,video,canvas')
      if (el === sheet.host || (!whole && dom.childrenOf(el).length) || !dom.visible(el)) continue
      const parent = dom.parentOf(el)
      if (parent && dom.around(parent, pressable + ',svg')) continue
      const { x, y, width, height } = dom.rectOf(el)
      const middle = { x: x + width / 2, y: y + height / 2, width: 0.01, height: 0.01 }
      if (overlap(middle, area)) found.push({ el, size: width * height })
    }
    return found
      .sort((a, b) => a.size - b.size)
      .slice(0, most)
      .map(({ el }) => el)
  }
  function step(ref: number, by: 'up' | 'down') {
    const el = refs.get(ref)
    if (!el || !dom.inPage(el)) return null
    if (by === 'up') {
      const up = dom.parentOf(el)
      if (!up || up === dom.root()) return null
      trail.set(up, el)
      return describe(up)
    }
    const back = trail.get(el)
    const size = (x: Element) => dom.rectOf(x).width * dom.rectOf(x).height
    const down =
      back && dom.parentOf(back) === el
        ? back
        : [...dom.childrenOf(el)]
            .filter((x) => x !== sheet.host && dom.visible(x))
            .sort((a, b) => size(b) - size(a))[0]
    return down ? describe(down) : null
  }

  // ── Drawing ──────────────────────────────────────────────────────────────────────────
  function drawOver() {
    const box = over && dom.inPage(over) ? dom.rectOf(over) : undefined
    sheet.over.hidden = !box || quiet
    if (!box || !over) return
    put(sheet.over, box)
    const style = getComputedStyle(over)
    const sides = ['top', 'right', 'bottom', 'left']
    const widths = (name: string) =>
      sides.map((x) => Math.max(0, parseFloat(style.getPropertyValue(`${name}-${x}`)) || 0))
    const [top, right, bottom, left] = widths('margin')
    const room = made('div', 'margin')
    Object.assign(room.style, {
      inset: `${-top}px ${-right}px ${-bottom}px ${-left}px`,
      borderWidth: `${top}px ${right}px ${bottom}px ${left}px`
    })
    const inner = made('div', 'padding')
    inner.style.borderWidth = widths('padding')
      .map((x) => x + 'px')
      .join(' ')
    const label = made('div', 'label')
    label.toggleAttribute('data-below', box.top < 30)
    label.append(made('span', '', labelOf(over)))
    label.append(made('span', '', `${Math.round(box.width)}×${Math.round(box.height)}`))
    sheet.over.replaceChildren(room, inner, label)
  }
  function drawDraft() {
    const boxes = targets.map((target, i) => {
      const box = made('div', 'box')
      box.toggleAttribute('data-part', target.kind === 'part')
      if (targets.length > 1) box.append(made('b', '', String(i + 1)))
      put(box, find.spotOf(target))
      return box
    })
    const moved = strokes.map((stroke) => ({ stroke, dx: -scrollX, dy: -scrollY }))
    sheet.draft.replaceChildren(...boxes, lines(moved))
  }
  function draw() {
    drawOver()
    drawDraft()
    kept.draw()
  }
  function strokeBoxes() {
    return strokes.map(({ points }) => {
      const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)]
      const [x, y] = [Math.min(...xs), Math.min(...ys)]
      const box = { x: x - scrollX, y: y - scrollY, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
      return grown(box, 6)
    })
  }
  const areas = () => [...targets.map(find.spotOf), ...strokeBoxes()]
  async function still(on: boolean) {
    quiet = on
    sheet.kept.hidden = on
    draw()
    await painted()
    const seen = view()
    const area = around(areas().filter((x) => overlap(grown(x, 1), seen)))
    if (!on || !area) return null
    const wide = grown(area, padding)
    const x = Math.max(seen.x, wide.x)
    const y = Math.max(seen.y, wide.y)
    return {
      x: (x - seen.x) / seen.width,
      y: (y - seen.y) / seen.height,
      width: (Math.min(seen.x + seen.width, wide.x + wide.width) - x) / seen.width,
      height: (Math.min(seen.y + seen.height, wide.y + wide.height) - y) / seen.height
    }
  }
  function scroll(by: (typeof scrollKeys)[number]) {
    if (by === 'home' || by === 'end') return scrollTo({ top: by === 'home' ? 0 : dom.root().scrollHeight })
    const page = innerHeight * 0.9
    const ways = {
      up: [0, -60],
      down: [0, 60],
      left: [-60, 0],
      right: [60, 0],
      pageUp: [0, -page],
      pageDown: [0, page]
    }
    const [x, y] = ways[by]
    scrollBy(x, y)
  }

  let waiting = 0
  const soon = () => {
    waiting ||= requestAnimationFrame(() => {
      waiting = 0
      draw()
    })
  }
  addEventListener('scroll', soon, { capture: true, passive: true })
  addEventListener('resize', soon)
  visualViewport?.addEventListener('scroll', soon)
  // Pages move their parts without telling anybody.
  const watch = setInterval(() => {
    sheet.keepUp()
    soon()
  }, 400)

  const works: {
    [K in NoteDo]: (c: Extract<NoteCommand, { do: K }>) => NoteReply<K> | Promise<NoteReply<K>>
  } = {
    over(c) {
      const [x, y] = toPage(c)
      const note = kept.at(x, y)
      over = note || !c.frame ? undefined : elementAt(x, y)
      kept.light(note)
      drawOver()
      return note ? { note } : {}
    },
    away() {
      over = undefined
      kept.light()
      drawOver()
      return null
    },
    pick(c) {
      const el = elementAt(...toPage(c))
      return el ? describe(el) : null
    },
    part(c) {
      const seen = boxToPage(c.box, c.from)
      return partTarget(seen, elementAt(seen.x + 1, seen.y + 1))
    },
    partAt({ box }) {
      const seen = { ...box, x: box.x - scrollX, y: box.y - scrollY }
      return partTarget(seen, elementAt(seen.x + 1, seen.y + 1))
    },
    inside: (c) => within(boxToPage(c.box, c.from), c.most).map(describe),
    again: (c) =>
      c.targets.map((target) => {
        const el = target.kind === 'element' && find.elementOf(target)
        return el ? refOf(el) : null
      }),
    step: ({ ref, by }) => step(ref, by),
    points: (c) =>
      c.points.map(([x, y]) => {
        const [px, py] = toPage({ x, y, from: c.from })
        return [Math.round((px + scrollX) * 10) / 10, Math.round((py + scrollY) * 10) / 10]
      }),
    draft(c) {
      targets = c.targets
      strokes = c.strokes
      over = undefined
      drawOver()
      drawDraft()
      const area = around(areas())
      return area ? toWindow(area, c.from) : null
    },
    touch(c) {
      const [x, y] = toPage(c)
      const k = scaleOf(c.from)
      const stroke = strokes.findLastIndex((s) => touches(s, [x + scrollX, y + scrollY], 10 * Math.max(1, k)))
      if (stroke >= 0) return { stroke }
      const spot = { x, y, width: 0.01, height: 0.01 }
      const target = targets.findLastIndex((t) => overlap(find.spotOf(t), spot))
      return target >= 0 ? { target } : {}
    },
    looks({ ref }) {
      const el = refs.get(ref)
      if (!el) return { values: {}, colors: [] }
      const style = getComputedStyle(el)
      const values = styleNames.map((name) => {
        const value = style.getPropertyValue(name).trim()
        return [name, (/color/.test(name) ? hexOf(value) : value).slice(0, 200)]
      })
      return { values: Object.fromEntries(values), colors: colorsOf(8) }
    },
    wear({ refs: wanted, styles }) {
      const elements = wanted.flatMap((ref) => refs.get(ref) ?? [])
      const refused = clothes.wear(elements, styles)
      draw()
      return refused
    },
    marks({ marks: list, ink, on, calm }) {
      sheet.paint(ink, on, calm)
      kept.set(list)
      return null
    },
    show: ({ id }) => kept.show(id),
    scroll({ by }) {
      scroll(by)
      return null
    },
    still: ({ on }) => still(on),
    facts: () => ({
      title: dom.titleOf().slice(0, 300),
      width: innerWidth,
      height: innerHeight,
      ratio: devicePixelRatio,
      x: scrollX,
      y: scrollY,
      pdf: isPdf()
    })
  }
  return {
    act: (command: NoteCommand) => (works[command.do] as (c: NoteCommand) => unknown)(command),
    stop() {
      clearInterval(watch)
      cancelAnimationFrame(waiting)
      removeEventListener('scroll', soon, { capture: true })
      removeEventListener('resize', soon)
      visualViewport?.removeEventListener('scroll', soon)
      clothes.undress()
      sheet.remove()
    }
  }
}
export type Inside = ReturnType<typeof inside>
