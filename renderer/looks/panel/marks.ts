import { ledger, type Marked } from '../../../core/looks/marks'

const all = new Map<string, ReturnType<typeof ledger>>()
/** What is known about one list of what is picked. */
export function marks<T>(key: string, say: (x: T) => string) {
  if (!all.has(key) && all.size > 200) all.clear()
  const book = all.get(key) ?? ledger()
  all.set(key, book)
  return {
    of(list: T[]): Marked<T>[] {
      const found = book.see(list.map(say))
      return list.map((it, i) => ({ mark: found[i], it }))
    },
    /** Said before it is written, so that the answer is known again. */
    put(list: Marked<T>[]) {
      const plain = list.map((x) => x.it)
      book.put(
        plain.map(say),
        list.map((x) => x.mark)
      )
      return plain
    },
    mark: (it: T): Marked<T> => ({ mark: book.fresh(), it })
  }
}
