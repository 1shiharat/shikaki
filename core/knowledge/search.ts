/** Finds the passages of documents that belong to a request, without an index or a model. */
export type Passage = { source: number; at: number; text: string }
const size = 700

/** Cuts at paragraphs and lines where it can. */
export function passages(text: string): { at: number; text: string }[] {
  const found: { at: number; text: string }[] = []
  let at = 0
  while (at < text.length) {
    let end = Math.min(text.length, at + size)
    if (end < text.length) {
      const part = text.slice(at, end)
      const cut = [
        part.lastIndexOf('\n\n'),
        part.lastIndexOf('\n'),
        part.search(/[。.!?！？][^。.!?！？]*$/)
      ].find((x) => x > size / 2)
      if (cut) end = at + cut + 1
    }
    const body = text.slice(at, end)
    if (body.trim()) found.push({ at, text: body.trim() })
    at = end
  }
  return found
}
/** Words of a request. Scripts without spaces are looked up two characters at a time. */
export function terms(query: string) {
  const found = new Set<string>()
  const text = query.normalize('NFKC').toLowerCase()
  for (const word of text.match(
    /[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\p{N}_-]{3,}|\d{2,}/gu
  ) ?? [])
    found.add(word)
  for (const run of text.match(/[\p{Script=Han}\p{Script=Katakana}ー]{2,}|[\p{Script=Hangul}]{2,}/gu) ?? [])
    for (let i = 0; i + 2 <= run.length; i++) found.add(run.slice(i, i + 2))
  return [...found].slice(0, 80)
}
export function search(
  sources: { id: number; title: string; text: string }[],
  query: string,
  limit = 8
): Passage[] {
  const words = terms(query)
  if (!words.length) return []
  const all = sources.flatMap((source) => {
    const title = source.title.normalize('NFKC').toLowerCase()
    return passages(source.text).map((x) => ({
      source: source.id,
      title,
      ...x,
      low: x.text.normalize('NFKC').toLowerCase()
    }))
  })
  const weight = new Map(
    words.map((word) => {
      const hits = all.reduce((n, x) => n + +x.low.includes(word), 0)
      return [word, hits ? Math.log(1 + all.length / hits) : 0] as const
    })
  )
  return all
    .map((x) => {
      let score = 0
      let different = 0
      for (const [word, value] of weight) {
        if (!value) continue
        const times = x.low.split(word).length - 1
        if (times) {
          different++
          score += value * (1 + Math.log(times))
        }
        if (x.title.includes(word)) score += value / 2
      }
      return { x, score, different }
    })
    .filter(({ different }) => different >= Math.min(2, words.length))
    .sort((a, b) => b.score - a.score || a.x.at - b.x.at)
    .slice(0, limit)
    .map(({ x: { source, at, text } }) => ({ source, at, text }))
}
