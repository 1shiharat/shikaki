import { around, snap, type Guide } from '../../core/canvas/snap'
import {
  linesOf,
  longestText,
  longestValue,
  mostEdits,
  mostPicks,
  styleKeys,
  type Alignment,
  type Edit,
  type Kept,
  type LookCommand,
  type Looked,
  type Picked,
  type StyleKey,
  type Styles
} from '../../core/looks/edits'
import { lengthOf, type Axis } from '../../core/looks/size'
import { hexOf, parts, round } from '../../core/looks/values'
import {
  addresses,
  css,
  edgesOf,
  habits,
  measured,
  replacedTag,
  rounded,
  thumbs,
  valuesOf,
  type Shaped
} from './facts'
import { unlike } from './alike'
import { corners, frames, pullNames } from './frames'

/** The number an element was given in the copy of a file that is shown. */
export const markName = 'data-shikaki-mark'

/** Changes how a page looks for as long as it is watched. Runs inside of it, apart from its own scripts. */
export type Looks = {
  /** Waits until there is something to tell. */
  next: () => Promise<Looked>
  act: (command: LookCommand) => void
  /** Everything as it is at this very moment, with what was still being written. */
  settle: () => Looked
  /** What of a file that was just written would not look the way it does here. */
  check: (copy: string, base: string) => { name: string; what: string }[]
  /** Everything is as it was before. */
  stop: () => void
}
type Written = { part: number; from: string; to: string; data: string; whole: boolean }
type Want = {
  styles: ReadonlyMap<StyleKey, string>
  texts: ReadonlyMap<Text, Written>
  /** What the person hid for a while. It belongs to the same steps as everything else. */
  kept: Kept
  picture?: { src: string; name: string }
  gone?: true
}
type Old = { value: string; strong: string }
type Record = {
  el: Shaped
  id: number
  name: string
  words: string
  at: Edit['at']
  want: Want
  /** What stood in the element itself before anything was written there. */
  own: Map<string, Old>
  styled: boolean
  /** What it looked like before anything around it or in it was changed. */
  first: Styles
  /** How far the page had moved it itself. */
  base: string
  strong: Set<StyleKey>
  sources: Map<Element, { [name: string]: string | null }>
  shown: string
  /** Lines that were begun in a text, next to the text they belong to. */
  added: ChildNode[]
}
type Step = {
  changes: { record: Record; before: Want; after: Want }[]
  run?: number
  /** What could be done again before it. */
  ahead?: Step[]
}
const nothing: Want = { styles: new Map(), texts: new Map(), kept: {} }
const isEmpty = (want: Want) => !want.styles.size && !want.texts.size && !want.picture && !want.gone

