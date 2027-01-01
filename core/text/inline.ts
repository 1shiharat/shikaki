export type Span = [start: number, end: number]
type Token = { start: number; end: number; text: string }

/** Beyond this the exact comparison costs more than the highlight is worth. */
const comparisons = 40_000
const longest = 10_000
const words = new Intl.Segmenter(undefined, { granularity: 'word' })
const characters = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const scripts = 'Han Hiragana Katakana Thai Lao Khmer Myanmar'.split(' ')
const unspaced = `(?:(?=\\p{L})[${scripts.map((x) => `\\p{Script_Extensions=${x}}`).join('')}]\\p{M}*)+`
// Spaces, runs without spaces between words, then the humps of an identifier.
const pieces = new RegExp(
  `(\\s+)|(${unspaced})|(?:\\p{Lu}\\p{M}*)+(?!\\p{Ll})|\\p{Lu}?\\p{M}*(?:\\p{Ll}\\p{M}*)+|\\p{Nd}+(?!\\p{M})|(?:\\p{L}\\p{M}*)+`,
  'gu'
)
function tokenize(text: string, offset: number) {
  const tokens: Token[] = []
  const push = (start: number, part: string) =>
    tokens.push({ start: offset + start, end: offset + start + part.length, text: part })
  const symbols = (start: number, end: number) => {
    for (const x of characters.segment(text.slice(start, end))) push(start + x.index, x.segment)
  }
  let done = 0
  for (const match of text.matchAll(pieces)) {
    symbols(done, match.index)
    if (match[2]) for (const x of words.segment(match[0])) push(match.index + x.index, x.segment)
    else push(match.index, match[0])
    done = match.index + match[0].length
  }
  symbols(done, text.length)
  return tokens
}
/** Word boundaries shared by both ends, so that only the middle has to be compared. */
function common(before: Token[], after: Token[]) {
  const most = Math.min(before.length, after.length)
  let head = 0
  while (head < most && before[head].text === after[head].text) head++
  let tail = 0
  while (tail < most - head && before[before.length - 1 - tail].text === after[after.length - 1 - tail].text)
    tail++
  return { head, tail }
}
/** Marks every token that has no partner in the longest common sequence. */
function compare(before: Token[], after: Token[]) {
  const width = after.length + 1
  const best = new Uint16Array((before.length + 1) * width)
  for (let i = before.length - 1; i >= 0; i--)
    for (let j = after.length - 1; j >= 0; j--)
      best[i * width + j] =
        before[i].text === after[j].text
          ? best[(i + 1) * width + j + 1] + 1
          : Math.max(best[(i + 1) * width + j], best[i * width + j + 1])
  const kept: [number, number][] = []
  for (let i = 0, j = 0; i < before.length && j < after.length;)
    if (before[i].text === after[j].text) kept.push([i++, j++])
    else if (best[(i + 1) * width + j] >= best[i * width + j + 1]) i++
    else j++
  return kept
}
const solid = (text: string) => [...text.replace(/\s/gu, '')].length
const mostly = (text: string, spans: Span[]) =>
  spans.reduce((sum, [start, end]) => sum + solid(text.slice(start, end)), 0) > solid(text) * 0.65

/** The words that differ between an old and a new line, as UTF-16 ranges. */
export function inlineChanges(before: string, after: string): { before: Span[]; after: Span[] } {
  const none = { before: [], after: [] }
  if (before === after || before.length + after.length > longest) return none
  const left = tokenize(before, 0),
    right = tokenize(after, 0)
  const { head, tail } = common(left, right)
  const old = left.slice(head, left.length - tail),
    fresh = right.slice(head, right.length - tail)
  const kept = old.length * fresh.length > comparisons ? [] : compare(old, fresh)
  // A lone space or mark between two changes would only make the highlight flicker.
  const steady = kept.filter(([i, j], n) => {
    const [pi, pj] = kept[n - 1] ?? [-1, -1]
    const [ni, nj] = kept[n + 1] ?? [old.length, fresh.length]
    const alone = (i - pi > 1 || j - pj > 1) && (ni - i > 1 || nj - j > 1)
    const { text } = old[i]
    return !alone || !(text.length < 2 ? /[^\p{L}\p{Nd}]/u : /^\s+$/).test(text)
  })
  const spans = (tokens: Token[], side: 0 | 1) => {
    const list: Span[] = []
    let from = 0
    for (const at of [...steady.map((x) => x[side]), tokens.length]) {
      if (at > from) list.push([tokens[from].start, tokens[at - 1].end])
      from = at + 1
    }
    return list
  }
  const result = { before: spans(old, 0), after: spans(fresh, 1) }
  // A rewritten line reads better without marks on nearly every word.
  return mostly(before, result.before) && mostly(after, result.after) ? none : result
}
/** Lines that replaced each other: the first removed with the first added, and so on. */
export function pairLines(lines: { kind: 'add' | 'remove' | 'same' }[]) {
  const pairs = new Map<number, number>()
  for (let i = 0; i < lines.length;) {
    const removed = i
    while (lines[i]?.kind === 'remove') i++
    const added = i
    while (lines[i]?.kind === 'add') i++
    for (let k = 0; k < Math.min(added - removed, i - added); k++) {
      pairs.set(removed + k, added + k)
      pairs.set(added + k, removed + k)
    }
    if (i === removed) i++
  }
  return pairs
}
