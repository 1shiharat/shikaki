import { html, parse, parseFragment, type DefaultTreeAdapterTypes as Tree } from 'parse5'
import type { Edit } from '../../core/looks/edits'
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
  return all(old.slice(0, start)) + written(to.slice(lead, tail)) + all(old.slice(end))
}
/** The declarations in a `style`, cut where a `;` is no part of a value. */
function declarations(style: string) {
  const list: string[] = []
  let depth = 0
  let quote = ''
  let from = 0
  // Entities end with the same sign.
  const plain = style.replace(/&(?:#\w+|\w+);/g, (x) => '_'.repeat(x.length))
  for (let i = 0; i <= plain.length; i++) {
    const c = plain[i]
    if (quote) quote = c === quote ? '' : quote
    else if (c === '"' || c === "'") quote = c
    else if (c === '(') depth++
    else if (c === ')') depth--
    if (c === undefined || (c === ';' && !quote && depth <= 0)) {
      if (style.slice(from, i).trim()) list.push(style.slice(from, i).trim())
      from = i + 1
    }
  }
  return list
}
const property = (declaration: string) => declaration.split(':')[0].trim().toLowerCase()
function restyled(style: string, edits: Edit['styles']) {
  let list = declarations(style)
  for (const { key, to, strong } of edits) {
    // A short form such as `padding` that insists would win over the one side.
    const insists = list.some((x) => /!\s*important/i.test(x) && (key + '-').startsWith(property(x) + '-'))
    list = list.filter((x) => property(x) !== key)
    list.push(`${key}: ${to}${strong || insists ? ' !important' : ''}`)
  }
  return list.join('; ')
}
const inAttribute = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')

function patchesFor(source: string, el: Tree.Element, edit: Edit): Patch[] | undefined {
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
  const styles = edit.styles.filter((x) => !/["'<&;{}]/.test(x.to))
  if (styles.length !== edit.styles.length) return
  if (styles.length) {
    const old = spot.attrs?.style
    const [, quote = '"', inner = ''] = old
      ? (/=\s*(["'])([^]*)\1$/.exec(source.slice(old.startOffset, old.endOffset)) ??
        ([, '"', el.attrs.find((x) => x.name === 'style')?.value.replace(/"/g, '&quot;') ?? ''] as const))
      : []
    attribute('style', quote + restyled(inner, styles) + quote)
  }
  if (edit.picture) {
    if (el.tagName !== 'img') return
    attribute('src', `"${inAttribute(encodeURI(edit.picture.to))}"`)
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
/** Writes the changes into the text of a file. `missed` counts those that have no place in it. */
export function applied(source: string, edits: Edit[]) {
  const all = elements(source)
  const patches: Patch[] = []
  let missed = 0
  for (const edit of edits) {
    const el = edit.mark === undefined ? undefined : all[edit.mark]
    const mine = el && patchesFor(source, el, edit)
    if (mine) patches.push(...mine)
    else missed++
  }
  let body = source
  for (const { from, to, text } of patches.sort((a, b) => b.from - a.from || b.to - a.to))
    body = body.slice(0, from) + text + body.slice(to)
  return { body, missed }
}
/** Whether there is anything on it that can be changed. Some files are drawn by their scripts alone. */
export const empty = (source: string) =>
  !elements(source).some((x) => x.namespaceURI === html.NS.HTML && !['html', 'body'].includes(x.tagName))
