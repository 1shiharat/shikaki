/** Something of a list, with a mark that stays with it wherever it goes. */
export type Marked<T> = { mark: number; it: T }
type Seen = { said: string[]; marks: number[] }
const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])
/**
 * A page only answers with a list of values. This remembers which of them is which while they are moved past each
 * other, hidden, changed and taken back. What was written is compared with what is answered, so both have to be
 * said the same way.
 */
export function ledger(most = 500) {
  const seen: Seen[] = []
  let last = 0
  const fresh = () => ++last
  function put(said: string[], marks: number[]) {
    const old = seen.findIndex((x) => same(x.said, said))
    if (old >= 0) seen.splice(old, 1)
    seen.push({ said, marks })
    if (seen.length > most) seen.shift()
    return marks
  }
  /** The marks of a list that is there now. One nobody has seen yet takes them from the one most like it. */
  function see(said: string[]) {
    const known = seen.findLast((x) => same(x.said, said))
    if (known) return put(said, known.marks)
    const before = seen.at(-1)
    const left = before?.marks.map((mark, i) => ({ mark, said: before.said[i] })) ?? []
    const found = said.map((x) => {
      const at = left.findIndex((y) => y.said === x)
      return at < 0 ? undefined : left.splice(at, 1)[0].mark
    })
    const changed = before?.said.length === said.length
    return put(
      said,
      found.map((mark) => mark ?? (changed ? left.shift()!.mark : fresh()))
    )
  }
  return { fresh, put, see }
}
