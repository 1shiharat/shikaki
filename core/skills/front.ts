/**
 * The head of a SKILL.md. Only what people write there is understood: a word, a text over several lines and a
 * list. Everything else stays in place, letter by letter, when one of them is changed.
 */
export type Front = {
  name: string
  description: string
  tags: string[]
  /** Every key that was found, with its lines as they are written. */
  raw: Record<string, string>
  /** The whole head, or the whole text when the head does not end. */
  head: string
  body: string
  /** There is a head, but it does not end or something in it cannot be read for sure. */
  broken: boolean
}
type Line = { text: string; end: string }
/** A key with the lines of its value, and the comments and empty lines that follow it. */
type Part = { key: string; lead: string; lines: Line[]; after: Line[] }

/** Lines with the ends they were written with. A lone return counts, as it does for the readers of YAML. */
const linesIn = (text: string): Line[] =>
  (text.match(/[^\r\n]*(?:\r\n|\n|\r)|[^\r\n]+$/g) ?? []).map((x) => {
    const end = /(?:\r\n|\n|\r)$/.exec(x)?.[0] ?? ''
    return { text: x.slice(0, x.length - end.length), end }
  })
const joined = (lines: Line[]) => lines.map((x) => x.text + x.end).join('')
const fence = (x?: Line) => !!x && /^---[ \t]*$/.test(x.text)

/** The key at the beginning of a line. Whatever could mean something else to a reader of YAML is none. */
function keyIn(line: string) {
  const quoted = /^(?:"([^"\\]+)"|'([^']+)')[ \t]*:(?=\s|$)/.exec(line)
  if (quoted) return { key: quoted[1] ?? quoted[2], lead: quoted[0] }
  const plain =
    /^([^\s\-?:,[\]{}#&*!|>'"%@`<][^\s:]*(?:[ \t]+[^\s:#][^\s:]*|:(?=\S)[^\s:]*)*)[ \t]*:(?=\s|$)/.exec(line)
  return plain && { key: plain[1], lead: plain[0] }
}
const firstOf = ({ lead, lines }: Part) => lines[0].text.slice(lead.length).trim()
const isBlock = (x: Part) => /^[|>][-+\d]*(?:\s+#.*)?$/.test(firstOf(x))
/** The quoted text a value begins with, over all of its lines. Nothing while it does not end. */
const quotedIn = (x: Part) =>
  /^(?:"(?:[^"\\]|\\[\s\S])*"|'(?:[^']|'')*')/.exec(
    [firstOf(x), ...x.lines.slice(1).map((y) => y.text)].join('\n')
  )?.[0]
const isQuoted = (x: Part) => /^["']/.test(firstOf(x))

function split(text: string) {
  const mark = text.startsWith('\ufeff') ? '\ufeff' : ''
  const plain = text.slice(mark.length)
  const lines = linesIn(plain)
  const none = { mark, parts: [] as Part[], open: '', close: '', head: '', body: plain, broken: false }
  if (!fence(lines[0])) return none
  const end = lines.findIndex((x, i) => i > 0 && fence(x))
  if (end < 0) return { ...none, head: plain, broken: true }
  const parts: Part[] = []
  // Some readers take these for the end of a line as well, and then see other keys than these here.
  let broken = lines.slice(1, end).some((x) => /[\0\x85\u2028\u2029]/.test(x.text))
  const other = (line: Line) => {
    const last = parts.at(-1)
    if (last) last.after.push(line)
    else parts.push({ key: '', lead: '', lines: [], after: [line] })
  }
  for (const line of lines.slice(1, end)) {
    const last = parts.at(-1)?.key ? parts.at(-1) : undefined
    const open = last && isQuoted(last) && !quotedIn(last)
    const found = keyIn(line.text)
    if (found) {
      parts.push({ ...found, lines: [line], after: [] })
      continue
    }
    const remark = line.text.startsWith('#') || (/^\s+#/.test(line.text) && !(last && isBlock(last)) && !open)
    if (!line.text.trim() || remark) {
      other(line)
      continue
    }
    const goesOn =
      !!last &&
      (/^\s/.test(line.text) ||
        (/^-(?:\s|$)/.test(line.text) && /^(?:#.*)?$/.test(firstOf(last))) ||
        (/^[\]}]/.test(line.text) && /^[[{]/.test(firstOf(last)))) &&
      !(isBlock(last) && last.after.some((x) => x.text.trim()))
    if (last && goesOn) {
      last.lines.push(...last.after, line)
      last.after = []
    } else {
      broken = true
      other(line)
    }
  }
  const named = parts.filter((x) => x.key)
  return {
    mark,
    parts,
    open: joined(lines.slice(0, 1)),
    close: joined(lines.slice(end, end + 1)),
    head: joined(lines.slice(0, end + 1)),
    body: joined(lines.slice(end + 1)),
    broken:
      broken ||
      // Of the same key twice, every reader takes another one.
      new Set(named.map((x) => x.key)).size < named.length ||
      named.some((x) => isQuoted(x) && !quotedIn(x))
  }
}
function word(raw: string) {
  const text = raw.trim()
  if (text.startsWith('"')) {
    const end = /^"((?:[^"\\]|\\.)*)"/.exec(text)
    if (!end) return text.slice(1)
    return end[1].replace(/\\(.)/g, (_, x: string) => ({ n: '\n', t: '\t' })[x] ?? x)
  }
  if (text.startsWith("'"))
    return (/^'((?:[^']|'')*)'/.exec(text)?.[1] ?? text.slice(1)).replaceAll("''", "'")
  return text.replace(/(?:^|\s)#.*$/, '').trim()
}
/** The lines that only explain something. Inside of a quoted text a # is part of it. */
const isRemark = (part: Part, line: Line) => /^\s*#/.test(line.text) && !isBlock(part) && !isQuoted(part)
const valueLines = (part: Part) => part.lines.slice(1).filter((x) => !isRemark(part, x))

