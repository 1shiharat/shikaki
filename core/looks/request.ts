import { linesOf, type Edit } from './edits'

/** The words around the changes, in the language of the person. */
export type RequestWords = {
  head: string
  size: string
  text: string
  picture: string
  place: string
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
const short = (text: string, most: number) => (text.length > most ? text.slice(0, most) + '…' : text)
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
    const parts: string[] = []
    if (x.gone) parts.push('- ' + words.gone)
    else {
      for (const t of x.texts)
        parts.push(`- ${words.text}: “${short(quiet(t.from), 1000)}” → “${quiet(t.to)}”`)
      if (x.picture) parts.push(`- ${words.picture}: ${quiet(x.picture.from)} → ${x.picture.to}`)
      for (const line of linesOf(x))
        parts.push(
          line.name === 'translate'
            ? `- ${words.place}: ${line.to
                .split(' ')
                .map((n, i) => (i ? 'y ' : 'x ') + (n.startsWith('-') ? '' : '+') + n)
                .join(', ')}`
            : `- ${line.name}: ${line.from || '—'} → ${line.to}`
        )
    }
    if (!parts.length) continue
    // Several elements with the same change are told once.
    const key = parts.join('\n')
    blocks.set(key, [...(blocks.get(key) ?? []), about])
  }
  for (const [changes, names] of blocks) lines.push('', ...names, changes)
  if (note.trim()) lines.push('', note.trim())
  return lines.join('\n')
}
