/** A place where some words occur, with a little of what stands around them. */
export type Passage = { before: string; hit: string; after: string }
const around = { before: 36, after: 150 }

/** The first place where the words occur, whatever their case. */
export function passage(text: string, words: string): Passage | undefined {
  // Lines would only make the place harder to read.
  const flat = text.replace(/\s+/g, ' ').trim()
  const sought = words.replace(/\s+/g, ' ').trim()
  if (!sought) return
  // Lowering may change the length of a text, and then the place would be another one.
  const low = flat.toLowerCase()
  const at = low.length === flat.length ? low.indexOf(sought.toLowerCase()) : flat.indexOf(sought)
  if (at < 0) return
  const end = at + sought.length
  // Half of a pair would arrive as a broken character.
  const whole = (x: string) => x.replace(/^[\udc00-\udfff]|[\ud800-\udbff]$/g, '')
  const from = Math.max(0, at - around.before)
  const to = Math.min(flat.length, end + around.after)
  return {
    before: (from ? '…' : '') + whole(flat.slice(from, at)),
    hit: flat.slice(at, end),
    after: whole(flat.slice(end, to)) + (to < flat.length ? '…' : '')
  }
}
