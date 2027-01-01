import { useCallback, useSyncExternalStore } from 'react'
import { preferencesStore as storage } from '../shell/preferences'
import { forgetTrail } from './trail'
import { adopt, close as closeTabs, empty, lasting, parse, type Area } from './model'

const areas = new Map<number, Area>()
const listeners = new Set<() => void>()
const none = empty()
function read(sid: number) {
  if (!sid) return none
  let area = areas.get(sid)
  if (!area) {
    area =
      parse(storage.getItem(`area:${sid}`)) ??
      adopt(storage.getItem(`documents:${sid}`), storage.getItem(`pane:${sid}`))
    areas.set(sid, area)
  }
  return area
}
export function updateArea(sid: number, change: (area: Area) => Area) {
  if (!sid) return
  const before = read(sid),
    after = change(before)
  if (after === before) return
  areas.set(sid, after)
  storage.setItem(`area:${sid}`, JSON.stringify(lasting(after)))
  for (const listener of listeners) listener()
}
export const readArea = read
/** Conversations that no longer exist leave nothing behind, neither their own area nor tabs beside others. */
export function forgetTalks(gone: number[], others: number[]) {
  for (const sid of gone) {
    areas.delete(sid)
    forgetTrail(sid)
    for (const name of [
      'area',
      'documents',
      'draft',
      'pane',
      'remarks',
      'unsaved',
      'split',
      'notes'
    ] as const)
      storage.removeItem(`${name}:${sid}`)
  }
  const tabs = gone.map((sid) => 'chat:' + sid)
  for (const sid of others)
    updateArea(sid, (area) => {
      const next = closeTabs(area, tabs)
      const closed = next.closed.filter((t) => !tabs.includes(t.id))
      return closed.length === next.closed.length ? next : { ...next, closed }
    })
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export function useArea(sid: number) {
  const area = useSyncExternalStore(subscribe, () => read(sid))
  const update = useCallback((change: (area: Area) => Area) => updateArea(sid, change), [sid])
  return { area, update }
}
