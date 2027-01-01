import { snap, type Guide } from '../../core/canvas/snap'
import {
  longestText,
  mostEdits,
  mostPicks,
  styleKeys,
  type Edit,
  type LookCommand,
  type Looked,
  type Picked,
  type StyleKey
} from '../../core/looks/edits'
import { hexOf, round } from '../../core/looks/values'

/** The number an element was given in the copy of a file that is shown. */
export const markName = 'data-shikaki-mark'

/** Changes how a page looks for as long as it is watched. Runs inside of it, apart from its own scripts. */
export type Looks = {
  /** Waits until there is something to tell. */
  next: () => Promise<Looked>
  act: (command: LookCommand) => void
  /** Everything is as it was before. */
  stop: () => void
}
type Shaped = HTMLElement | SVGSVGElement
type Written = { part: number; from: string; to: string; data: string; whole: boolean }
type Want = {
  styles: ReadonlyMap<StyleKey, string>
  texts: ReadonlyMap<Text, Written>
  picture?: { src: string; name: string }
  gone?: true
}
type Kept = { value: string; strong: string }
type Record = {
  el: Shaped
  id: number
  name: string
  words: string
  at: Edit['at']
  want: Want
  /** What stood in the element itself before anything was written there. */
  own: Map<string, Kept>
  styled: boolean
  /** What it looked like. */
  first: Map<StyleKey, string>
  strong: Set<StyleKey>
  sources: Map<Element, { [name: string]: string | null }>
  shown: string
}
type Step = { changes: { record: Record; before: Want; after: Want }[]; run?: number }
const nothing: Want = { styles: new Map(), texts: new Map() }
const isEmpty = (want: Want) => !want.styles.size && !want.texts.size && !want.picture && !want.gone

