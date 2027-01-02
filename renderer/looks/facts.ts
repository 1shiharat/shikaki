import { saidFrom } from '../../core/looks/between'
import type { Axis } from '../../core/looks/size'
import { styleKeys, type Picked, type Styles } from '../../core/looks/edits'
import { hexOf, parts } from '../../core/looks/values'

/** An element, or a drawing as a whole. */
export type Shaped = HTMLElement | SVGSVGElement
export const css = (el: Element, name: string) => getComputedStyle(el).getPropertyValue(name).trim()
const px = (style: CSSStyleDeclaration, ...names: string[]) =>
  names.reduce((n, x) => n + (parseFloat(style.getPropertyValue(x)) || 0), 0)
export const replacedTag =
  /^(?:img|svg|video|canvas|iframe|object|embed|input|button|select|textarea|meter|progress)$/i

/** Pictures stand in values by a number, so that nobody but this side can name an address. */
export function addresses(paper: boolean) {
  const all: { src: string; name: string }[] = []
  const written = (src: string) => (paper ? saidFrom(src, location.href) : src)
  /** For people, who would not read a picture that is written out. */
  const nameOf = (src: string) => (/^(?:data|blob):/.test(src) ? 'data:' : written(src).slice(0, 1000))
  function add(src: string, name = nameOf(src)) {
    const at = all.findIndex((x) => x.src === src && x.name === name)
    return at < 0 ? all.push({ src, name }) - 1 : at
  }
  const swap = (value: string, to: (x: { src: string; name: string }) => string) =>
    value.replace(
      /url\(#(\d+)\)/g,
      (_, n: string) => `url("${to(all[Number(n)]).replace(/["\\\n]/g, '\\$&')}")`
    )
  return {
    add,
    /** The way it stands in a file. Nothing where only this page knows it. */
    written: (n: number) => (!all[n] || all[n].src.startsWith('blob:') ? undefined : written(all[n].src)),
    of: (value: string) => all[Number(/url\(#(\d+)\)/.exec(value)?.[1] ?? NaN)],
    hide: (value: string) =>
      value.replace(
        /url\("((?:[^"\\]|\\.)*)"\)/g,
        (_, src: string) => `url(#${add(src.replace(/\\(.)/g, '$1'))})`
      ),
    /** The way the browser needs it. */
    open: (value: string) => swap(value, (x) => x.src),
    /** The way a person or a file says it. */
    say: (value: string) => swap(value, (x) => x.name),
    /** Nothing but those numbers names a picture. */
    safe: (value: string) =>
      !/url\s*\(|image-set|expression|[;{}!\\]/i.test(
        value.replace(/url\(#(\d+)\)/g, (x, n: string) => (all[Number(n)] ? '' : x))
      )
  }
}
export type Addresses = ReturnType<typeof addresses>

/** Everything that can be changed about it, the way it is right now. */
export function valuesOf(el: Shaped, pictures: Addresses) {
  const style = getComputedStyle(el)
  const written = el.computedStyleMap()
  const values: Styles = {}
  for (const name of styleKeys) {
    const length = name === 'width' || name === 'height'
    const value = (length && written.get(name)?.toString()) || style.getPropertyValue(name).trim()
    values[name] = name === 'background-image' ? pictures.hide(value) : value
  }
  return values
}
const inside = (box: Element, style: CSSStyleDeclaration) => ({
  width: Math.max(0, box.clientWidth - px(style, 'padding-left', 'padding-right')),
  height: Math.max(0, box.clientHeight - px(style, 'padding-top', 'padding-bottom'))
})
/** How large the part of a grid is that something stands in. 0 where that cannot be told from its lines alone. */
function track(el: Element, grid: CSSStyleDeclaration, room: { width: number; height: number }, axis: Axis) {
  const wide = axis === 'width'
  const own = getComputedStyle(el)
  const lines = (wide ? grid.gridTemplateColumns : grid.gridTemplateRows).split(' ').map(parseFloat)
  const gap = parseFloat(wide ? grid.columnGap : grid.rowGap) || 0
  const length = (list: number[]) => list.reduce((sum, n) => sum + n + gap, -gap)
  const handed = wide ? grid.justifyContent : grid.alignContent
  const even = /^(?:normal|stretch|start|left|flex-start)$/.test(handed)
  if (
    lines.some(Number.isNaN) ||
    grid.direction === 'rtl' ||
    (!even && Math.abs(length(lines) - room[axis]) > 1)
  )
    return 0
  const above = el.parentElement!
  const [box, outer] = [el.getBoundingClientRect(), above.getBoundingClientRect()]
  const by = above instanceof HTMLElement && above.offsetWidth ? outer.width / above.offsetWidth : 1
  const from = wide
    ? (box.left - outer.left) / by - px(grid, 'border-left-width', 'padding-left') + above.scrollLeft
    : (box.top - outer.top) / by - px(grid, 'border-top-width', 'padding-top') + above.scrollTop
  let first = 0
  for (let at = 0, i = 0; i < lines.length; at += lines[i++] + gap) if (at <= from + 1) first = i
  const [start, end] = wide ? [own.gridColumnStart, own.gridColumnEnd] : [own.gridRowStart, own.gridRowEnd]
  const many = /span (\d+)/.exec(`${start} ${end}`)?.[1] ?? Number(end) - Number(start)
  return length(lines.slice(first, first + (Number(many) > 0 ? Number(many) : 1)))
}
/** How round its corners are to be seen, whatever that was written in and however little room there is. */
export function rounded(el: Shaped) {
  const style = getComputedStyle(el)
  const { width, height } = measured(el).box
  const [a, b, c, d] = (['top-left', 'top-right', 'bottom-right', 'bottom-left'] as const).map((x) => {
    const [one] = style.getPropertyValue(`border-${x}-radius`).split(' ')
    const n = parseFloat(one) || 0
    return one.endsWith('%') ? (n * width) / 100 : n
  })
  const fits = Math.min(1, width / (a + b), width / (d + c), height / (a + d), height / (b + c))
  return [a, b, c, d].map((n) => (fits < 1 ? n * fits : n))
}
export function measured(
  el: Shaped
): Pick<Picked, 'box' | 'less' | 'loose' | 'parent' | 'block' | 'inner' | 'flow' | 'children'> {
  const style = getComputedStyle(el)
  const rect = el.getBoundingClientRect()
  const content = style.boxSizing !== 'border-box'
  const own = {
    width: px(style, 'padding-left', 'padding-right', 'border-left-width', 'border-right-width'),
    height: px(style, 'padding-top', 'padding-bottom', 'border-top-width', 'border-bottom-width')
  }
  const less = content ? own : { width: 0, height: 0 }
  const length = (axis: 'width' | 'height') => {
    const n = parseFloat(style[axis])
    return Math.round((Number.isFinite(n) ? n + less[axis] : rect[axis]) * 100) / 100
  }
  const above = el.parentElement ?? document.documentElement
  const around = getComputedStyle(above)
  const room = inside(above, around)
  function block() {
    if (style.position === 'fixed') {
      const { clientWidth: width, clientHeight: height } = document.documentElement
      return { width, height: height && innerHeight }
    }
    if (style.position === 'absolute' && el instanceof HTMLElement) {
      const from = el.offsetParent ?? document.documentElement
      return { width: from.clientWidth, height: from.clientHeight }
    }
    if (/grid/.test(around.display))
      return { width: track(el, around, room, 'width'), height: track(el, around, room, 'height') }
    // A share of a height that comes from what is in it counts for nothing.
    const given = above.computedStyleMap().get('height')?.toString() ?? 'auto'
    return { width: room.width, height: /^(?:auto|.*-content)$/.test(given) ? 0 : room.height }
  }
  const children = [...el.children].filter((x) => x.getClientRects().length)
  const [a, b] = children.map((x) => x.getBoundingClientRect())
  return {
    box: { width: length('width'), height: length('height') },
    less,
    loose: /^(?:absolute|fixed)$/.test(style.position) || style.float !== 'none',
    parent: {
      display: around.display,
      direction: around.flexDirection,
      align: around.alignItems,
      justify: around.justifyItems,
      font: parseFloat(around.fontSize) || 16,
      ...room
    },
    block: block(),
    inner: inside(el, style),
    flow: b && b.top >= a.bottom - 1 ? 'column' : 'row',
    children: children.length
  }
}
export function edgesOf(el: Shaped, name: 'margin' | 'padding', by: number) {
  const style = getComputedStyle(el)
  const at = (side: string) => Math.max(0, px(style, `${name}-${side}`) * by)
  return { top: at('top'), right: at('right'), bottom: at('bottom'), left: at('left') }
}

/** Small pictures of pictures, as far as the page is allowed to look into them itself. */
export function thumbs(changed: () => void) {
  const all = new Map<string, { src: string; width: number; height: number; broken: boolean }>()
  function drawn(image: HTMLImageElement) {
    const { naturalWidth: width, naturalHeight: height } = image
    const found = { src: '', width, height, broken: image.complete && !width }
    if (!width) return found
    const canvas = document.createElement('canvas')
    canvas.width = 128
    canvas.height = 96
    const by = Math.max(128 / width, 96 / height)
    try {
      canvas
        .getContext('2d')!
        .drawImage(image, (128 - width * by) / 2, (96 - height * by) / 2, width * by, height * by)
      found.src = canvas.toDataURL('image/webp', 0.8)
    } catch {
      // It comes from elsewhere, and only the browser may see it.
      found.src = ''
    }
    return found
  }
  const keep = (src: string, image: HTMLImageElement) => {
    if (all.size > 60) all.clear()
    const found = drawn(image)
    all.set(src, found)
    return found
  }
  return {
    image(el: HTMLImageElement) {
      const src = el.currentSrc || el.src
      const known = all.get(src)
      if (known) return known
      if (el.complete) return keep(src, el)
      el.addEventListener('load', changed, { once: true })
      el.addEventListener('error', changed, { once: true })
    },
    address(src: string) {
      const known = all.get(src)
      if (known) return known
      const empty = { src: '', width: 0, height: 0, broken: false }
      all.set(src, empty)
      const image = new Image()
      image.onload = image.onerror = () => {
        keep(src, image)
        changed()
      }
      image.src = src
      return empty
    }
  }
}

/** The colors and the typefaces a page uses, most used first. */
export function habits() {
  const colors = new Map<string, number>()
  const fonts = new Map<string, number>()
  const count = (value: string, weight: number) => {
    const hex = hexOf(value)
    if (/^#[0-9a-f]{6}$/.test(hex)) colors.set(hex, (colors.get(hex) ?? 0) + weight)
  }
  let n = 0
  for (const el of document.body?.querySelectorAll('*') ?? []) {
    if (n++ > 1500) break
    const style = getComputedStyle(el)
    if ([...el.childNodes].some((x) => x.nodeType === Node.TEXT_NODE && x.nodeValue?.trim())) {
      count(style.color, 1)
      const [family = ''] = parts(style.fontFamily, ',')
      const name = family.replace(/^["']|["']$/g, '').slice(0, 200)
      if (name) fonts.set(name, (fonts.get(name) ?? 0) + 1)
    }
    count(style.backgroundColor, 2)
    if (parseFloat(style.borderTopWidth)) count(style.borderTopColor, 1)
  }
  const most = (from: Map<string, number>, many: number) =>
    [...from]
      .sort((a, b) => b[1] - a[1])
      .slice(0, many)
      .map(([x]) => x)
  return { colors: most(colors, 24), fonts: most(fonts, 40) }
}
