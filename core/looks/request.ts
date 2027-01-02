import { linesOf, type Edit, type Line } from './edits'

/** The words around the changes, in the language of the person. */
export type RequestWords = {
  head: string
  size: string
  text: string
  picture: string
  place: string
  /** With `{n}` for how many times as large, and `{at}` for the point that stays. */
  scale: string
  gone: string
}
/** Where a page is, without what may stand behind it such as a key. */
export const plainPlace = (url: string) => url.split(/[?#]/)[0]
/** Page text can hold what nobody should pass on. The label next to it stays readable. */
export const masked = (text: string) =>
  text
    .replace(/((?:token|secret|passwd|password|api[-_ ]?key)["']?\s*[=:：]\s*["']?)[^\s"'&<>]+/gi, '$1••••')
    .replace(
      /\beyJ[\w-]{8,}(?:\.[\w-]+)+|\b(?:sk|pk|rk|ghp|gho|xox[abp]|AKIA|AIza)[-_A-Za-z0-9]{16,}/g,
      '••••'
    )
const quiet = (text: string) => masked(text.replace(/\s+/g, ' ').trim())
/** Where a person broke a line they want it broken. */
const spoken = (text: string) => text.trim().split(/\n/).map(quiet).join(' ⏎ ')
const short = (text: string, most: number) => (text.length > most ? text.slice(0, most) + '…' : text)
/** Addresses inside of a value can hold a key as well. */
const shown = (value: string) =>
  short(masked(value.replace(/(url\(["']?[^)"'?#]*)[?#][^)"']*/g, '$1')), 600) || '—'
function told(line: Line, all: Line[], words: RequestWords) {
  if (line.name === 'translate') {
    const [x, y = '0px'] = line.to.split(' ')
    const way = (n: string) => (n.startsWith('-') ? '' : '+') + n
    return `${words.place}: x ${way(x)}, y ${way(y)}`
  }
  if (line.name === 'scale')
    return words.scale
      .replace('{n}', () => line.to)
      .replace('{at}', () => all.find((x) => x.name === 'transform-origin')?.to ?? '50% 50%')
  return `${line.name}: ${shown(line.from)} → ${shown(line.to)}`
}
/** What an agent gets: which page, which elements, and what each of them was and should be. */
export function requestFor(
  edits: Edit[],
  page: { url: string; width: number; height: number },
  note: string,
  words: RequestWords
) {
  const lines = [words.head, '', `${plainPlace(page.url)} (${words.size} ${page.width} × ${page.height})`]
  // Inside of something that goes nothing else has to be said.
  const blocks = new Map<string, string[]>()
  for (const x of edits) {
    const about = '`' + quiet(x.name) + '`' + (x.words ? ` “${quiet(x.words)}”` : '')
    const list: string[] = []
    if (x.gone) list.push(words.gone)
    else {
      for (const t of x.texts) list.push(`${words.text}: “${short(quiet(t.from), 1000)}” → “${spoken(t.to)}”`)
      if (x.picture) list.push(`${words.picture}: ${quiet(x.picture.from)} → ${x.picture.to}`)
      const all = linesOf(x)
      const scaled = all.some((y) => y.name === 'scale')
      for (const line of all)
        if (!(scaled && line.name === 'transform-origin')) list.push(told(line, all, words))
    }
    if (!list.length) continue
    // Several elements with the same change are told once.
    const key = list.map((y) => '- ' + y).join('\n')
    blocks.set(key, [...(blocks.get(key) ?? []), about])
  }
  for (const [changes, names] of blocks) lines.push('', ...names, changes)
  if (note.trim()) lines.push('', note.trim())
  return lines.join('\n')
}