function valueOf(part: Part) {
  const first = firstOf(part)
  const rest = valueLines(part).map((x) => x.text)
  if (isBlock(part)) {
    const deep = Math.min(...rest.filter((x) => x.trim()).map((x) => /^\s*/.exec(x)![0].length))
    const text = rest.map((x) => x.slice(deep))
    return first.startsWith('|')
      ? text.join('\n').trimEnd()
      : text
          .join('\n')
          .replace(/([^\n])\n(?!\n)/g, '$1 ')
          .trim()
  }
  return word([first, ...rest.map((x) => x.trim())].filter(Boolean).join(' '))
}
function listOf(part: Part) {
  const first = firstOf(part)
  const rest = valueLines(part).map((x) => x.text)
  const inner = /^\[([\s\S]*)\]/.exec([first, ...rest].join(' '))
  const items = inner
    ? (inner[1].match(/"(?:[^"\\]|\\.)*"|'(?:[^']|'')*'|[^,]+/g) ?? [])
    : word(first)
      ? first.split(',')
      : rest.flatMap((x) => /^\s*-\s+(.*)$/.exec(x)?.[1] ?? [])
  return [...new Set(items.map(word).filter(Boolean))]
}
/** As much of it as a list keeps, or the whole of it for whoever changes it. */
export function readFront(text: string, whole = false): Front {
  const { parts, head, body, broken } = split(text)
  const part = (key: string) => parts.findLast((x) => x.key === key)
  const read = (key: string) => {
    const x = part(key)
    return x ? valueOf(x) : ''
  }
  const tags = part('tags')
  return {
    name: read('name')
      .replace(/\s+/g, ' ')
      .slice(0, whole ? undefined : 120),
    description: read('description').slice(0, whole ? undefined : 1200),
    tags: tags ? listOf(tags) : [],
    raw: Object.fromEntries(
      parts.filter((x) => x.key).map((x) => [x.key, x.lines.map((y) => y.text).join('\n')])
    ),
    head,
    body: body.replace(/^(?:[ \t]*(?:\r\n|\n|\r))+/, ''),
    broken
  }
}
/**
 * The single things a key allows, as `Bash(git *), Read` or as a list. What stands in brackets belongs together,
 * and what cannot be taken apart for sure stays whole.
 */
