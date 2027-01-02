import { masked } from '../looks/request'
import { boundsOf, around } from './draw'
import {
  byPage,
  inOrder,
  kindOf,
  most,
  numbersOf,
  type Box,
  type ElementTarget,
  type Note,
  type PartTarget
} from './shape'

/** Everything around the quotes, in the language of the person. */
export type NoteWords = Record<
  | 'head'
  | 'quoted'
  | 'taken'
  | 'count'
  | 'kind'
  | 'element'
  | 'part'
  | 'drawn'
  | 'several'
  | 'target'
  | 'says'
  | 'attributes'
  | 'inPage'
  | 'inWindow'
  | 'near'
  | 'fromNear'
  | 'window'
  | 'strokes'
  | 'styles'
  | 'picture',
  string
>
const secretName =
  /token|secret|passw|pwd|api[-_]?key|access[-_]?key|session|sid$|auth|csrf|signature|^sig$|^code$/i
/** An address without what may stand in it such as a key. */
export function quietUrl(address: string) {
  const url = URL.parse(address)
  if (!url) return ''
  url.username = url.password = ''
  for (const name of new Set(url.searchParams.keys()))
    if (secretName.test(name)) url.searchParams.set(name, '••••')
  if (secretName.test(url.hash.replace(/=.*/, ''))) url.hash = ''
  return masked(decodeQuiet(url.href))
}
const decodeQuiet = (href: string) => href.replaceAll(encodeURIComponent('••••'), '••••')
const line = (text: string) => masked(text.replace(/\s+/g, ' ').trim())
/** In a code span nothing of the page can pass for something the person wrote. */
function quoted(text: string) {
  const inside = line(text)
  const ticks = '`'.repeat(Math.max(0, ...[...inside.matchAll(/`+/g)].map(([x]) => x.length)) + 1)
  return ticks.length > 1 ? `${ticks} ${inside} ${ticks}` : '`' + inside + '`'
}
const n = (value: number) => String(Math.round(value))
const placed = ({ x, y }: { x: number; y: number }) => `x=${n(x)}, y=${n(y)}`
const sized = (b: Box) => `${placed(b)}, ${n(b.width)}×${n(b.height)}`
const named = (x: { selector: string; tag: string; words: string }, words: number) =>
  quoted(x.selector || x.tag) + ` (${quoted(x.tag)})` + (x.words ? ` ${quoted(x.words.slice(0, words))}` : '')

function aboutElement(x: ElementTarget, w: NoteWords, full: boolean) {
  const lines = [`- ${w.target}: ${quoted(x.selector)} (${quoted(x.tag)})`]
  if (x.words) lines.push(`- ${w.says}: ${quoted(x.words)}`)
  if (x.attributes) lines.push(`- ${w.attributes}: ${quoted(x.attributes)}`)
  if (full && x.html) lines.push(`- DOM: ${quoted(x.html)}`)
  if (full && x.css) lines.push(`- CSS: ${quoted(x.css)}`)
  return [...lines, `- ${w.inPage}: ${sized(x.at)}`, `- ${w.inWindow}: ${placed(x.seen)}`]
}
function aboutPart({ at, seen, near }: PartTarget, w: NoteWords) {
  const lines = [`- ${w.inWindow}: ${sized(seen)}`, `- ${w.inPage}: ${placed(at)}`]
  if (near)
    lines.push(
      `- ${w.near}: ${named(near, most.words)}`,
      `- ${w.fromNear}: ${placed(near)} (${sized(near.seen)})`
    )
  return lines
}
function aboutNote(note: Note, number: number, pictures: string[], w: NoteWords, full: boolean) {
  const [first, ...others] = note.targets
  const { facts, screen, strokes } = note
  const lines = [`#### ${number}. ${note.comment}`]
  const kind = kindOf(note)
  lines.push(`- ${w.kind}: ${kind === 'several' ? `${w.several} (${note.targets.length})` : w[kind]}`)
  lines.push(...(first.kind === 'element' ? aboutElement(first, w, full) : aboutPart(first, w)))
  const ratio = Math.round(facts.ratio * 100) / 100
  const size = screen ?? facts
  lines.push(`- ${w.window}: ${n(size.width)}×${n(size.height)}px (×${ratio}, scroll ${placed(facts)})`)
  others.forEach((x, i) => {
    const what = x.kind === 'element' ? named(x, most.fewWords) + ' ' : ''
    lines.push(`- ${w.target} ${i + 2}: ${what}${sized(x.at)}`)
    if (full && x.kind === 'element' && x.css) lines.push(`  - CSS: ${quoted(x.css)}`)
  })
  if (strokes.length)
    lines.push(`- ${w.strokes}: ${strokes.length} (${sized(around(strokes.map(boundsOf))!)})`)
  if (note.styles.length) {
    lines.push(`- ${w.styles}:`)
    for (const { name, from, to } of note.styles)
      lines.push(`  - ${name}: ${line(from) || '—'} → ${line(to)}`)
  }
  for (const name of pictures) lines.push(`- ${w.picture}: ${name}`)
  return lines.join('\n')
}
const bytes = (text: string) => new TextEncoder().encode(text).length
type Options = {
  host: string
  when: Date
  /** Only the names of what really goes along. */
  pictures: ReadonlyMap<string, string[]>
  /** The numbers on the page, when only some of its notes are written down. */
  numbers?: ReadonlyMap<string, number>
}
function write(notes: Note[], words: NoteWords, options: Options, full: boolean) {
  const { host, when, pictures, numbers = numbersOf(notes) } = options
  const lines = [
    `## ${words.head} (${host})`,
    `${words.quoted}`,
    `- ${words.taken}: ${when.toISOString()}\n- ${words.count}: ${notes.length}`
  ]
  for (const [url, own] of byPage(notes)) {
    lines.push(`### ${quoted(own[0].facts.title || host)}\n- URL: ${quietUrl(url)}`)
    for (const note of own)
      lines.push(aboutNote(note, numbers.get(note.id) ?? 0, pictures.get(note.id) ?? [], words, full))
  }
  return lines.join('\n\n')
}
const fits = (text: string, room: number) => text.length <= room && bytes(text) <= most.handed
/** Every note under its page. With very many of them the code of the page is left out. */
export function noteText(notes: Note[], words: NoteWords, options: Options) {
  const all = write(notes, words, options, true)
  return bytes(all) <= most.handed ? all : write(notes, words, options, false)
}
/** As many whole notes as there is room for, from the first on. The others wait for the next time. */
export function handedText(notes: Note[], words: NoteWords, options: Options & { room: number }) {
  const { room } = options
  const order = inOrder(notes)
  const all = noteText(order, words, options)
  if (fits(all, room)) return { text: all, notes: order }
  const first = (n: number) => write(order.slice(0, n), words, options, false)
  let [good, bad] = [0, order.length + 1]
  while (bad - good > 1) {
    const middle = Math.floor((good + bad) / 2)
    if (fits(first(middle), room)) good = middle
    else bad = middle
  }
  return { text: good ? first(good) : '', notes: order.slice(0, good) }
}
