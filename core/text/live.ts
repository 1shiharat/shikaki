import { parseLine, parseLineInline } from './marks'

/** What a part of a text looks like while the text itself stays as it was written. */
export type Live = {
  kind: 'bold' | 'italic' | 'strike' | 'code' | 'link' | 'heading' | 'bullet' | 'number' | 'quote' | 'fence'
  from: number
  to: number
  /** The characters that only say how the rest looks. */
  signs: [from: number, to: number][]
  href?: string
}
/** Inside of a longer line nobody reads the marks, and looking for them takes time. */
const longestLine = 10_000
const letter = /[\p{L}\p{N}]/u
const latin = /[\p{Script=Latin}\p{N}_]/u
const digit = /\p{N}/u
const fenceStart = /^[ \t]*(`{3,}|~{3,})([^\n]*)$/
const address = /^(?:https?:\/\/|mailto:)[^\s<>]+$/i

const closes = (line: string, mark: string) => {
  const own = line.trim()
  return own.length >= mark.length && own === mark[0].repeat(own.length)
}
/** Stars also multiply, and stand for any name in a path. Those are left alone. */
function meant(line: string, mark: 'bold' | 'italic', from: number, start: number, end: number, to: number) {
  const inside = line.slice(start, end)
  const outer = mark === 'italic' ? latin : digit
  return (
    letter.test(inside) &&
    !/^[\s/\\]|[\s/\\]$/.test(inside) &&
    !(mark === 'italic' && inside[0] === '.') &&
    !outer.test(line[from - 1] ?? '') &&
    !outer.test(line[to] ?? '') &&
    !/[/\\]/.test((line[from - 1] ?? '') + (line[to] ?? ''))
  )
}
function inLine(line: string, at: number, into: Live[], code: boolean) {
  const shape = parseLine(line)
  if (shape.isEmpty) return
  if (shape.quotesEnd > shape.indentEnd)
    into.push({
      kind: 'quote',
      from: at,
      to: at + line.length,
      signs: [[at + shape.indentEnd, at + shape.quotesEnd]]
    })
  if (code) return
  const start = at + shape.afterQuoteIndentEnd
  if (shape.headingLevel)
    into.push({
      kind: 'heading',
      from: start,
      to: at + line.length,
      signs: [[start, at + shape.headingEnd]]
    })
  else if (shape.listKind)
    into.push({
      kind: shape.listKind === 'numbers' ? 'number' : 'bullet',
      from: start,
      // What can be ticked keeps its box, which is part of the words here.
      to: shape.listKind === 'checks' ? start + 2 : at + shape.listEnd,
      signs: []
    })
  if (line.length > longestLine) return
  const { spans, links, codeRanges } = parseLineInline(line, 0)
  const split = (from: number, to: number) =>
    codeRanges.some(([a, b]) => (from > a && from < b) || (to > a && to < b))
  // What belongs to an address is no mark.
  const targets = links.flatMap((x) => {
    const href = line.slice(x.textEnd + 2, x.end - 1).trim()
    return address.test(href) && x.textEnd > x.textStart && !split(x.start, x.end) ? [{ ...x, href }] : []
  })
  const inTarget = (from: number, to: number) =>
    targets.some((x) => to > x.textEnd && from < x.end && !(from < x.start && to > x.end))
  for (const x of spans) {
    // A list that begins with a star has none to spare for its words.
    if (x.openStart < shape.contentStart) continue
    if (inTarget(x.openStart, x.openEnd) || inTarget(x.closeStart, x.closeEnd)) continue
    if (
      (x.mark === 'bold' || x.mark === 'italic') &&
      !meant(line, x.mark, x.runOpenStart, x.runOpenEnd, x.runCloseStart, x.runCloseEnd)
    )
      continue
    into.push({
      kind: x.mark,
      from: at + x.openStart,
      to: at + x.closeEnd,
      signs: [
        [at + x.openStart, at + x.openEnd],
        [at + x.closeStart, at + x.closeEnd]
      ]
    })
  }
  for (const x of targets)
    into.push({
      kind: 'link',
      from: at + x.start,
      to: at + x.end,
      signs: [
        [at + x.start, at + x.textStart],
        [at + x.textEnd, at + x.end]
      ],
      href: x.href
    })
}
/**
 * Everything in a text that has a look of its own. Only what touches the given part is looked at closely,
 * but where code begins is always known from the start.
 */
export function liveMarks(text: string, first = 0, last = text.length): Live[] {
  const found: Live[] = []
  let code: (Live & { mark: string }) | undefined
  // Code that is quoted stands behind the signs of the quote.
  let quoted = ''
  for (let at = 0; at <= text.length;) {
    const next = text.indexOf('\n', at)
    const end = next < 0 ? text.length : next
    if (at > last && !code) break
    const line = text.slice(at, end)
    if (code) {
      code.to = end
      if (closes(line, code.mark)) {
        code.signs.push([at, end])
        code = undefined
      }
    } else {
      const [, mark, rest] = fenceStart.exec(line) ?? []
      if (mark && !(mark[0] === '`' && rest.includes('`'))) {
        const sign = at + line.indexOf(mark)
        code = { kind: 'fence', from: at, to: end, signs: [[sign, sign + mark.length]], mark }
        found.push(code)
      } else {
        const behind = /^[ \t]*(?:>[ \t]?)+(.*)$/.exec(line)?.[1]
        const inner = behind === undefined ? undefined : fenceStart.exec(behind)
        const was = behind === undefined ? '' : quoted
        if (was) quoted = closes(behind!, was) ? '' : was
        else quoted = inner && !(inner[1][0] === '`' && inner[2].includes('`')) ? inner[1] : ''
        if (end >= first && at <= last) inLine(line, at, found, !!was || !!quoted)
      }
    }
    at = end + 1
  }
  return found
    .filter((x) => x.to >= first && x.from <= last)
    .map(({ kind, from, to, signs, href }) => ({ kind, from, to, signs, ...(href && { href }) }))
}
export type Written =
  { type: 'text' | 'quote'; text: string } | { type: 'code'; text: string; language: string }
/** Where files, bots and commands are called by a name that is known. Anything else is only a word. */
export function namesAt(text: string, names: string[], first = 0, last = text.length) {
  const found: { from: number; to: number }[] = []
  const longest = names.filter((x) => x.length > 1).sort((a, b) => b.length - a.length)
  for (const name of longest)
    for (let at = text.indexOf(name, Math.max(0, first - name.length)); at >= 0 && at <= last;) {
      const to = at + name.length
      const alone =
        (name[0] === '/' ? at === 0 : !/[\p{Script=Latin}\p{N}._@-]/u.test(text[at - 1] ?? '')) &&
        !/[\p{Script=Latin}\p{N}_/-]/u.test(text[to] ?? '')
      if (alone && !found.some((x) => x.from < to && x.to > at)) found.push({ from: at, to })
      at = text.indexOf(name, to)
    }
  return found
}
/** A message in the parts it consists of. Code is taken out first, because anything may stand in it. */
export function writtenParts(text: string, apart: (text: string) => { quote: boolean; text: string }[]) {
  const parts: Written[] = []
  const words = (part: string) => {
    for (const x of apart(part)) parts.push({ type: x.quote ? 'quote' : 'text', text: x.text })
  }
  let done = 0
  for (const x of liveMarks(text)) {
    if (x.kind !== 'fence') continue
    const before = text.slice(done, x.from).replace(/\n$/, '')
    if (before.trim()) words(before)
    const [head, ...lines] = text.slice(x.from, x.to).split('\n')
    if (x.signs.length > 1) lines.pop()
    parts.push({
      type: 'code',
      text: lines.join('\n'),
      language: head
        .trim()
        .replace(/^[`~]+/, '')
        .trim()
    })
    done = Math.min(text.length, x.to + 1)
  }
  const rest = text.slice(done)
  if (!done || rest.trim()) words(rest)
  return parts
}
/** The smallest change that makes one text out of another, without cutting a character in two. */
export function changeBetween(old: string, next: string) {
  if (old === next) return
  const most = Math.min(old.length, next.length)
  let from = 0
  while (from < most && old[from] === next[from]) from++
  let tail = 0
  while (tail < most - from && old[old.length - 1 - tail] === next[next.length - 1 - tail]) tail++
  const low = (x: string | undefined) => !!x && x >= '\udc00' && x <= '\udfff'
  if (from && (low(old[from]) || low(next[from]))) from--
  if (tail && (low(old[old.length - tail]) || low(next[next.length - tail]))) tail--
  return { from, to: old.length - tail, insert: next.slice(from, next.length - tail) }
}
/** A new line goes on with the list it comes from. In an empty item it ends the list instead. */
export function lineAfter(text: string, from: number, to: number) {
  const plain = { from, to, insert: '\n' }
  const start = text.lastIndexOf('\n', from - 1) + 1
  if (liveMarks(text, start, start).some((x) => x.kind === 'fence' && x.from <= start)) return plain
  const stop = text.indexOf('\n', from)
  const line = text.slice(start, stop < 0 ? text.length : stop)
  const shape = parseLine(line)
  if (!shape.listKind || from < start + shape.listEnd) return plain
  if (from === to && !line.slice(shape.listEnd).trim())
    return { from: start + shape.afterQuoteIndentEnd, to: start + line.length, insert: '' }
  const own = line.slice(shape.afterQuoteIndentEnd, shape.listEnd)
  const next =
    shape.listKind === 'checks'
      ? own.replace(/\[.\]/, '[ ]')
      : own.replace(/^\d+/, (n) => String(Number(n) + 1))
  return { from, to, insert: '\n' + line.slice(0, shape.afterQuoteIndentEnd) + next }
}
