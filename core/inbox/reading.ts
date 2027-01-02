import { at, type Path } from './slots'

type Row = Record<string, unknown>
const record = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const nested = (value: unknown): value is Row | unknown[] => typeof value === 'object' && value !== null
/** What a tool sent, as far as it is read here. */
export type Reply = {
  isError?: boolean
  structuredContent?: unknown
  content?: { type?: string; text?: string }[]
}
function parsed(text: string): Row | unknown[] | undefined {
  try {
    const value: unknown = JSON.parse(text)
    return nested(value) ? value : undefined
  } catch {
    return undefined
  }
}
/** Several pieces are one list together. */
function joined(pieces: (Row | unknown[] | undefined)[]): Row | unknown[] | undefined {
  const found = pieces.filter((x) => x !== undefined)
  return found.length > 1 ? found.flat() : found[0]
}
/** What stands between two fences. Strangers write these texts, so it goes line by line and never back. */
function fences(text: string) {
  const found: string[] = []
  let inside: string[] | undefined
  for (const line of text.split('\n')) {
    if (inside && line.trimStart().startsWith('```')) {
      found.push(inside.join('\n'))
      inside = undefined
    } else if (inside) inside.push(line)
    else if (/^[a-z]*$/i.test(line.slice(line.lastIndexOf('```') + 3).trimEnd()) && line.includes('```'))
      inside = []
  }
  return found
}
/** Where data could begin: early in the first line, or at the beginning of a later one. */
function opening(text: string) {
  const first = text.slice(0, 201).split('\n', 1)[0].search(/[[{]/)
  if (first >= 0) return first
  for (let end = text.indexOf('\n'); end >= 0; end = text.indexOf('\n', end + 1)) {
    const next = text.indexOf('\n', end + 1)
    const line = text.slice(end + 1, next < 0 ? undefined : next)
    const at = line.length - line.trimStart().length
    if ('[{'.includes(line.charAt(at) || ' ')) return end + 1 + at
  }
  return -1
}
/** Data inside words: the whole text, a fenced part, or from the first bracket to the last one that fits. */
function within(text: string): Row | unknown[] | undefined {
  const whole = parsed(text.trim())
  if (whole) return whole
  const fenced = joined(fences(text).map(parsed))
  if (fenced) return fenced
  const from = opening(text)
  if (from < 0) return
  const to = text.lastIndexOf(text[from] === '[' ? ']' : '}')
  const inner = to > from ? parsed(text.slice(from, to + 1)) : undefined
  // Brackets are also used in sentences.
  return Array.isArray(inner) && !inner.some(record) ? undefined : inner
}
/** What a reply holds: data if there is any, otherwise its words. */
export function held(reply: Reply): { value?: unknown; words: string } {
  const texts = (reply.content ?? []).flatMap((x) => (x.type === 'text' && x.text ? [x.text] : []))
  const words = texts.join('\n\n')
  const given = reply.structuredContent
  if (nested(given) && Object.keys(given).length) {
    // Some servers put the text of their answer into a box of its own.
    const [only, ...others] = Object.values(given)
    const inner = !others.length && typeof only === 'string' ? within(only) : undefined
    if (inner || others.length || typeof only !== 'string') return { value: inner ?? given, words }
  }
  return { value: joined(texts.map(within)), words }
}
const things =
  /\b(?:messages?|mails?|emails?|results?|items?|events?|issues?|comments?|notifications?|tasks?|mentions?|match(?:es)?|records?|entries|updates?|threads?|conversations?|tickets?|requests?|meetings?|posts?|replies|files?|letters?|changes?|rows?|documents?|pages?|appointments?|activity|alerts?|data)\b/i
const failing =
  /\b(?:tokens?|auth\w*|unauth\w*|permissions?|access|sign(?:ed)? ?in|log(?:ged)? ?in|errors?|fail\w*|denied|forbidden|expired|invalid|credentials?|keys?|connect\w*|allowed|configured|could|cannot|can't|unable|limit\w*|timed? ?out)\b/i
/** "No messages found" is an answer too. "No valid token" is not, and nor is anything else in doubt. */
export function nothing(words: string) {
  const said = words.trim()
  if (!said || /^(?:none|nothing|empty|\[\]|0)[.!]?$/i.test(said)) return true
  return (
    said.length <= 160 &&
    !said.includes('\n') &&
    /^(?:there (?:are|were|is|was) )?(?:no|nothing|0|zero|not any)\b/i.test(said) &&
    (things.test(said) || /^nothing (?:new|found|here|to show)\b/i.test(said)) &&
    !failing.test(said)
  )
}
/** Words as short as this in which something was refused are no letter. */
export const refusing = (words: string) => words.length <= 500 && failing.test(words)
/** What an answer says went wrong, although it was sent as if all were well. */
export function refusal(value: unknown): string | undefined {
  if (!record(value)) return
  const code = [value.status, value.statusCode, value.code].map(Number).find((x) => x >= 400 && x < 600)
  const said = [value.error, value.errors, value.error_description].find(
    (x) => (typeof x === 'string' && x.trim()) || x === true || (nested(x) && Object.keys(x).length)
  )
  const no = [value.ok, value.success].includes(false) || value.isError === true
  if (!no && !said && !code) return
  const message = typeof value.message === 'string' ? value.message : ''
  const why = typeof said === 'string' ? said : nested(said) ? textOf(said) || JSON.stringify(said) : ''
  return [why, message, code].filter(Boolean).join(' · ').slice(0, 2000)
}

/** The items at a place. A single one counts as a list of one, and what is left out as none. */
export function rowsOf(value: unknown, list: Path): Row[] | undefined {
  const found = at(value, list)
  if (Array.isArray(found)) return found.filter(record)
  if (record(found)) return [found]
  return found === undefined || found === null ? (list.length && nested(value) ? [] : undefined) : undefined
}

export const parts = ['sender', 'subject', 'body', 'at', 'id', 'link'] as const
export type Field = (typeof parts)[number]
export type Fields = { list: Path } & { [K in Field]?: Path }
/** Where the answer of the second tool stands beside the item it belongs to. */
export const detailKey = '$detail'

const personNames = ['displayname', 'realname', 'fullname', 'name', 'login', 'username', 'email', 'address']
/** Likely names, the best one first. */
const likely: Record<Field, string[]> = {
  sender: 'from sender author user createduser creator organizer postedby account owner username'.split(' '),
  subject: 'subject title summary headline name topic'.split(' '),
  body: 'body text content message description snippet plaintext preview bodypreview comment'.split(' '),
  at: 'date datetime time at ts timestamp sentat sendtime receiveddatetime internaldate created createdat createdtime start updated updatedat'.split(
    ' '
  ),
  id: 'id messageid uid key ts number iid eventid threadid'.split(' '),
  link: 'htmlurl htmllink weblink permalink weburl link url'.split(' ')
}
const bare = (key: string) => key.toLowerCase().replace(/[^a-z]/g, '')
/** Every plain value of an item with its place. Of a list only the beginning is looked at. */
export function leaves(value: unknown, where: Path = []): { where: Path; value: string | number }[] {
  if (typeof value === 'string' || typeof value === 'number') return [{ where, value }]
  if (!nested(value) || where.length > 5) return []
  const entries = Array.isArray(value) ? Object.entries(value).slice(0, 3) : Object.entries(value)
  return entries.slice(0, 200).flatMap(([key, x]) => leaves(x, [...where, key]))
}
const first = Date.UTC(1990, 0),
  final = Date.UTC(2100, 0)
/** Reads seconds, milliseconds and the usual ways to write a moment. */
export function timeOf(value: unknown): number | undefined {
  const text = typeof value === 'string' ? value.trim() : ''
  // A day alone is meant where the person is, not in Greenwich.
  const day = /^(\d{4})-(\d\d)-(\d\d)$/.exec(text)
  if (day) return timeOf(new Date(+day[1], +day[2] - 1, +day[3]).getTime())
  const number = typeof value === 'number' ? value : /^\d{9,16}(\.\d+)?$/.test(text) ? Number(text) : NaN
  const time = Number.isNaN(number)
    ? /\d{4}|\d{1,2}:\d{2}/.test(text)
      ? Date.parse(text)
      : NaN
    : number < 1e11
      ? number * 1000
      : number < 1e14
        ? number
        : number / 1000
  return time > first && time < final ? Math.round(time) : undefined
}
export function linkOf(value: unknown) {
  if (typeof value !== 'string' || value.length > 2000) return ''
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password ? value : ''
  } catch {
    return ''
  }
}
/** A person or a text may come as an object of its own. */
export function textOf(value: unknown, depth = 0): string {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number') return String(value)
  if (depth > 2 || !nested(value)) return ''
  if (Array.isArray(value))
    return value
      .slice(0, 5)
      .map((x) => textOf(x, depth + 1))
      .filter(Boolean)
      .join(', ')
  for (const wanted of [...personNames, 'emailaddress', 'text', 'content', 'value'])
    for (const [key, x] of Object.entries(value)) {
      const text = bare(key) === wanted ? textOf(x, depth + 1) : ''
      if (text) return text
    }
  return ''
}
const fits: Record<Field, (value: string | number) => boolean> = {
  sender: (x) => !!textOf(x) && timeOf(x) === undefined && !linkOf(x),
  subject: (x) => typeof x === 'string' && !!x.trim() && !linkOf(x) && timeOf(x) === undefined,
  body: (x) => typeof x === 'string' && !!x.trim() && !linkOf(x) && timeOf(x) === undefined,
  at: (x) => timeOf(x) !== undefined,
  id: (x) => !!textOf(x) && textOf(x).length <= 1000,
  link: (x) => !!linkOf(x)
}
/** How well the name of a place speaks for a field. Lower is better. */
function rank(field: Field, where: Path) {
  // One of several, such as a reaction or a file, says little about the whole.
  if (field !== 'body' && where.some((x) => /^\d+$/.test(x))) return Infinity
  const names = where.filter((x) => x !== detailKey && !/^\d+$/.test(x)).map(bare)
  const last = names.at(-1) ?? ''
  const own = likely[field].indexOf(last)
  const deep = names.length * 0.1
  if (own >= 0 && !(field === 'id' && names.length > 1)) return own + deep + (names.length > 1 ? 4 : 0)
  // The name of the sender stands one or two steps inside, and so does the time of an event.
  const outer = names.slice(0, -1).findLast((x) => likely[field].includes(x))
  const inner = field === 'sender' ? personNames.indexOf(last) : field === 'id' ? -1 : 0
  return outer && inner >= 0 ? likely[field].indexOf(outer) + deep + inner * 0.05 : Infinity
}
/** A first guess from the names. The person sees it in the samples and can point elsewhere. */
export function guess(value: unknown, list = guessList(value)): Fields {
  const rows = (rowsOf(value, list) ?? []).slice(0, 5)
  const seen = new Map<string, { where: Path; values: (string | number)[] }>()
  for (const row of rows)
    for (const leaf of leaves(row)) {
      const key = JSON.stringify(leaf.where)
      const known = seen.get(key) ?? { where: leaf.where, values: [] }
      known.values.push(leaf.value)
      seen.set(key, known)
    }
  const fields: Fields = { list }
  const taken = new Set<string>()
  for (const field of parts) {
    const best = [...seen.entries()]
      .filter(([key, x]) => (field === 'id' || !taken.has(key)) && x.values.some(fits[field]))
      .map(([key, x]) => ({ key, where: x.where, rank: rank(field, x.where) }))
      .filter((x) => x.rank < Infinity)
      .sort((a, b) => a.rank - b.rank)[0]
    if (!best) continue
    taken.add(best.key)
    fields[field] = best.where
  }
  return fields
}
/** The outermost list of objects, and of several the one that looks most like messages. */
export function guessList(value: unknown): Path {
  const found: { where: Path; score: number }[] = []
  const look = (x: unknown, where: Path) => {
    if (Array.isArray(x)) {
      const rows = x.filter(record)
      if (!rows.length && x.length) return
      const names = new Set(rows.slice(0, 3).flatMap((row) => Object.keys(row).map(bare)))
      const known = parts.filter((field) => likely[field].some((name) => names.has(name))).length
      found.push({ where, score: known * 10 + Math.min(rows.length, 9) - where.length })
    } else if (record(x) && where.length < 5)
      for (const [key, inner] of Object.entries(x)) look(inner, [...where, key])
  }
  look(value, [])
  return found.sort((a, b) => b.score - a.score)[0]?.where ?? []
}

export type Sample = { key: string; sender: string; subject: string; body: string; at?: number; link: string }
const line = (value: unknown, most: number) => textOf(value).replace(/\s+/g, ' ').slice(0, most)
/** One item as a letter would show it. What could not be read stays empty. */
export function sample(row: unknown, fields: Omit<Fields, 'list'>): Sample {
  const get = (field: Field) => (fields[field] ? at(row, fields[field]) : undefined)
  return {
    key: textOf(get('id')).slice(0, 900),
    sender: line(get('sender'), 300),
    subject: line(get('subject'), 500),
    body: textOf(get('body')).slice(0, 24000),
    at: timeOf(get('at')),
    link: linkOf(get('link'))
  }
}
/** The same item has the same words, whatever else its server says about it. */
export const sameness = (x: Sample) => JSON.stringify([x.sender, x.subject, x.at ?? 0, x.body])

/** A reply small enough for the window: long lists and long texts are cut, after each text was cleaned. */
export function pruned(value: unknown, clean = (text: string) => text, depth = 0): unknown {
  if (typeof value === 'string') {
    const text = clean(value)
    return text.length > 2000 ? text.slice(0, 2000) + '…' : text
  }
  if (!nested(value)) return value
  if (depth > 10) return '…'
  if (Array.isArray(value)) return value.slice(0, 20).map((x) => pruned(x, clean, depth + 1))
  return Object.fromEntries(
    Object.entries(value)
      .slice(0, 200)
      .map(([key, x]) => [key, pruned(x, clean, depth + 1)])
  )
}