export function itemsIn(raw: string): string[] {
  const part = split(`---\n${raw}\n---\n`).parts.find((x) => x.key)
  if (!part) return [raw]
  const first = firstOf(part)
  const whole = first.startsWith('[') || !word(first) ? listOf(part) : [valueOf(part)]
  const out: string[] = []
  for (const text of whole) {
    let deep = 0
    const items = ['']
    for (const x of text) {
      if (x === '(') deep++
      if (x === ')') deep--
      if (deep < 0) return [raw]
      if (!deep && /[\s,]/.test(x)) items.push('')
      else items.push(items.pop()! + x)
    }
    if (deep) return [raw]
    out.push(...items.filter(Boolean))
  }
  return out.length ? out : [raw]
}
/** Quoted whenever a reader of YAML could take it for something else than a text. */
function written(text: string) {
  const line = text.replace(/\s+/g, ' ').trim()
  return /^[\p{L}][\p{L}\p{N} _.,()/+\-、。・ー]*$/u.test(line) &&
    !/^(?:true|false|yes|no|on|off|null)$/i.test(line)
    ? line
    : JSON.stringify(line)
}
/** What stands behind a value on its line, to explain it. */
function remarkOf(part: Part) {
  const first = part.lines[0].text.slice(part.lead.length)
  if (isBlock(part) || !word(first)) return /\s+#.*$/.exec(first)?.[0] ?? ''
  const all = [first.trimStart(), ...valueLines(part).map((x) => x.text)].join('\n')
  const rest = all.slice((quotedIn(part) ?? /^\[[^\]]*\]/.exec(all)?.[0] ?? '').length)
  return /[ \t]+#.*$/.exec(rest.split('\n').at(-1)!)?.[0] ?? ''
}
/** A list with one thing in every line keeps the lines of what stays in it. */
function listed(part: Part, items: string[], nl: string): Line[] | undefined {
  const rows = part.lines.slice(1)
  const row = (x: Line) => /^(\s*-\s+)(.*)$/.exec(x.text)
  const lead = rows.map(row).find(Boolean)?.[1]
  if (word(firstOf(part)) || !lead || !rows.every((x) => row(x) || isRemark(part, x) || !x.text.trim()))
    return
  const fresh = new Set(items)
  const kept = rows.filter((x) => {
    const found = row(x)
    return !found || fresh.delete(word(found[2]))
  })
  const now = [...kept.flatMap((x) => (row(x) ? word(row(x)![2]) : [])), ...fresh]
  // Another order is another list, and then the lines cannot stay where they are.
  if (now.join('\n') !== items.join('\n')) return
  return [part.lines[0], ...kept, ...[...fresh].map((x) => ({ text: lead + JSON.stringify(x), end: nl }))]
}
/**
 * Changes what a SKILL.md says about itself and leaves everything else as it was. A head that cannot be read for
 * sure is never written to.
 */
export function setFront(text: string, change: { name?: string; description?: string; tags?: string[] }) {
  const { mark, parts, open, close, head, body, broken } = split(text)
  if (broken) return text
  const nl = /\r\n|\n|\r/.exec(text)?.[0] ?? '\n'
  const put = (key: string, value: string | undefined, rows?: (part: Part) => Line[] | undefined) => {
    const at = parts.findIndex((x) => x.key === key)
    if (at < 0) {
      if (value === undefined) return
      // The name and what it is for come first, where people look for them.
      const after = key === 'name' ? 0 : parts.findIndex((x) => x.key === 'name') + 1
      const lines = [{ text: `${key}: ${value}`, end: nl }]
      parts.splice(key === 'tags' ? parts.length : after, 0, { key, lead: key + ':', lines, after: [] })
      return
    }
    const old = parts[at]
    const remarks = old.lines.slice(1).filter((x) => isRemark(old, x))
    if (value === undefined) {
      parts[at] = { key: '', lead: '', lines: [], after: [...remarks, ...old.after] }
      return
    }
    const gap = /^[ \t]+/.exec(old.lines[0].text.slice(old.lead.length))?.[0] ?? ' '
    const line = { text: old.lead + gap + value + remarkOf(old), end: old.lines[0].end }
    parts[at] = { ...old, lines: rows?.(old) ?? [line, ...remarks] }
  }
  const now = readFront(text)
  if (change.name !== undefined && (change.name !== now.name || !now.name)) put('name', written(change.name))
  if (change.description !== undefined && change.description !== now.description)
    put('description', change.description.trim() ? written(change.description) : undefined)
  const { tags } = change
  if (tags && tags.join('\n') !== now.tags.join('\n'))
    put('tags', tags.length ? `[${tags.map((x) => JSON.stringify(x)).join(', ')}]` : undefined, (x) =>
      listed(x, tags, nl)
    )
  const lines = parts.map((x) => joined([...x.lines, ...x.after])).join('')
  if (head) return mark + open + lines + close + body
  return parts.length ? `${mark}---${nl}${lines}---${nl}${nl}${body}` : text
}
