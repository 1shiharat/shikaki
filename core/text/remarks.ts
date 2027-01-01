export type Remark = {
  id: number
  message: number
  quote: string
  note: string
  /** Where it stands when it is about lines of a file instead of an answer. */
  file?: string
  from?: number
  to?: number
}
export const linesOf = ({ from, to }: { from?: number; to?: number }) =>
  !from ? '' : !to || to === from ? ':' + from : `:${from}-${to}`
export const longestQuote = 4000
export const quoted = (text: string) => '> ' + text.trim().slice(0, longestQuote).replace(/\n/g, '\n> ')
/** The remarks come first, each below the words it is about, then what was written. A command has to lead. */
export function withRemarks(list: Remark[], body: string) {
  const parts = list.map((x) =>
    [x.file && '`' + x.file + linesOf(x) + '`', quoted(x.quote), x.note.trim()].filter(Boolean).join('\n\n')
  )
  const own = body.trim()
  return (/^\/[^\s/]+(?:\s|$)/.test(own) ? [own, ...parts] : [...parts, own]).filter(Boolean).join('\n\n')
}
/** A request in the parts it was written in: what is quoted, and what is said about it. */
export function quotesApart(text: string) {
  const parts: { quote: boolean; text: string }[] = []
  for (const line of text.split('\n')) {
    const quote = /^> ?/.test(line)
    const last = parts.at(-1)
    const words = quote ? line.replace(/^> ?/, '') : line
    if (last?.quote === quote) last.text += '\n' + words
    else parts.push({ quote, text: words })
  }
  // The empty lines around a quote only kept it apart.
  return parts.length === 1 && !parts[0].quote
    ? parts
    : parts.map((x) => ({ ...x, text: x.text.replace(/^\n+|\s+$/g, '') })).filter((x) => x.text)
}
