import { useSyncExternalStore } from 'react'
import { longestQuote, type Remark } from '../../core/text/remarks'
import { preferencesStore as storage } from '../shell/preferences'

export const mostRemarks = 20
/** What the person says about parts of answers. It waits at the input until the next message goes. */
const kept = new Map<number, Remark[]>()
const listeners = new Set<() => void>()
const none: Remark[] = []
export function readRemarks(sid: number) {
  let list = kept.get(sid)
  if (list) return list
  list = none
  try {
    const saved: unknown = JSON.parse(storage.getItem(`remarks:${sid}`) ?? '[]')
    if (Array.isArray(saved))
      list = saved
        .filter(
          (x: Partial<Remark>): x is Remark =>
            !!x &&
            Number.isInteger(x.id) &&
            Number.isInteger(x.message) &&
            !!x.quote &&
            typeof x.note === 'string' &&
            (x.file === undefined || typeof x.file === 'string')
        )
        .slice(0, mostRemarks)
  } catch {
    storage.removeItem(`remarks:${sid}`)
  }
  kept.set(sid, list)
  return list
}
export function changeRemarks(sid: number, change: (old: Remark[]) => Remark[]) {
  const next = change(readRemarks(sid)).slice(0, mostRemarks)
  kept.set(sid, next)
  if (next.length) storage.setItem(`remarks:${sid}`, JSON.stringify(next))
  else storage.removeItem(`remarks:${sid}`)
  for (const listener of listeners) listener()
}
const nextId = (sid: number) => Math.max(0, ...readRemarks(sid).map((x) => x.id)) + 1
/** Something about lines of a file. The words go along, because the lines may move before anybody reads it. */
export function addFileRemark(
  sid: number,
  at: { file: string; from: number; to: number },
  quote: string,
  note: string
) {
  changeRemarks(sid, (old) => [
    ...old,
    { id: nextId(sid), message: 0, quote: quote.slice(0, longestQuote), note, ...at }
  ])
}
export function addRemark(sid: number, message: number, range: Range, quote: string, note: string) {
  const id = nextId(sid)
  places.set(sid + ':' + id, range)
  changeRemarks(sid, (old) => [...old, { id, message, quote: quote.slice(0, longestQuote), note }])
  return id
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export const useRemarks = (sid: number) => useSyncExternalStore(subscribe, () => readRemarks(sid))

const places = new Map<string, Range>()
/** Where a remark stands, as long as its answer is on the page. */
export function placeOf(sid: number, { id, message, quote, file }: Remark) {
  if (file) return
  const key = sid + ':' + id
  const known = places.get(key)
  if (known && !known.collapsed && known.startContainer.isConnected) return known
  const body = document.querySelector(`.log [data-message="${message}"] .entryBody`)
  if (!body) return
  // The page was drawn anew, so the words are looked up, whatever stands between them.
  const spots: [Text, number][] = []
  let text = ''
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    for (let i = 0; i < node.data.length; i++)
      if (/\S/.test(node.data[i])) {
        text += node.data[i]
        spots.push([node, i])
      }
  }
  const words = quote.replace(/\s+/g, '')
  const at = text.indexOf(words)
  if (at < 0 || !words) return
  const range = document.createRange()
  range.setStart(...spots[at])
  const [node, end] = spots[at + words.length - 1]
  range.setEnd(node, end + 1)
  places.set(key, range)
  return range
}
