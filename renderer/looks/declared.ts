import { parseFragment, type DefaultTreeAdapterTypes as Tree } from 'parse5'
import type { StyleKey } from '../../core/looks/edits'

const named = (x: string) => /^&[a-z]/i.test(x) && !x.endsWith(';')
/** What a piece of an attribute reads as, next to the sign that follows it. */
function read(x: string, next: string) {
  const [el] = parseFragment(`<a b="${x}${/[a-z0-9=;]/i.test(next) ? next : ''}">`)
    .childNodes as Tree.Element[]
  const value = el?.attrs[0]?.value ?? x
  return /[a-z0-9=;]/i.test(next) ? value.slice(0, -1) : value
}
/** A style with every sign it reads as, and where each of them is written. */
function spelled(raw: string) {
  let text = ''
  const from: number[] = []
  const put = (reads: string, at: number) => {
    for (let i = 0; i < reads.length; i++) from.push(at)
    text += reads
  }
  for (let i = 0; i < raw.length;) {
    const found = raw[i] === '&' && /^&(?:#\w+|[a-z][a-z0-9]*);?/i.exec(raw.slice(i, i + 40))?.[0]
    if (!found) {
      put(raw[i], i)
      i++
      continue
    }
    const after = raw[i + found.length] ?? ''
    put(named(found) ? read(found, after) : read(found, ''), i)
    i += found.length
  }
  return { text, at: (i: number) => from[i] ?? raw.length }
}
/** Goes over it sign by sign, past quotes, comments and brackets. Answers whether all of them end. */
function walk(text: string, plain: (i: number, sign: string) => void) {
  let depth = 0
  let quote = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '\\') i++
    else if (quote) quote = c === quote ? '' : quote
    else if (c === '"' || c === "'") quote = c
    else if (c === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2) + 1
      if (!i) return false
    } else if (/[([{]/.test(c)) depth++
    else if (/[)\]}]/.test(c)) depth = Math.max(0, depth - 1)
    else if (!depth) plain(i, c)
  }
  return !quote && !depth
}
export type Declared = {
  name: string
  /** What it reads as, without what makes it insist. */
  value: string
  strong: boolean
  /** Where it is written. `next` is where the one after it begins. */
  from: number
  to: number
  next: number
  /** The parts of its value, as they are written. */
  parts: (sign: ',' | ' ') => string[]
}
/** The declarations in a `style`. Nothing where one of them never ends, because nothing can follow it. */
export function declarations(raw: string): Declared[] | undefined {
  const { text, at } = spelled(raw)
  const ends: number[] = []
  const names: (number | undefined)[] = []
  const whole = walk(text, (i, c) => {
    if (c === ';') ends.push(i)
    if (c === ':') names[ends.length] ??= i
  })
  if (!whole) return
  const list: Declared[] = []
  let begin = 0
  for (const [n, end] of [...ends, text.length].entries()) {
    const colon = names[n]
    const first = begin
    begin = end + 1
    if (colon === undefined) continue
    const head = /^(?:\s|\/\*[^]*?\*\/)*/.exec(text.slice(first, colon))![0].length
    const name = text
      .slice(first + head, colon)
      .replace(/\/\*[^]*?\*\//g, '')
      .trim()
    const said = text.slice(colon + 1, end)
    const lead = /^\s*/.exec(said)![0].length
    const insists = /\s*!\s*important\s*$/i.exec(said)
    const value = said.slice(lead, insists?.index ?? said.trimEnd().length)
    const start = colon + 1 + lead
    const space = /^\s*/.exec(text.slice(end + 1))![0].length
    list.push({
      name: name.startsWith('--') ? name : name.toLowerCase(),
      value,
      strong: !!insists,
      from: at(first + head),
      to: at(colon + 1 + said.trimEnd().length),
      next: end < text.length ? at(end + 1 + space) : raw.length,
      parts(sign) {
        const cuts: number[] = []
        walk(value, (i, c) => void (c === sign && cuts.push(i)))
        return [...cuts, value.length]
          .map((to, i) => raw.slice(at(start + (i ? cuts[i - 1] + 1 : 0)), at(start + to)).trim())
          .filter(Boolean)
      }
    })
  }
  return list
}

const sides = ['top', 'right', 'bottom', 'left']
const kinds = ['width', 'style', 'color']
const edge = (side: string) => kinds.map((x) => `border-${side}-${x}`)
const short: { [name: string]: string[] } = {
  border: sides.flatMap(edge),
  ...Object.fromEntries(sides.map((x) => ['border-' + x, edge(x)])),
  ...Object.fromEntries(kinds.map((x) => ['border-' + x, sides.map((side) => `border-${side}-${x}`)])),
  'border-radius': ['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((x) => `border-${x}-radius`),
  padding: sides.map((x) => 'padding-' + x),
  margin: sides.map((x) => 'margin-' + x),
  gap: ['row-gap', 'column-gap'],
  'grid-gap': ['row-gap', 'column-gap'],
  'grid-row-gap': ['row-gap'],
  'grid-column-gap': ['column-gap'],
  font: ['font-family', 'font-size', 'font-weight', 'font-style', 'line-height'],
  flex: ['flex-grow', 'flex-basis'],
  'flex-flow': ['flex-direction', 'flex-wrap'],
  'place-content': ['align-content', 'justify-content'],
  'place-items': ['align-items'],
  'place-self': ['align-self', 'justify-self'],
  'text-decoration': ['text-decoration-line'],
  background: ['color', 'image', 'size', 'position', 'repeat'].map((x) => 'background-' + x),
  'background-position-x': ['background-position'],
  'background-position-y': ['background-position'],
  'overflow-x': ['overflow'],
  'overflow-y': ['overflow']
}
/** Names that count along the lines of a text. Which side they mean is only known to the page. */
function turned(name: string, key: StyleKey) {
  const size = /^(min-|max-)?(?:inline|block)-size$/.exec(name)
  if (size) return new RegExp(`^${size[1] ?? ''}(?:width|height)$`).test(key)
  if (/^border-(?:start|end)-(?:start|end)-radius$/.test(name)) return /-radius$/.test(key)
  const [, box, part = ''] =
    /^(border|padding|margin)-(?:inline|block)(?:-(?:start|end))?(-\w+)?$/.exec(name) ?? []
  return !!box && new RegExp(`^${box}-(?:top|right|bottom|left)${part || '(?:-\\w+)?'}$`).test(key)
}
/** Whether a declaration says something about this as well. */
export function reaches(name: string, key: StyleKey) {
  const plain = name.replace(/^-webkit-/, '')
  return plain === key || name === 'all' || !!short[plain]?.includes(key) || turned(plain, key)
}
