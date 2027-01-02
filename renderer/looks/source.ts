import { html, parse, parseFragment, type DefaultTreeAdapterTypes as Tree } from 'parse5'
import { addressOf, saidFrom } from '../../core/looks/between'
import type { Edit } from '../../core/looks/edits'
import { parts } from '../../core/looks/values'
import { declarations, reaches, type Declared } from './declared'
import { markName } from './engine'

/** Something in the text of a file that is replaced by something else. Everything around it stays as it was. */
type Patch = { from: number; to: number; text: string }
type Spot = NonNullable<Tree.Element['sourceCodeLocation']> & {
  startTag: NonNullable<NonNullable<Tree.Element['sourceCodeLocation']>['startTag']>
}
const hidden = new Set(['script', 'style', 'template', 'noscript', 'title', 'meta', 'link', 'base'])

/** Elements the text itself has a tag for, in the order they stand in. */
function elements(source: string) {
  const found: Tree.Element[] = []
  const starts = new Map<number, number>()
  const walk = (node: Tree.Node) => {
    if ('tagName' in node) {
      const start = node.sourceCodeLocation?.startTag
      if (start && !hidden.has(node.tagName) && node.tagName !== 'head') {
        found.push(node)
        starts.set(start.startOffset, (starts.get(start.startOffset) ?? 0) + 1)
      }
      if (hidden.has(node.tagName)) return
    }
    if ('childNodes' in node) node.childNodes.forEach(walk)
  }
  walk(parse(source, { sourceCodeLocationInfo: true, scriptingEnabled: true }))
  // Tags that were closed crosswise make several elements out of one. There is no saying which is meant.
  return found.filter((x) => starts.get(x.sourceCodeLocation!.startTag!.startOffset) === 1)
}
const spotOf = (el: Tree.Element) => el.sourceCodeLocation as Spot

/** The same file with a number in every tag, by which its parts are found again. */
export function marked(source: string) {
  let text = ''
  let at = 0
  elements(source)
    .map((el, i) => ({ i, at: spotOf(el).startTag.startOffset + 1 + el.tagName.length }))
    .sort((a, b) => a.at - b.at)
    .forEach((x) => {
      text += source.slice(at, x.at) + ` ${markName}="${x.i}"`
      at = x.at
    })
  return text + source.slice(at)
}