export function looks(paper: boolean): Looks {
  const records = new Map<Element, Record>()
  const undo: Step[] = []
  const redo: Step[] = []
  let picks: Record[] = []
  let hovered: Shaped | undefined
  /** What the pointer is on in the list of the panel. */
  let pointed: Shaped | undefined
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
  let drag: { move: (e: PointerEvent) => void; done: (keep: boolean) => void; hides?: boolean } | undefined
  let guides: Guide[] = []
  let waiting: ((state: Looked) => void) | undefined
  let news = true
  let turn = 0
  let key: Looked['key']
  let ratio = false
  let label: string | undefined
  const pictures = addresses(paper)
  /** Pictures whose address was told already. */
  const named = new Set<number>()
  /** How large the page was when it was read what everything looked like before. */
  let extent = { width: innerWidth, height: innerHeight }
  const shots = thumbs(() => tell())
  /** Beginnings of lines that were not in the page. */
  const extra = new WeakSet<Node>()

  // ── What is drawn over the page ──────────────────────────────────────────────────────
  const lens = frames()
  const { host } = lens
  let frame = 0
  /** The sizes that were told last. */
  let sized = ''
  let seen = 0
  const sizes = () => picks.map(({ el }) => [el.clientWidth, el.clientHeight]).join() + innerWidth
  /** The page also changes by itself: with its width, and when something in it arrives late. */
  function measure(now: number) {
    if (now - seen < 250 || drag) return
    seen = now
    if (sizes() !== sized) tell()
  }
  function draw(now = 0) {
    if (over) return
    frame = requestAnimationFrame(draw)
    measure(now)
    if (!host.isConnected && document.documentElement) lens.mount()
    const quiet = !!typing || before
    const shown = quiet || drag ? undefined : (pointed ?? hovered)
    const live = picks.filter((x) => x.el.isConnected)
    const rects = live.map((x) => x.el.getBoundingClientRect())
    const [first] = live
    const single = live.length === 1 && !quiet && fixed(first.el)
    const [rect] = rects
    const wide = single && rect.width > 20 && rect.height > 20
    const pulls = !single
      ? []
      : pullNames.filter(
          (x) =>
            // In a file there is no moving, so nothing can grow to the left.
            (!paper || !/[nw]/.test(x)) && (wide || x === 'se')
        )
    lens.draw({
      picks: before ? [] : live.map((x, i) => ({ rect: rects[i], fixed: fixed(x.el) })),
      over:
        shown?.isConnected && !live.some((x) => x.el === shown) ? shown.getBoundingClientRect() : undefined,
      all: live.length > 1 && !quiet ? around(rects) : undefined,
      guides,
      apart:
        alt && first && !quiet && !drag
          ? {
              to: hovered?.isConnected && hovered !== first.el ? hovered.getBoundingClientRect() : undefined,
              margin: edgesOf(first.el, 'margin', outer(first.el)),
              padding: edgesOf(first.el, 'padding', outer(first.el))
            }
          : undefined,
      pulls,
      round:
        single && !drag?.hides && rect.width > 56 && rect.height > 56 && (hovered === first.el || drag)
          ? rounded(first.el).map((n) => n * outer(first.el))
          : undefined,
      label: quiet ? undefined : label
    })
  }

  // ── What can be changed ──────────────────────────────────────────────────────────────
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
  const texts = (el: Element) =>
    [...el.childNodes].filter((x): x is Text => x.nodeType === Node.TEXT_NODE && !extra.has(x))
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
  const firstly = (first: Styles) => ({
    first: { ...first, translate: '0px 0px' },
    base: first.translate ?? 'none'
  })
  /** Nothing goes over slowly from one look into another while it is read. */
  function still<T>(list: Shaped[], read: () => T) {
    const old = list.map(({ style }) => [
      style.getPropertyValue('transition'),
      style.getPropertyPriority('transition')
    ])
    const bare = list.map((x) => !x.hasAttribute('style'))
    for (const { style } of list) style.setProperty('transition', 'none', 'important')
    const found = read()
    list.forEach((el, i) => {
      css(el, 'color')
      const [value, strong] = old[i]
      if (value) el.style.setProperty('transition', value, strong)
      else el.style.removeProperty('transition')
      if (bare[i] && !el.getAttribute('style')) el.removeAttribute('style')
    })
    return found
  }
  /** At another width other rules count, so everything was something else before. */
  function renew() {
    if ((innerWidth === extent.width && innerHeight === extent.height) || typing || drag) return
    extent = { width: innerWidth, height: innerHeight }
    const list = [...records.values()].filter((x) => x.el.isConnected)
    const changed = list.filter((x) => !isEmpty(x.want))
    const old = before
    still(
      list.map((x) => x.el),
      () => {
        before = true
        for (const x of changed) paint(x, x.want)
        for (const x of list) Object.assign(x, firstly(valuesOf(x.el, pictures)))
        before = old
        for (const x of changed) paint(x, x.want)
      }
    )
  }
  function recordOf(el: Shaped): Record {
    renew()
    const known = records.get(el)
    if (known) return known
    // What is changed around it would look as if it had always been so.
    const around = [...records.values()].filter((x) => !isEmpty(x.want) && x.el.contains(el))
    if (around.length && !before) {
      before = true
      for (const x of around) paint(x, x.want)
    }
    const first = valuesOf(el, pictures)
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
      ...firstly(first),
      strong: new Set(),
      sources: new Map(),
      shown: '',
      added: []
    }
    if (around.length && before) {
      before = false
      for (const x of around) paint(x, x.want)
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
    for (const x of record.added) x.remove()
    record.added = []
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
  function put(record: Record, name: StyleKey, wanted: string) {
    const { el } = record
    const value = name === 'translate' ? added(record.base, wanted) : pictures.open(wanted)
    keep(record, name)
    el.style.setProperty(name, value)
    const plain = css(el, name)
    el.style.setProperty(name, value, 'important')
    if (css(el, name) !== plain) return true
    el.style.setProperty(name, value)
    return false
  }
  /** How far the page moved it, and how far it is moved on from there. */
  function added(base: string, more: string) {
    if (base === 'none') return more
    const [x, y = '0px', ...z] = parts(base, ' ')
    const [dx, dy = '0px'] = more.split(' ')
    const sum = (a: string, b: string) => (/^0(?:px)?$/.test(a) ? b : b === '0px' ? a : `calc(${a} + ${b})`)
    return [sum(x, dx), sum(y, dy), ...z].join(' ')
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
    // A width of an edge only shows once it has a kind, and that may have come after it.
    for (const [name, value] of want.styles)
      if (name.startsWith('border') && !record.strong.has(name) && put(record, name, value))
        record.strong.add(name)
    if (want.gone) {
      keep(record, 'display')
      el.style.setProperty('display', 'none', 'important')
    }
    if (want.styles.size) {
      if (still.value) el.style.setProperty('transition', still.value, still.strong)
      else el.style.removeProperty('transition')
    }
    for (const [node, { data, whole }] of want.texts) {
      const [first, ...more] = whole ? [data] : data.split('\n')
      node.data = first
      let last: ChildNode = node
      for (const line of more) {
        const next = [document.createElement('br'), document.createTextNode(line)]
        last.after(...next)
        last = next[1]
        for (const x of next) extra.add(x)
        record.added.push(...next)
      }
    }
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
  const equal = (a: Want, b: Want) =>
    a.gone === b.gone &&
    a.picture === b.picture &&
    a.texts === b.texts &&
    JSON.stringify([[...a.styles].sort(), Object.entries(a.kept).filter(([, x]) => x)]) ===
      JSON.stringify([[...b.styles].sort(), Object.entries(b.kept).filter(([, x]) => x)])
  /** What changes nothing is no step to take back. */
  function commit(changes: Step['changes'], run?: number) {
    const real = changes.filter((x) => !equal(x.before, x.after))
    if (!real.length) return
    const last = undo.at(-1)
    if (run !== undefined && last?.run === run)
      for (const x of real) {
        const known = last.changes.find((y) => y.record === x.record)
        if (known) known.after = x.after
        else last.changes.push(x)
      }
    else undo.push({ changes: real, run, ahead: run === undefined ? undefined : [...redo] })
    if (undo.length > 200) undo.shift()
    redo.length = 0
    for (const { record, after } of real) paint(record, after)
    tell()
  }
  const wish = (record: Record, next: Partial<Want>): Want => ({ ...record.want, ...next })
  /** Whether it is the same without this, next to everything else that is changed about it. */
  function idle(record: Record, styles: ReadonlyMap<StyleKey, string>, name: StyleKey) {
    const { el, want } = record
    const look = (from: ReadonlyMap<StyleKey, string>) => {
      paint(record, { ...want, styles: from })
      return css(el, name)
    }
    return still([el], () => {
      const same = look(styles) === look(new Map([...styles].filter(([x]) => x !== name)))
      paint(record, want)
      return same
    })
  }
  /** The value it has by itself is no change. */
  function styled(record: Record, wanted: Styles, kept?: Kept): Want {
    const styles = new Map(record.want.styles)
    const likely: StyleKey[] = []
    for (const name of styleKeys) {
      const value = wanted[name]
      const first = record.first[name] ?? ''
      // Half of a value would take the place of the whole one.
      if (value === undefined || first.length > longestValue) continue
      if (value === '') styles.delete(name)
      else if (safe(name, value)) {
        styles.set(name, value)
        if (alike(name, value, first)) likely.push(name)
      }
    }
    for (const name of likely) if (idle(record, styles, name)) styles.delete(name)
    return wish(record, { styles, kept: { ...record.want.kept, ...kept } })
  }
  const alike = (name: string, a: string, b: string) =>
    a === b || (name.endsWith('color') && hexOf(a) === hexOf(b))
  const safe = (name: string, value: string) =>
    value.length <= longestValue && pictures.safe(value) && CSS.supports(name, pictures.open(value))
  const able = (list: Record[]) => {
    const changed = [...records.values()].filter((x) => !isEmpty(x.want)).length
    return list.filter(
      (x, i) => fixed(x.el) && x.el.isConnected && (!isEmpty(x.want) || changed + i < mostEdits)
    )
  }
  function restyle(
    list: Record[],
    wanted: (x: Record) => Styles | undefined,
    run?: number,
    kept?: (x: Record) => Kept | undefined
  ) {
    show()
    renew()
    commit(
      able(list).map((record) => {
        const next = { ...wanted(record) }
        const flat =
          css(record.el, 'display') === 'inline' &&
          (['width', 'height', 'translate', 'rotate', 'scale'] as const).some((x) => next[x]) &&
          !replacedTag.test(record.el.tagName)
        // A piece of running text has no size of its own.
        if (flat) next.display ??= 'inline-block'
        return { record, before: record.want, after: styled(record, next, kept?.(record)) }
      }),
      run
    )
  }
  function step(from: Step[], to: Step[], side: 'before' | 'after') {
    const last = from.pop()
    if (!last) return
    show()
    to.push({ changes: last.changes })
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
  const { colors, fonts } = habits()
  function photoOf({ el, want, shown }: Record): Picked['photo'] {
    const image = el instanceof HTMLImageElement
    if (image && paper && el.closest('picture')) return
    if (image) {
      const seen = shots.image(el) ?? { src: '', width: 0, height: 0, broken: false }
      return {
        ...seen,
        name: want.picture?.name ?? (shown || fileOf(el)),
        kind: 'image',
        changed: !!want.picture
      }
    }
    const behind = pictures.of(pictures.hide(css(el, 'background-image')))
    if (!behind) return
    return {
      ...shots.address(behind.src),
      name: behind.name.split(/[?#]/)[0].split('/').pop()!.slice(0, 300),
      kind: 'background',
      changed: want.styles.has('background-image')
    }
  }
  const fileOf = ({ currentSrc, src }: HTMLImageElement) => {
    const shown = currentSrc || src
    return shown.startsWith('data:')
      ? 'data:'
      : (URL.parse(shown)?.pathname.split('/').pop() ?? '').slice(0, 300)
  }
  function describe(record: Record): Picked {
    const { el, id, name, words, want, first } = record
    const own = fixed(el)
    const values = valuesOf(el, pictures)
    values.translate = want.styles.get('translate') ?? '0px 0px'
    for (const key of styleKeys) if ((values[key]?.length ?? 0) > longestValue) delete values[key]
    return {
      id,
      name,
      words,
      up: !!shaped(el.parentElement),
      down: [...el.children].some((x) => shaped(x)),
      text: own && !!firstText(el),
      replaced: replacedTag.test(el.tagName),
      ...(paper && { fixed: own }),
      values,
      was: Object.fromEntries(
        [...want.styles.keys()].map((x) => [x, (first[x] ?? '').slice(0, longestValue)])
      ),
      kept: want.kept,
      ...measured(el),
      photo: own ? photoOf(record) : undefined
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
        from: pictures.say(first[key] ?? '').slice(0, longestValue),
        to: pictures.say(to).slice(0, longestValue),
        strong: strong.has(key),
        ...(paper && { css: to, was: first[key] })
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
  /** What is changed, except for what went together with something around it. */
  function changes() {
    const gone = (el: Element) => {
      for (let n = el.parentElement; n; n = n.parentElement) if (records.get(n)?.want.gone) return true
      return false
    }
    return [...records.values()].filter((x) => !isEmpty(x.want) && x.el.isConnected && !gone(x.el))
  }
  /** The addresses of pictures that were not told yet. */
  function addressed(edits: Edit[]) {
    const images: NonNullable<Looked['images']> = []
    for (const { css = '' } of edits.flatMap((x) => x.styles))
      for (const [, found] of css.matchAll(/url\(#(\d+)\)/g)) {
        const n = Number(found)
        const src = named.has(n) ? undefined : pictures.written(n)
        // No file this is written into could hold a longer one.
        if (src === undefined || src.length > 3_000_000) continue
        named.add(n)
        images.push({ n, src })
      }
    return images
  }
  function state(): Looked {
    renew()
    picks = picks.filter((x) => x.el.isConnected)
    sized = sizes()
    const edits = changes()
      .map(editOf)
      // The point something would grow from says nothing as long as it does not grow.
      .filter((x) => x.gone || x.picture || x.texts.length || linesOf(x).length)
    const images = paper ? addressed(edits) : []
    const told: Looked = {
      turn: ++turn,
      picks: picks.map(describe),
      edits,
      ...(images.length && { images }),
      undo: undo.length > 0,
      redo: redo.length > 0,
      typing: !!typing,
      before,
      colors,
      fonts,
      view: {
        width: innerWidth,
        height: innerHeight,
        rem: parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      },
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
    const known = record.want.texts.get(node)
    const said = known?.data ?? node.data
    const [lead] = loose ? /^\s*/.exec(said)! : ['']
    const [tail] = loose ? /\s*$/.exec(said)! : ['']
    const inner = said.slice(lead.length, said.length - tail.length || undefined)
    const surface = document.createElement('span')
    surface.textContent = loose && !known ? inner.replace(/\s+/g, ' ') : inner
    // The lines that were begun in it are in the surface now.
    for (const x of record.added) x.remove()
    record.added = []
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
    if (!keepIt || to === from) {
      if (record.want.texts.size) paint(record, record.want)
      return tell()
    }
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
  /** How much larger everything around it makes it. */
  const outer = (el: Shaped): number => {
    const { box } = measured(el)
    const by = parts(css(el, 'scale'), ' ')[0]
    const seen =
      el instanceof HTMLElement && el.offsetWidth && box.width ? el.getBoundingClientRect().width : 0
    // What turns has a wider frame, which says nothing about its size.
    return seen && css(el, 'rotate') === 'none' ? seen / box.width / (Number(by) || 1) || 1 : 1
  }
  function shift(record: Record) {
    const [x = 0, y = 0] = (record.want.styles.get('translate') ?? '')
      .split(' ')
      .map((n) => parseFloat(n) || 0)
    return { x, y }
  }
  const shifted = (x: number, y: number) => ({ translate: `${round(x, 100)}px ${round(y, 100)}px` })
  /** What stands in something else that is moved goes along by itself. */
  const movable = () => picks.filter((x) => fixed(x.el) && !picks.some((y) => y !== x && y.el.contains(x.el)))
  /** On a page things can be put elsewhere, to show what is meant. A file would break at other widths. */
  function moving(e: PointerEvent, still?: () => void) {
    const list = movable()
    const run = runs--
    const start = { x: e.clientX, y: e.clientY }
    const from = list.map((x) => ({ x: shift(x), box: x.el.getBoundingClientRect(), scale: outer(x.el) }))
    const whole = around(from.map((x) => x.box))
    const taken = new Set(list.map((x) => x.el as Element))
    const near = [list[0]?.el.parentElement, ...(list[0]?.el.parentElement?.children ?? [])]
      .filter((x): x is Element => !!x && !taken.has(x) && x !== host)
      .slice(0, 60)
      .map((x) => x.getBoundingClientRect())
      .filter((x) => x.width && x.height)
    let on = false
    drag = {
      hides: true,
      move: (at) => {
        let dx = at.clientX - start.x
        let dy = at.clientY - start.y
        if (!whole || (!on && Math.hypot(dx, dy) < 4)) return
        on = true
        if (at.shiftKey) {
          if (Math.abs(dx) > Math.abs(dy)) dy = 0
          else dx = 0
        }
        const met = at.altKey
          ? { dx: 0, dy: 0, guides: [] }
          : snap({ x: whole.x + dx, y: whole.y + dy, width: whole.width, height: whole.height }, near, 5)
        // Along a line that was held on to there is nothing to meet beside it.
        if (at.shiftKey) {
          if (dx) met.dy = 0
          else met.dx = 0
          met.guides = met.guides.filter((x) => (x.axis === 'x') === !!dx)
        }
        guides = met.guides
        restyle(
          list,
          (x) => {
            const old = from[list.indexOf(x)]
            return shifted(old.x.x + (dx + met.dx) / old.scale, old.x.y + (dy + met.dy) / old.scale)
          },
          run
        )
      },
      done: (keepIt) => {
        if (!on && keepIt) still?.()
        ended(keepIt, run)
      }
    }
  }
  function pulling(e: PointerEvent, side: string) {
    const [record] = picks
    if (!record) return
    const { el } = record
    const run = runs--
    const seen = el.getBoundingClientRect()
    const was = describe(record)
    const scale = outer(el)
    const start = { x: e.clientX, y: e.clientY }
    const across = side.includes('e') ? 1 : side.includes('w') ? -1 : 0
    const down = side.includes('s') ? 1 : side.includes('n') ? -1 : 0
    drag = {
      hides: true,
      move: (at) => {
        let width = Math.max(1, was.box.width + (across * (at.clientX - start.x)) / scale)
        let height = Math.max(1, was.box.height + (down * (at.clientY - start.y)) / scale)
        const held = ratio !== at.shiftKey
        if (held && was.box.width && was.box.height) {
          const by =
            across && down
              ? Math.max(width / was.box.width, height / was.box.height)
              : across
                ? width / was.box.width
                : height / was.box.height
          width = was.box.width * by
          height = was.box.height * by
        }
        const length = (axis: Axis, n: number) => lengthOf(was, axis, Math.round(n), 'px')
        restyle(
          [record],
          () => ({
            ...((across || held) && length('width', width)),
            ...((down || held) && length('height', height))
          }),
          run
        )
        if (paper || (across >= 0 && down >= 0)) return
        // The side across from the hand stays where it is, whatever the page does with the new size.
        const next = el.getBoundingClientRect()
        const now = shift(record)
        const dx = across < 0 ? (seen.right - next.right) / scale : 0
        const dy = down < 0 ? (seen.bottom - next.bottom) / scale : 0
        if (Math.abs(dx) > 0.1 || Math.abs(dy) > 0.1)
          restyle([record], () => shifted(now.x + dx, now.y + dy), run)
      },
      done: (keepIt) => ended(keepIt, run)
    }
  }
  function bending(e: PointerEvent, corner: number) {
    const [record] = picks
    if (!record) return
    const run = runs--
    const old = rounded(record.el)
    const { box } = measured(record.el)
    const most = Math.min(box.width, box.height) / 2
    const scale = outer(record.el)
    const start = { x: e.clientX, y: e.clientY }
    const [x, y] = [corner === 0 || corner === 3 ? 1 : -1, corner < 2 ? 1 : -1]
    drag = {
      move: (at) => {
        const by = ((at.clientX - start.x) * x + (at.clientY - start.y) * y) / 2 / scale
        const n = Math.round(Math.max(0, Math.min(most, Math.min(most, old[corner]) + by)))
        label = `⌜ ${n}`
        const names = ['top-left', 'top-right', 'bottom-right', 'bottom-left'] as const
        restyle(
          [record],
          () =>
            Object.fromEntries(
              names
                .filter((_, i) => !at.altKey || i === corner)
                .map((name) => [`border-${name}-radius`, n + 'px'])
            ),
          run
        )
      },
      done: (keepIt) => ended(keepIt, run)
    }
  }
  /** One thing inside of what it stands in, and several inside of the room they take together. */
  function align(to: Alignment) {
    const list = movable()
    const boxes = list.map((x) => x.el.getBoundingClientRect())
    const [first] = list
    if (!first) return
    let inside = around(boxes)!
    if (list.length === 1) {
      const loose = css(first.el, 'position') === 'absolute'
      const above =
        (loose && first.el instanceof HTMLElement ? first.el.offsetParent : first.el.parentElement) ??
        document.documentElement
      const { x, y, width, height } = above.getBoundingClientRect()
      const by = above instanceof HTMLElement && above.offsetWidth ? width / above.offsetWidth : 1
      const side = (name: string) =>
        (parseFloat(css(above, `border-${name}-width`)) +
          (loose ? 0 : parseFloat(css(above, `padding-${name}`)))) *
          by || 0
      inside = {
        x: x + side('left'),
        y: y + side('top'),
        width: width - side('left') - side('right'),
        height: height - side('top') - side('bottom')
      }
    }
    restyle(list, (record) => {
      const box = boxes[list.indexOf(record)]
      const scale = outer(record.el)
      const now = shift(record)
      const part = { left: 0, top: 0, center: 0.5, middle: 0.5, right: 1, bottom: 1 }[to]
      if (to === 'left' || to === 'center' || to === 'right')
        return shifted(now.x + (inside.x + (inside.width - box.width) * part - box.x) / scale, now.y)
      return shifted(now.x, now.y + (inside.y + (inside.height - box.height) * part - box.y) / scale)
    })
  }
  function ended(keepIt: boolean, run: number) {
    drag = undefined
    guides = []
    label = undefined
    if (!keepIt) forget(run)
    tell()
  }
  /** As if it had never been. */
  function forget(run: number) {
    const last = undo.at(-1)
    if (last?.run !== run) return
    undo.pop()
    for (const { record, before: old } of last.changes) paint(record, old)
    redo.splice(0, redo.length, ...(last.ahead ?? []))
  }
  function down(e: PointerEvent) {
    if (!e.isTrusted || mine(e)) return
    if (inText(e)) return e.stopImmediatePropagation()
    hold(e)
    finish(true)
    if (e.button !== 0) return
    window.focus()
    const el = shaped(e.composedPath()[0] ?? e.target)
    const known = !!el && picks.some((x) => x.el === el)
    if (e.shiftKey) {
      // Whether it goes or is moved along a line shows only once the hand lets go.
      if (known && !paper) return moving(e, () => pick(el, true))
      return pick(el, true)
    }
    if (!known) pick(el)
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
    // The handles belong to what they stand on, and would vanish below the hand otherwise.
    hovered = mine(e) ? picks[0]?.el : shaped(e.composedPath()[0] ?? e.target)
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
    if (e.isComposing || e.keyCode === 229) {
      if (typing) e.stopImmediatePropagation()
      return
    }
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
      // A line is broken the way it is everywhere else, and leaving keeps what was written.
      if (e.key === 'Escape' || (e.key === 'Enter' && main)) {
        e.preventDefault()
        finish(true)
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
    if (letter === 'k' && !paper && !e.altKey) {
      hold(e)
      key = 'scale'
      return tell()
    }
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
        movable(),
        (x) => {
          const now = shift(x)
          return shifted(now.x + arrow[0] * by, now.y + arrow[1] * by)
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
  const grip = (list: HTMLElement[], begin: (e: PointerEvent, el: HTMLElement) => void) => {
    for (const el of list)
      el.addEventListener('pointerdown', (e) => {
        if (!e.isTrusted || e.button !== 0) return
        e.preventDefault()
        e.stopPropagation()
        finish(true)
        begin(e, el)
      })
  }
  grip(lens.pulls, (e, el) => pulling(e, el.dataset.pull!))
  grip(lens.bends, (e, el) => bending(e, corners.indexOf(el.dataset.bend as (typeof corners)[number])))

  function act(command: LookCommand) {
    if (over) return
    // None of these ends the writing: they may come late, and nobody asked for that.
    if (!['style', 'scale', 'drop', 'point', 'tune'].includes(command.do)) finish(true)
    const by = (id: number | undefined) => [...records.values()].find((x) => x.id === id)
    switch (command.do) {
      case 'style': {
        const sets = new Map(command.sets.map((x) => [x.id, x]))
        const list = [...records.values()].filter((x) => sets.has(x.id))
        return restyle(
          list,
          (x) => sets.get(x.id)!.set,
          command.run,
          (x) => sets.get(x.id)!.kept
        )
      }
      case 'drop':
        forget(command.run)
        return tell()
      case 'back': {
        const record = by(command.id)
        if (!record) return
        show()
        const styles = new Map(record.want.styles)
        for (const key of command.keys) styles.delete(key)
        const after = wish(record, { styles })
        if (command.what === 'texts') after.texts = new Map()
        if (command.what === 'picture') delete after.picture
        if (command.what === 'gone') delete after.gone
        return commit([{ record, before: record.want, after: isEmpty(after) ? nothing : after }])
      }
      case 'align':
        return paper ? undefined : align(command.to)
      case 'picture': {
        const found = by(command.id)
        const [record] = found ? able([found]) : []
        if (!record) return
        const { el } = record
        show()
        if (el instanceof HTMLImageElement) {
          if (!record.want.picture) record.shown = fileOf(el)
          const picture = { src: command.src, name: command.name }
          return commit([{ record, before: record.want, after: wish(record, { picture }) }])
        }
        // Behind something it takes the place of the picture that is there, or lies on top of the rest.
        const image = `url(#${pictures.add(command.src, command.name)})`
        const old = pictures.hide(css(el, 'background-image'))
        const taken = /url\(#\d+\)/.test(old)
        const on = (name: string, usual: string) =>
          old === 'none' ? usual : taken ? css(el, name) : `${usual}, ${css(el, name)}`
        return restyle([record], () => ({
          'background-image':
            old === 'none' ? image : taken ? old.replace(/url\(#\d+\)/, image) : `${image}, ${old}`,
          'background-size': on('background-size', 'cover'),
          'background-position': on('background-position', '50% 50%'),
          'background-repeat': on('background-repeat', 'no-repeat')
        }))
      }
      case 'point': {
        const el = by(command.id)?.el
        pointed = el?.isConnected ? el : undefined
        return
      }
      case 'tune':
        if (command.accent) lens.color(command.accent)
        ratio = command.ratio ?? ratio
        return
      case 'pick': {
        const record = by(command.id)
        if (!record?.el.isConnected || record.want.gone) return
        record.el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        return pick(record.el)
      }
      case 'scale':
        return lens.scale(command.by)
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
        const list = able(picks).filter((x) => x.el !== document.body)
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
  lens.color('#0c8ce9')
  lens.mount()
  draw()

  return {
    next: () =>
      new Promise((ok) => {
        waiting = ok
        if (news) tell()
      }),
    act,
    settle() {
      finish(true)
      // A key that was just pressed still has to be told.
      const pressed = key
      const now = state()
      key = pressed
      return now
    },
    check(copy, base) {
      const old = before
      // What is compared is what it will be, also while it is shown the way it was.
      if (old) show()
      const wrong = unlike(
        copy,
        base,
        changes().map(({ el, name, want, own }) => ({
          el,
          name,
          mark: markOf(el) ?? -1,
          styles: [...want.styles.keys()],
          own,
          texts: [...want.texts.values()],
          picture: want.picture?.src,
          gone: !!want.gone
        }))
      )
      if (old) show(true)
      return wrong
    },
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