export function looks(paper: boolean): Looks {
  const records = new Map<Element, Record>()
  const undo: Step[] = []
  const redo: Step[] = []
  let picks: Record[] = []
  let hovered: Shaped | undefined
  let before = false
  let alt = false
  let ids = 0
  let runs = -1
  let over = false
  let trail: Shaped | undefined
  let typing:
    | {
        record: Record
        node: Text
        surface: HTMLElement
        lead: string
        tail: string
        from: string
        whole: boolean
      }
    | undefined
  let drag: { move: (e: PointerEvent) => void; done: (keep: boolean) => void } | undefined
  let guides: Guide[] = []
  let waiting: ((state: Looked) => void) | undefined
  let news = true
  let key: Looked['key']
  let big = 1

  // ── What is drawn over the page ──────────────────────────────────────────────────────
  const host = document.createElement('div')
  const shade = host.attachShadow({ mode: 'closed' })
  shade.innerHTML = `<style>
    :host{all:initial!important;position:fixed!important;inset:0!important;display:block!important;width:auto!important;height:auto!important;margin:0!important;padding:0!important;border:0!important;background:none!important;overflow:hidden!important;pointer-events:none!important;z-index:2147483647!important}
    div,span,i{position:absolute;box-sizing:border-box;font:11px/16px ui-sans-serif,system-ui,sans-serif;font-variant-numeric:tabular-nums}
    .over{border:1px solid #2f9e6b;background:rgba(47,158,107,.07)}
    .pick{border:calc(1.5px*var(--big)) solid #2f9e6b}
    .pick[data-first=false]{border-color:rgba(47,158,107,.55)}
    .pick[data-fixed=false]{border-color:#c07a1c;border-style:dashed}
    .size{background:#23784f;color:#fff;border-radius:4px;padding:0 6px;white-space:nowrap;transform:translate(-50%,5px);font-weight:560;zoom:var(--big)}
    .pull{width:9px;height:9px;margin:-5px;border-radius:50%;background:#fff;border:1.5px solid #2f9e6b;zoom:var(--big);pointer-events:auto;touch-action:none}
    .pull:after{content:"";position:absolute;inset:-6px}
    .line{background:#d5418b}
    .gap{background:#d5418b;color:#fff;border-radius:4px;padding:0 5px;white-space:nowrap;transform:translate(-50%,-50%);zoom:var(--big)}
    [hidden]{display:none}
  </style><div class="over" hidden></div><div class="boxes"></div><div class="lines"></div>
  <span class="size" hidden></span><i class="pull" data-pull="right" style="cursor:ew-resize" hidden></i><i class="pull" data-pull="bottom" style="cursor:ns-resize" hidden></i><i class="pull" data-pull="corner" style="cursor:nwse-resize" hidden></i>`
  const part = (name: string) => shade.querySelector<HTMLElement>(name)!
  const overBox = part('.over')
  const boxes = part('.boxes')
  const lines = part('.lines')
  const size = part('.size')
  const pulls = [...shade.querySelectorAll<HTMLElement>('.pull')]
  const set = (
    el: HTMLElement,
    at: { x: number; y: number; width?: number; height?: number },
    /** It grows with the scale, which its place must not do. */
    by = 1
  ) => {
    el.style.left = at.x / by + 'px'
    el.style.top = at.y / by + 'px'
    if (at.width !== undefined) el.style.width = at.width + 'px'
    if (at.height !== undefined) el.style.height = at.height + 'px'
  }
  let drawn = ''
  let frame = 0
  function draw() {
    if (over) return
    frame = requestAnimationFrame(draw)
    if (!host.isConnected && document.documentElement) mount()
    const shown = typing || before || drag ? undefined : hovered
    const rects = picks.map((x) => (x.el.isConnected ? x.el.getBoundingClientRect() : undefined))
    const lit = shown?.isConnected ? shown.getBoundingClientRect() : undefined
    const now = JSON.stringify([rects, lit, guides, alt, before, picks.map((x) => x.id), !!typing])
    if (now === drawn) return
    drawn = now
    overBox.hidden = !lit || picks.some((x) => x.el === shown)
    if (lit) set(overBox, lit)
    boxes.replaceChildren(
      ...rects.flatMap((rect, i) => {
        if (!rect || before) return []
        const box = document.createElement('div')
        box.className = 'pick'
        box.dataset.first = String(i === 0)
        box.dataset.fixed = String(fixed(picks[i].el))
        set(box, { x: rect.x - 2, y: rect.y - 2, width: rect.width + 4, height: rect.height + 4 })
        return [box]
      })
    )
    const [first] = rects
    const single = picks.length === 1 && first && !before && !typing && fixed(picks[0].el)
    size.hidden = !first || before || !!typing
    if (first) {
      size.textContent = `${round(first.width)} × ${round(first.height)}`
      const below = first.bottom + 26 * big < innerHeight
      const edge = 34 * big
      const at = {
        x: Math.max(edge, Math.min(innerWidth - edge, first.x + first.width / 2)),
        y: below ? first.bottom + 3 : Math.max(0, Math.min(innerHeight, first.bottom) - 28 * big)
      }
      set(size, at, big)
    }
    for (const pull of pulls) {
      pull.hidden = !single
      if (!first) continue
      const { pull: side } = pull.dataset
      // On something small the three would lie on top of each other.
      if (side === 'right' ? first.height < 34 * big : side === 'bottom' && first.width < 34 * big)
        pull.hidden = true
      const at = {
        x: side === 'bottom' ? first.x + first.width / 2 : first.right + 1,
        y: side === 'right' ? first.y + first.height / 2 : first.bottom + 1
      }
      set(pull, at, big)
    }
    lines.replaceChildren(...guides.map(guideLine), ...(alt && first && lit ? apart(first, lit) : []))
  }
  function guideLine({ axis, at, from, to }: Guide) {
    const line = document.createElement('div')
    line.className = 'line'
    set(
      line,
      axis === 'x'
        ? { x: at, y: from, width: 1, height: to - from }
        : { x: from, y: at, width: to - from, height: 1 }
    )
    return line
  }
  /** How far two things are from each other, on every side that says something. */
  function apart(a: DOMRect, b: DOMRect) {
    const found: HTMLElement[] = []
    const inner = b.x <= a.x && b.y <= a.y && b.right >= a.right && b.bottom >= a.bottom
    const tell = (across: boolean, from: number, to: number, at: number) => {
      const gap = to - from
      if (gap < 1) return
      found.push(guideLine({ axis: across ? 'y' : 'x', at, from, to }))
      const label = document.createElement('span')
      label.className = 'gap'
      label.textContent = String(round(gap))
      set(label, across ? { x: from + gap / 2, y: at } : { x: at, y: from + gap / 2 }, big)
      found.push(label)
    }
    const midX = Math.max(a.x, Math.min(a.right, b.x + b.width / 2))
    const midY = Math.max(a.y, Math.min(a.bottom, b.y + b.height / 2))
    if (inner) {
      tell(true, b.x, a.x, a.y + a.height / 2)
      tell(true, a.right, b.right, a.y + a.height / 2)
      tell(false, b.y, a.y, a.x + a.width / 2)
      tell(false, a.bottom, b.bottom, a.x + a.width / 2)
    } else {
      tell(true, a.right, b.x, midY)
      tell(true, b.right, a.x, midY)
      tell(false, a.bottom, b.y, midX)
      tell(false, b.bottom, a.y, midX)
    }
    return found
  }
  function mount() {
    host.style.setProperty('--big', String(big))
    host.popover = 'manual'
    document.documentElement.append(host)
    // Above dialogs of the page as well, as far as they are open already.
    host.showPopover()
  }

  // ── What can be changed ──────────────────────────────────────────────────────────────
  const css = (el: Element, name: string) => getComputedStyle(el).getPropertyValue(name).trim()
  const markOf = (el: Element) => {
    const value = el.getAttribute(markName)
    return value && /^\d+$/.test(value) ? Number(value) : undefined
  }
  /** Parts that the scripts of a file made are not in the file. */
  const fixed = (el: Element) =>
    !paper ||
    (markOf(el) !== undefined && document.querySelectorAll(`[${markName}="${markOf(el)}"]`).length === 1)
  function shaped(node: EventTarget | null | undefined): Shaped | undefined {
    let el = node instanceof Element ? node : undefined
    const svg = el?.closest('svg')
    if (svg) for (el = svg; el.parentElement?.closest('svg');) el = el.parentElement.closest('svg')!
    if (!el || el === host || el === document.documentElement || !el.isConnected) return
    if (el.closest('head,script,style,noscript,template')) return
    return el instanceof HTMLElement || el instanceof SVGSVGElement ? el : undefined
  }
  const texts = (el: Element) => [...el.childNodes].filter((x): x is Text => x.nodeType === Node.TEXT_NODE)
  const firstText = (el: Element): Text | undefined => {
    if (/^(?:textarea|select|svg|iframe|canvas|video|audio|object)$/i.test(el.tagName)) return
    return (
      texts(el).find((x) => x.data.trim()) ??
      [...el.children].map((x) => (shaped(x) ? firstText(x) : undefined)).find((x) => !!x)
    )
  }
  function nameOf(el: Element) {
    const parts: string[] = []
    for (
      let n: Element | null = el;
      n && n !== document.documentElement && parts.length < 5;
      n = n.parentElement
    ) {
      const plain = (x: string) => !!x && x.length < 60 && !/[a-f0-9]{20,}|@/i.test(x)
      const tag = n.tagName.toLowerCase()
      if (plain(n.id)) {
        parts.unshift(tag + '#' + CSS.escape(n.id))
        break
      }
      const classes = [...n.classList]
        .filter(plain)
        .slice(0, 3)
        .map((x) => '.' + CSS.escape(x))
        .join('')
      const same = [...(n.parentElement?.children ?? [])].filter((x) => x.tagName === n!.tagName)
      const twins = same.length > 1 && same.some((x) => x !== n && x.className === n!.className)
      parts.unshift(tag + classes + (twins ? `:nth-of-type(${same.indexOf(n) + 1})` : ''))
    }
    return parts.join(' > ').slice(0, 400)
  }
  function recordOf(el: Shaped): Record {
    const known = records.get(el)
    if (known) return known
    const { x, y, width, height } = el.getBoundingClientRect()
    const record: Record = {
      el,
      id: ++ids,
      name: nameOf(el),
      words: (el instanceof HTMLElement ? el.innerText : (el.textContent ?? ''))
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 80),
      at: {
        x: Math.round(x + scrollX),
        y: Math.round(y + scrollY),
        width: Math.round(width),
        height: Math.round(height)
      },
      want: nothing,
      own: new Map(),
      styled: el.hasAttribute('style'),
      first: new Map(),
      strong: new Set(),
      sources: new Map(),
      shown: ''
    }
    records.set(el, record)
    return record
  }

  // ── Changing and taking back ─────────────────────────────────────────────────────────
  function keep(record: Record, name: string) {
    if (record.own.has(name)) return
    const { style } = record.el
    record.own.set(name, { value: style.getPropertyValue(name), strong: style.getPropertyPriority(name) })
  }
  function restore(record: Record) {
    const { el } = record
    for (const [name, { value, strong }] of record.own) {
      if (value) el.style.setProperty(name, value, strong)
      else el.style.removeProperty(name)
    }
    record.own.clear()
    record.strong.clear()
    if (!record.styled && !el.getAttribute('style')) el.removeAttribute('style')
    for (const [node, { from }] of record.want.texts) if (node.data !== from) node.data = from
    for (const [source, attributes] of record.sources)
      for (const [name, value] of Object.entries(attributes))
        if (value === null) source.removeAttribute(name)
        else source.setAttribute(name, value)
    record.sources.clear()
  }
  /** Only where a rule of the page would win the change has to be stronger than usual. */
  function put(record: Record, name: string, value: string) {
    const { el } = record
    keep(record, name)
    el.style.setProperty(name, value)
    const plain = css(el, name)
    el.style.setProperty(name, value, 'important')
    if (css(el, name) !== plain) return true
    el.style.setProperty(name, value)
    return false
  }
  function paint(record: Record, want: Want) {
    // What is written there now was written for the last wish, whose texts have to be put back first.
    restore(record)
    record.want = want
    if (before || isEmpty(want)) return
    const { el } = record
    const still = {
      value: el.style.getPropertyValue('transition'),
      strong: el.style.getPropertyPriority('transition')
    }
    if (want.styles.size) el.style.setProperty('transition', 'none', 'important')
    for (const [name, value] of want.styles) if (put(record, name, value)) record.strong.add(name)
    if (want.gone) {
      keep(record, 'display')
      el.style.setProperty('display', 'none', 'important')
    }
    if (want.styles.size) {
      if (still.value) el.style.setProperty('transition', still.value, still.strong)
      else el.style.removeProperty('transition')
    }
    for (const [node, { data }] of want.texts) node.data = data
    if (want.picture && el instanceof HTMLImageElement) {
      const swap = (source: Element, name: string, value: string | null) => {
        const old = record.sources.get(source) ?? {}
        old[name] ??= source.getAttribute(name)
        record.sources.set(source, old)
        if (value === null) source.removeAttribute(name)
        else source.setAttribute(name, value)
      }
      swap(el, 'srcset', null)
      swap(el, 'src', want.picture.src)
      for (const source of el.closest('picture')?.querySelectorAll('source') ?? [])
        swap(source, 'srcset', null)
    }
  }
  function commit(changes: Step['changes'], run?: number) {
    const real = changes.filter((x) => x.before !== x.after)
    if (!real.length) return
    const last = undo.at(-1)
    const same =
      run !== undefined &&
      last?.run === run &&
      last.changes.length === real.length &&
      last.changes.every((x, i) => x.record === real[i].record)
    if (same) last.changes.forEach((x, i) => (x.after = real[i].after))
    else undo.push({ changes: real, run })
    if (undo.length > 200) undo.shift()
    redo.length = 0
    for (const { record, after } of real) paint(record, after)
    tell()
  }
  const wish = (record: Record, next: Partial<Want>): Want => ({ ...record.want, ...next })
  /** The value it had by itself is no change. */
  function styled(record: Record, wanted: Partial<{ [K in StyleKey]: string }>): Want {
    const styles = new Map(record.want.styles)
    for (const name of styleKeys) {
      const value = wanted[name]
      if (value === undefined) continue
      if (!record.first.has(name)) record.first.set(name, css(record.el, name))
      if (
        value === '' ||
        value === record.first.get(name) ||
        (value === '0px 0px' && record.first.get(name) === 'none')
      )
        styles.delete(name)
      else if (safe(name, value)) styles.set(name, value)
    }
    return wish(record, { styles })
  }
  const safe = (name: string, value: string) =>
    !/url\s*\(|image-set|expression|[;{}!\\]/i.test(value) && CSS.supports(name, value)
  const room = (list: Record[]) => {
    const changed = [...records.values()].filter((x) => !isEmpty(x.want)).length
    return list.filter(
      (x, i) => fixed(x.el) && x.el.isConnected && (!isEmpty(x.want) || changed + i < mostEdits)
    )
  }
  function restyle(
    list: Record[],
    wanted: (x: Record) => Partial<{ [K in StyleKey]: string }>,
    run?: number
  ) {
    show()
    commit(
      room(list).map((record) => {
        const next = { ...wanted(record) }
        const flat =
          css(record.el, 'display') === 'inline' &&
          (['width', 'height', 'translate'] as const).some((x) => next[x]) &&
          !/^(?:img|svg|video|canvas|iframe|input|button|select|textarea)$/i.test(record.el.tagName)
        // A piece of running text has no size of its own.
        if (flat) next.display ??= 'inline-block'
        return { record, before: record.want, after: styled(record, next) }
      }),
      run
    )
  }
  function step(from: Step[], to: Step[], side: 'before' | 'after') {
    const last = from.pop()
    if (!last) return
    show()
    to.push({ ...last, run: undefined })
    for (const change of last.changes) paint(change.record, change[side])
    const back = last.changes.map((x) => x.record).filter((x) => !x.want.gone)
    if (back.length) picks = back.slice(0, mostPicks)
    tell()
  }
  function show(as = false) {
    if (before === as) return
    before = as
    for (const record of records.values()) paint(record, record.want)
    tell()
  }

  // ── Telling the window ───────────────────────────────────────────────────────────────
  const colors = palette()
  function palette() {
    const seen = new Map<string, number>()
    const count = (value: string, weight: number) => {
      const hex = hexOf(value)
      if (/^#[0-9a-f]{6}$/.test(hex)) seen.set(hex, (seen.get(hex) ?? 0) + weight)
    }
    let n = 0
    for (const el of document.body?.querySelectorAll('*') ?? []) {
      if (n++ > 1500) break
      const style = getComputedStyle(el)
      if (firstOwn(el)) count(style.color, 1)
      count(style.backgroundColor, 2)
      if (parseFloat(style.borderTopWidth)) count(style.borderTopColor, 1)
    }
    return [...seen]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 14)
      .map(([x]) => x)
  }
  function firstOwn(el: Element) {
    for (const x of el.childNodes) if (x.nodeType === Node.TEXT_NODE && x.nodeValue?.trim()) return true
    return false
  }
  function describe({ el, id, name, words }: Record): Picked {
    const own = fixed(el)
    return {
      id,
      name,
      words,
      up: !!shaped(el.parentElement),
      down: [...el.children].some((x) => shaped(x)),
      text: own && !!firstText(el),
      picture: own && el instanceof HTMLImageElement && !(paper && el.closest('picture')),
      row: /flex|grid/.test(css(el, 'display')),
      ...(paper && { fixed: own })
    }
  }
  const editOf = (record: Record): Edit => {
    const { el, id, name, words, at, want, first, strong } = record
    return {
      id,
      name,
      words,
      at,
      ...(paper && { mark: markOf(el) }),
      styles: [...want.styles].map(([key, to]) => ({
        key,
        from: (first.get(key) ?? '').slice(0, 300),
        to: to.slice(0, 300),
        strong: strong.has(key)
      })),
      texts: [...want.texts.values()].slice(0, mostPicks).map(({ part, from, to, whole }) => ({
        part,
        from: from.slice(0, 20000),
        to,
        ...(whole && { whole })
      })),
      ...(want.picture && { picture: { from: record.shown, to: want.picture.name } }),
      ...(want.gone && { gone: true })
    }
  }
  function state(): Looked {
    picks = picks.filter((x) => x.el.isConnected)
    const [first] = picks
    const values: Looked['values'] = {}
    if (first)
      for (const name of styleKeys) {
        const value = css(first.el, name).slice(0, 600)
        if (picks.every((x) => x === first || css(x.el, name) === value)) values[name] = value
      }
    const gone = (el: Element) => {
      for (let n = el.parentElement; n; n = n.parentElement) if (records.get(n)?.want.gone) return true
      return false
    }
    const told: Looked = {
      picks: picks.map(describe),
      values,
      changed: first ? [...first.want.styles.keys()] : [],
      edits: [...records.values()]
        .filter((x) => !isEmpty(x.want) && x.el.isConnected && !gone(x.el))
        .map(editOf),
      undo: undo.length > 0,
      redo: redo.length > 0,
      typing: !!typing,
      before,
      colors,
      ...(key && { key })
    }
    key = undefined
    return told
  }
  function tell() {
    news = true
    const go = waiting
    if (!go) return
    waiting = undefined
    // Dragging tells many times in one frame.
    requestAnimationFrame(() => {
      news = false
      go(state())
    })
  }

  // ── Writing ──────────────────────────────────────────────────────────────────────────
  function write(node: Text, point?: { x: number; y: number }) {
    const el = shaped(node.parentElement)
    if (!el || !fixed(el)) return
    finish(true)
    show()
    const record = recordOf(el)
    picks = [record]
    // Line ends and indents of the source are no part of what is read.
    const loose = !/pre|break-spaces/.test(css(el, 'white-space-collapse') + css(el, 'white-space'))
    const [lead] = loose ? /^\s*/.exec(node.data)! : ['']
    const [tail] = loose ? /\s*$/.exec(node.data)! : ['']
    const inner = node.data.slice(lead.length, node.data.length - tail.length || undefined)
    const surface = document.createElement('span')
    surface.textContent = loose ? inner.replace(/\s+/g, ' ') : inner
    surface.setAttribute('contenteditable', 'plaintext-only')
    surface.setAttribute('spellcheck', 'false')
    for (const [name, value] of Object.entries({
      display: 'inline',
      position: 'static',
      float: 'none',
      margin: '0',
      padding: '0',
      border: '0',
      outline: 'none',
      background: 'none',
      opacity: '1',
      transform: 'none',
      color: 'inherit',
      font: 'inherit',
      'letter-spacing': 'inherit',
      'text-transform': 'inherit',
      'min-width': '1px',
      cursor: 'text',
      'pointer-events': 'auto',
      'user-select': 'text',
      'white-space': loose ? 'pre-wrap' : 'inherit'
    }))
      surface.style.setProperty(name, value, 'important')
    const from = surface.textContent ?? ''
    node.replaceWith(surface)
    typing = { record, node, surface, lead, tail, from, whole: !loose }
    surface.focus({ preventScroll: true })
    const spot = point && document.caretPositionFromPoint(point.x, point.y)
    const selection = getSelection()
    if (spot && surface.contains(spot.offsetNode)) selection?.collapse(spot.offsetNode, spot.offset)
    else selection?.selectAllChildren(surface)
    tell()
  }
  function finish(keepIt: boolean) {
    if (!typing) return
    const { record, node, surface, lead, tail, from, whole } = typing
    typing = undefined
    const had = from.includes('\u00a0')
    let to = (surface.textContent ?? '').slice(0, longestText)
    if (!had) to = to.replace(/\u00a0/g, ' ')
    // The page may have drawn itself anew meanwhile.
    if (!surface.isConnected) return tell()
    surface.replaceWith(node)
    getSelection()?.removeAllRanges()
    if (!keepIt || to === from) return tell()
    const known = record.want.texts.get(node)
    const written = new Map(record.want.texts)
    const first = known?.from ?? node.data
    const data = lead + to + tail
    if (data === first) written.delete(node)
    else
      written.set(node, { part: known?.part ?? texts(record.el).indexOf(node), from: first, to, data, whole })
    commit([{ record, before: record.want, after: wish(record, { texts: written }) }])
  }

  // ── The hand of the person ───────────────────────────────────────────────────────────
  const mine = (e: Event) => e.target === host
  const inText = (e: Event) => !!typing && e.composedPath().includes(typing.surface)
  function hold(e: Event) {
    if (mine(e)) return
    if (!inText(e)) e.preventDefault()
    e.stopImmediatePropagation()
  }
  function pick(el: Shaped | undefined, more = false) {
    show()
    if (!el || el === document.body) {
      if (!more) picks = []
      return tell()
    }
    const record = recordOf(el)
    if (!more) picks = [record]
    else if (picks.includes(record)) picks = picks.filter((x) => x !== record)
    else if (picks.length < mostPicks) picks = [...picks, record]
    trail = undefined
    tell()
  }
  const outer = (el: Shaped) =>
    el instanceof HTMLElement && el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth || 1 : 1
  function shift(record: Record) {
    const [x = 0, y = 0] = css(record.el, 'translate')
      .split(' ')
      .map((n) => parseFloat(n) || 0)
    return { x, y }
  }
  /** On a page things can be put elsewhere, to show what is meant. A file would break at other widths. */
  function moving(e: PointerEvent) {
    const list = picks.filter((x) => fixed(x.el))
    const run = runs--
    const start = { x: e.clientX, y: e.clientY }
    const from = list.map((x) => ({ x: shift(x), box: x.el.getBoundingClientRect(), scale: outer(x.el) }))
    const taken = new Set(list.map((x) => x.el as Element))
    const near = [list[0]?.el.parentElement, ...(list[0]?.el.parentElement?.children ?? [])]
      .filter((x): x is Element => !!x && !taken.has(x) && x !== host)
      .slice(0, 60)
      .map((x) => x.getBoundingClientRect())
      .filter((x) => x.width && x.height)
    let on = false
    drag = {
      move: (at) => {
        let dx = at.clientX - start.x
        let dy = at.clientY - start.y
        if (!on && Math.hypot(dx, dy) < 4) return
        on = true
        if (at.shiftKey) {
          if (Math.abs(dx) > Math.abs(dy)) dy = 0
          else dx = 0
        }
        const { box } = from[0]
        const met = at.altKey
          ? { dx: 0, dy: 0, guides: [] }
          : snap({ x: box.x + dx, y: box.y + dy, width: box.width, height: box.height }, near, 5)
        guides = met.guides
        restyle(
          list,
          (x) => {
            const old = from[list.indexOf(x)]
            const go = (n: number, by: number) => round(n + by / old.scale) + 'px'
            return { translate: `${go(old.x.x, dx + met.dx)} ${go(old.x.y, dy + met.dy)}` }
          },
          run
        )
      },
      done: (keepIt) => ended(keepIt, run)
    }
  }
  function pulling(e: PointerEvent, side: string) {
    const [record] = picks
    if (!record) return
    const { el } = record
    const run = runs--
    const box = el.getBoundingClientRect()
    const scale = outer(el)
    const style = getComputedStyle(el)
    const sum = (...names: string[]) =>
      names.reduce((n, x) => n + (parseFloat(style.getPropertyValue(x)) || 0), 0)
    const content = style.boxSizing !== 'border-box'
    const less = {
      width: content ? sum('padding-left', 'padding-right', 'border-left-width', 'border-right-width') : 0,
      height: content ? sum('padding-top', 'padding-bottom', 'border-top-width', 'border-bottom-width') : 0
    }
    const start = { x: e.clientX, y: e.clientY }
    drag = {
      move: (at) => {
        let width = box.width + (side === 'bottom' ? 0 : at.clientX - start.x)
        let height = box.height + (side === 'right' ? 0 : at.clientY - start.y)
        if (at.shiftKey && side === 'corner') {
          const by = Math.max(width / box.width, height / box.height)
          width = box.width * by
          height = box.height * by
        }
        const write = (n: number, gone: number) => Math.max(0, Math.round(n / scale - gone)) + 'px'
        restyle(
          [record],
          () => ({
            ...(side !== 'bottom' && { width: write(width, less.width) }),
            ...(side !== 'right' && { height: write(height, less.height) })
          }),
          run
        )
      },
      done: (keepIt) => ended(keepIt, run)
    }
  }
  function ended(keepIt: boolean, run: number) {
    drag = undefined
    guides = []
    if (!keepIt && undo.at(-1)?.run === run) {
      step(undo, redo, 'before')
      redo.pop()
    }
    tell()
  }
  function down(e: PointerEvent) {
    if (!e.isTrusted || mine(e)) return
    if (inText(e)) return e.stopImmediatePropagation()
    hold(e)
    finish(true)
    if (e.button !== 0) return
    window.focus()
    const el = shaped(e.composedPath()[0] ?? e.target)
    if (e.shiftKey) return pick(el, true)
    if (!el || !picks.some((x) => x.el === el)) pick(el)
    if (el && el !== document.body && !paper) moving(e)
  }
  function moved(e: PointerEvent) {
    if (!e.isTrusted) return
    if (drag) {
      hold(e)
      return drag.move(e)
    }
    alt = e.altKey
    if (inText(e)) return e.stopImmediatePropagation()
    hovered = mine(e) ? undefined : shaped(e.composedPath()[0] ?? e.target)
    if (hovered === document.body) hovered = undefined
    hold(e)
  }
  function up(e: PointerEvent) {
    if (!e.isTrusted) return
    drag?.done(true)
    hold(e)
  }
  function twice(e: MouseEvent) {
    if (!e.isTrusted || mine(e)) return
    if (inText(e)) return e.stopImmediatePropagation()
    hold(e)
    const el = shaped(e.composedPath()[0] ?? e.target)
    if (!el) return
    const point = { x: e.clientX, y: e.clientY }
    const under = document.caretPositionFromPoint(point.x, point.y)?.offsetNode
    const node = under instanceof Text && under.data.trim() && el.contains(under) ? under : firstText(el)
    if (node) write(node, point)
  }
  function pressed(e: KeyboardEvent) {
    if (!e.isTrusted) return
    if (e.key === 'Alt') alt = true
    const main = e.metaKey || e.ctrlKey
    const letter = e.key.toLowerCase()
    if (main && letter === 's') {
      hold(e)
      finish(true)
      key = 'save'
      return tell()
    }
    if (typing) {
      e.stopImmediatePropagation()
      if (e.isComposing) return
      if (e.key === 'Escape' || (e.key === 'Enter' && !e.shiftKey)) {
        e.preventDefault()
        finish(e.key === 'Enter')
      }
      return
    }
    if (e.key === 'Escape') {
      hold(e)
      if (drag) return drag.done(false)
      if (before) return show()
      if (picks.length) return pick(undefined)
      key = 'leave'
      return tell()
    }
    if (main && (letter === 'z' || letter === 'y')) {
      hold(e)
      return act({ do: letter === 'y' || e.shiftKey ? 'redo' : 'undo' })
    }
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    if (main || !picks.length) return
    if (e.key === 'Enter' || e.key === 'Delete' || e.key === 'Backspace') {
      hold(e)
      return act({ do: e.key === 'Enter' ? (e.shiftKey ? 'up' : 'write') : 'remove' })
    }
    if (arrow && !paper) {
      hold(e)
      const by = e.shiftKey ? 10 : 1
      nudging = Date.now() - nudged < 800 ? nudging : runs--
      nudged = Date.now()
      restyle(
        picks,
        (x) => {
          const now = shift(x)
          return { translate: `${round(now.x + arrow[0] * by)}px ${round(now.y + arrow[1] * by)}px` }
        },
        nudging
      )
    }
  }
  let nudged = 0
  let nudging = 0
  const released = (e: KeyboardEvent) => {
    if (e.key === 'Alt') alt = false
    if (typing) e.stopImmediatePropagation()
  }
  const left = () => {
    hovered = undefined
    alt = false
  }
  for (const pull of pulls)
    pull.addEventListener('pointerdown', (e) => {
      if (!e.isTrusted || e.button !== 0) return
      e.preventDefault()
      e.stopPropagation()
      finish(true)
      pulling(e, pull.dataset.pull!)
    })

  function act(command: LookCommand) {
    if (over) return
    // Neither of the two ends the writing: one may come late, and nobody asked for the other.
    if (command.do !== 'style' && command.do !== 'scale') finish(true)
    switch (command.do) {
      case 'style': {
        const { on } = command
        const list = on ? [...records.values()].filter((x) => on.includes(x.id)) : picks
        return restyle(list, () => command.set, command.run)
      }
      case 'picture': {
        const [record] = room(picks.slice(0, 1))
        if (!(record?.el instanceof HTMLImageElement)) return
        const { currentSrc, src } = record.el
        const shown = currentSrc || src
        if (!record.want.picture)
          record.shown = shown.startsWith('data:')
            ? 'data:'
            : (URL.parse(shown)?.pathname.split('/').pop() ?? '').slice(0, 300)
        show()
        const picture = { src: command.src, name: command.name }
        return commit([{ record, before: record.want, after: wish(record, { picture }) }])
      }
      case 'pick': {
        const record = [...records.values()].find((x) => x.id === command.id)
        if (!record?.el.isConnected) return
        record.el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        return pick(record.el)
      }
      case 'scale':
        big = command.by
        host.style.setProperty('--big', String(big))
        drawn = ''
        return
      case 'before':
        return show(command.on)
      case 'undo':
        return step(undo, redo, 'before')
      case 'redo':
        return step(redo, undo, 'after')
      case 'up': {
        const from = picks[0]?.el
        const to = shaped(from?.parentElement)
        if (!from || !to) return
        picks = [recordOf(to)]
        trail = from
        return tell()
      }
      case 'down': {
        const from = picks[0]?.el
        if (!from) return
        const to =
          trail && from.contains(trail)
            ? shaped([...from.children].find((x) => x.contains(trail!)))
            : [...from.children].map(shaped).find((x) => !!x)
        if (to) picks = [recordOf(to)]
        return tell()
      }
      case 'remove': {
        show()
        const list = room(picks).filter((x) => x.el !== document.body)
        commit(list.map((record) => ({ record, before: record.want, after: wish(record, { gone: true }) })))
        picks = []
        return tell()
      }
      case 'reset':
        show()
        return commit(
          picks
            .map((record) => ({ record, before: record.want, after: nothing }))
            .filter((x) => !isEmpty(x.before))
        )
      case 'clear': {
        show()
        const list = [...records.values()].filter((x) => !isEmpty(x.want))
        return commit(list.map((record) => ({ record, before: record.want, after: nothing })))
      }
      case 'write': {
        const node = picks[0] && firstText(picks[0].el)
        if (node) write(node)
        return
      }
      case 'none':
        return pick(undefined)
    }
  }

  const heard: [string, (e: never) => void][] = [
    ['pointerdown', down],
    ['pointermove', moved],
    ['pointerup', up],
    ['pointercancel', up],
    ['dblclick', twice],
    ['keydown', pressed],
    ['keyup', released],
    ...[
      'mousedown',
      'mousemove',
      'mouseup',
      'mouseover',
      'mouseout',
      'pointerover',
      'pointerout',
      'click',
      'auxclick',
      'contextmenu',
      'dragstart',
      'submit',
      'touchstart',
      'touchend'
    ].map((x): [string, (e: never) => void] => [x, hold])
  ]
  for (const [name, fn] of heard)
    window.addEventListener(name, fn as EventListener, { capture: true, passive: false })
  document.addEventListener('pointerleave', left)
  window.addEventListener('blur', left)
  mount()
  draw()

  return {
    next: () =>
      new Promise((ok) => {
        waiting = ok
        if (news) tell()
      }),
    act,
    stop() {
      if (over) return
      finish(false)
      drag = undefined
      over = true
      cancelAnimationFrame(frame)
      for (const [name, fn] of heard) window.removeEventListener(name, fn as EventListener, { capture: true })
      document.removeEventListener('pointerleave', left)
      window.removeEventListener('blur', left)
      for (const record of records.values()) restore(record)
      host.remove()
    }
  }
}