const written = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/\u00a0/g, '&nbsp;')
/** The text as it is written, piece by piece, next to what each piece reads as. */
function pieces(raw: string, loose: boolean) {
  return (raw.match(/&(?:#\w+|[a-z][a-z0-9]*);?|\s+|[^]/giu) ?? []).flatMap((x) => {
    if (loose && /^\s+$/.test(x)) return [{ raw: x, reads: ' ' }]
    if (x.length === 1 || x[0] !== '&') return [...x].map((c) => ({ raw: c, reads: c }))
    const [node] = parseFragment(x).childNodes
    return [{ raw: x, reads: node?.nodeName === '#text' ? (node as Tree.TextNode).value : x }]
  })
}
/** Writes only what differs, so that `&copy;` and line breaks elsewhere in the sentence stay. */
function reworded(raw: string, to: string, loose: boolean) {
  const old = pieces(raw, loose)
  let start = 0
  let lead = 0
  while (start < old.length && to.startsWith(old[start].reads, lead)) lead += old[start++].reads.length
  let end = old.length
  let tail = to.length
  while (end > start && tail - old[end - 1].reads.length >= lead && to.endsWith(old[end - 1].reads, tail))
    tail -= old[--end].reads.length
  const all = (list: typeof old) => list.map((x) => x.raw).join('')
  const said = written(to.slice(lead, tail))
  // A line that was begun in running text needs a tag, because line ends there mean nothing.
  return all(old.slice(0, start)) + (loose ? said.replace(/\n/g, '<br>') : said) + all(old.slice(end))
}
/** What a change needs to know of the file as it was shown. */
export type Shown = {
  /** The addresses of pictures by the numbers that stand for them in values. */
  images: ReadonlyMap<number, string>
  page: string
}
const inAttribute = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
const picture = /url\(#(\d+)\)/g
const quotedName = /(^|[(,]\s*)"(?:[^"\\\n]|\\.)*"(?=\s*(?:[),]|$))/g
/** What could end the declaration outside of a name in quotes is not written at all. */
const clean = (value: string) => !/["'<&;{}\\\n]|\/\*/.test(value.replace(quotedName, '$1'))
/** The pictures a style names, the way they are written there, by where they lead to. */
function pictured(list: Declared[], page: string) {
  const found = new Map<string, string>()
  for (const { name, parts } of list)
    if (/^background(?:-image)?$/.test(name))
      for (const part of [
        ...parts(','),
        ...parts(' '),
        ...parts(',').flatMap((x) => x.split(/\s+(?=url\()/i))
      ]) {
        const [raw, , said] = /^url\(\s*(&quot;|&#39;|["']|)([^]*?)\1\s*\)$/i.exec(part) ?? []
        if (raw === undefined || /\burl\(/i.test(said)) continue
        const src = URL.parse(plain(said), page)?.href
        if (src) found.set(saidFrom(src, page), raw)
      }
  return found
}
const plain = (raw: string) => pieces(raw, false).reduce((text, x) => text + x.reads, '')
/** Values that are lists. Of any other one everything is new. */
const lists = /^(?:background-(?:image|size|position|repeat)|box-shadow|filter|backdrop-filter|font-family)$/
/** Lengths and colors that follow the letters, which may be other ones now. */
const follows = /\d(?:em|ex|ch|cap|ic|lh)\b|currentcolor|var\(/i
/** Writes values into a style. What of them was there before stays the way it was written. */
function restyled(style: string, edits: Edit['styles'], quote: string, { images, page }: Shown) {
  const other = quote === '"' ? "'" : '"'
  const first = declarations(style)
  if (!first) return
  const own = pictured(first, page)
  const encoded = (value: string) =>
    (value.includes(quote) && !value.includes(other) ? value.replaceAll(quote, other) : value)
      .replace(/&/g, '&amp;')
      .replaceAll(quote, quote === '"' ? '&quot;' : '&#39;')
  const written = (value: string) => {
    // Pieces that are written already are only put in once the rest is.
    const ready: string[] = []
    const text = value.replace(picture, (_, n: string) => {
      const src = images.get(Number(n))!
      const raw = own.get(src)
      return raw ? `\0${ready.push(raw) - 1}\0` : `url("${src.replace(/["\\\n]/g, '\\$&')}")`
    })
    return encoded(text).replace(/\0(\d+)\0/g, (_, n: string) => ready[Number(n)])
  }
  const lettered = edits.some((x) => /^(?:font-|line-height$|color$)/.test(x.key))
  let text = style
  for (const { key, css: value, to, was, strong } of edits) {
    const now = value ?? to
    if (!clean(now.replace(picture, '')) || [...now.matchAll(picture)].some((x) => !images.has(Number(x[1]))))
      return
    const list = declarations(text)
    if (!list) return
    const at = list.findLastIndex((x) => x.name === key)
    const insists = list.some((x) => x.strong && reaches(x.name, key))
    const sign = /filter$/.test(key) ? ' ' : ','
    const before = parts(was ?? '', sign)
    const parted = at < 0 ? [] : list[at].parts(sign)
    const same = lists.test(key) && parted.length === before.length
    let from = 0
    const next = parts(now, sign).map((x) => {
      const n = same ? before.indexOf(x, from) : -1
      if (n < 0 || (lettered && follows.test(parted[n]))) return written(x)
      from = n + 1
      return parted[n]
    })
    const said = `${key}: ${next.join(sign === ',' ? ', ' : ' ')}${strong || insists ? ' !important' : ''}`
    if (at >= 0 && !list.slice(at + 1).some((x) => reaches(x.name, key))) {
      text = text.slice(0, list[at].from) + said + text.slice(list[at].to)
      continue
    }
    for (const x of list.filter((x) => x.name === key).reverse())
      text = text.slice(0, x.from) + text.slice(x.next)
    const ended = /;\s*$/.test(text)
    text = text.trim() ? text.trimEnd() + (ended ? ' ' : '; ') + said + (ended ? ';' : '') : said
  }
  return text
}

function patchesFor(source: string, el: Tree.Element, edit: Edit, shown: Shown): Patch[] | undefined {
  const spot = spotOf(el)
  if (edit.gone) {
    // What is left of the line goes too.
    let from = spot.startOffset
    let to = spot.endOffset
    const line = source.lastIndexOf('\n', from - 1)
    const next = source.indexOf('\n', to)
    const end = next < 0 ? source.length : next
    if (line >= 0 && !source.slice(line, from).trim() && !source.slice(to, end).trim()) {
      from = line
      to = end
    }
    return [{ from, to, text: '' }]
  }
  const patches: Patch[] = []
  const attribute = (name: string, value: string | undefined) => {
    const old = spot.attrs?.[name]
    if (value === undefined) {
      if (old) patches.push({ from: old.startOffset - 1, to: old.endOffset, text: '' })
    } else if (old) patches.push({ from: old.startOffset, to: old.endOffset, text: `${name}=${value}` })
    else {
      const at = spot.startTag.startOffset + 1 + el.tagName.length
      patches.push({ from: at, to: at, text: ` ${name}=${value}` })
    }
  }
  const { styles } = edit
  if (styles.length) {
    const old = spot.attrs?.style
    const [, quote = '"', inner = ''] = old
      ? (/=\s*(["'])([^]*)\1$/.exec(source.slice(old.startOffset, old.endOffset)) ??
        ([, '"', /=\s*([^]*)$/.exec(source.slice(old.startOffset, old.endOffset))?.[1] ?? ''] as const))
      : []
    const style = restyled(inner, styles, quote, shown)
    if (style === undefined) return
    attribute('style', quote + style + quote)
  }
  if (edit.picture) {
    if (el.tagName !== 'img') return
    attribute('src', `"${inAttribute(addressOf(edit.picture.to))}"`)
    attribute('srcset', undefined)
    attribute('sizes', undefined)
  }
  const texts = el.childNodes.filter((x): x is Tree.TextNode => x.nodeName === '#text')
  for (const { part, from, to, whole } of edit.texts) {
    const node = texts[part]
    const at = node?.sourceCodeLocation
    if (!at || node.value.slice(0, 20000) !== from) return
    const raw = source.slice(at.startOffset, at.endOffset)
    // Text that was moved out of a table is not where it seems to be.
    if (/<[a-z/!?]/i.test(raw)) return
    const [lead] = whole ? [''] : /^\s*/.exec(raw)!
    const [tail] = whole ? [''] : /\s*$/.exec(raw.slice(lead.length))!
    const inner = raw.slice(lead.length, raw.length - tail.length)
    patches.push({
      from: at.startOffset + lead.length,
      to: at.endOffset - tail.length,
      text: reworded(inner, to, !whole)
    })
  }
  return patches
}
const nowhere: Shown = { images: new Map(), page: '' }
/**
 * Writes the changes into the text of a file. `missed` counts those that have no place in it. In `copy` the same
 * text has the numbers of `marked`, by which its parts are found again.
 */
export function applied(source: string, edits: Edit[], shown = nowhere) {
  const all = elements(source)
  const patches: Patch[] = []
  let missed = 0
  for (const edit of edits) {
    const el = edit.mark === undefined ? undefined : all[edit.mark]
    const mine = el && patchesFor(source, el, edit, shown)
    if (mine) patches.push(...mine)
    else missed++
  }
  const numbers = all
    .map((el, i) => ({ at: spotOf(el).startTag.startOffset + 1 + el.tagName.length, i }))
    .filter(({ at }) => !patches.some((x) => x.from < at && x.to > at))
    .map(({ at, i }) => ({ from: at, to: at, text: ` ${markName}="${i}"` }))
  const put = (list: Patch[]) => {
    let text = ''
    let at = 0
    for (const x of list.sort((a, b) => a.from - b.from || a.to - b.to)) {
      text += source.slice(at, x.from) + x.text
      at = x.to
    }
    return text + source.slice(at)
  }
  return { body: put([...patches]), copy: put([...numbers, ...patches]), missed }
}
/** Whether there is anything on it that can be changed. Some files are drawn by their scripts alone. */
export const empty = (source: string) =>
  !elements(source).some((x) => x.namespaceURI === html.NS.HTML && !['html', 'body'].includes(x.tagName))
