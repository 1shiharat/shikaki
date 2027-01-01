import { useSyncExternalStore } from 'react'
import type { Edit, LookCommand, Looked } from '../../core/looks/edits'
import type { LookAt } from '../../shared/browser'

/** What is being changed somewhere. It stays readable after the page itself went away. */
export type Looking = { state: Looked; over: boolean; told: string }
const all = new Map<string, Looking>()
const listeners = new Set<() => void>()
const nothing: Looked = {
  picks: [],
  values: {},
  changed: [],
  edits: [],
  undo: false,
  redo: false,
  typing: false,
  before: false,
  colors: []
}
export const lookKey = ({ sid, page, paper }: LookAt) =>
  paper === undefined ? `page:${sid}:${page ?? 0}` : `paper:${paper}`
const publish = () => listeners.forEach((x) => x())
function put(key: string, next: Looking | undefined) {
  if (next) all.set(key, next)
  else all.delete(key)
  publish()
}
let listening = false
const heard = new Set<(at: LookAt, state?: Looked) => void>()
function listen() {
  if (listening) return
  listening = true
  window.shikaki.listen((...[kind, data]) => {
    if (kind !== 'looks') return
    const key = lookKey(data)
    const old = all.get(key)
    if (data.state) put(key, { state: data.state, over: false, told: old?.told ?? '' })
    else if (old) {
      if (old.state.edits.length && pending(old)) put(key, { ...old, over: true })
      else put(key, undefined)
    }
    for (const fn of heard) fn(data, data.state)
  })
}
const subscribe = (listener: () => void) => {
  listen()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export const useLooking = (at: LookAt) => useSyncExternalStore(subscribe, () => all.get(lookKey(at)))
export function onLooks(fn: (at: LookAt, state?: Looked) => void) {
  listen()
  heard.add(fn)
  return () => {
    heard.delete(fn)
  }
}
export const look = (at: LookAt, command: LookCommand) =>
  void window.shikaki.call('look', { ...at, command }).catch(() => undefined)
export async function beginLooking(at: { sid: number; page: number }) {
  listen()
  const key = lookKey(at)
  if (all.get(key)?.over) all.delete(key)
  const began = await window.shikaki.call('lookPage', { ...at, on: true }).catch(() => false)
  if (began && !all.has(key)) put(key, { state: nothing, over: false, told: '' })
  return began
}
export function endLooking(at: { sid: number; page: number }) {
  void window.shikaki.call('lookPage', { ...at, on: false }).catch(() => undefined)
  put(lookKey(at), undefined)
}
const written = (edits: Edit[]) => JSON.stringify(edits)
/** Changes nobody was told of yet. */
export const pending = (x: Looking | undefined) =>
  !!x?.state.edits.length && written(x.state.edits) !== x.told
export function told(at: LookAt) {
  const key = lookKey(at)
  const now = all.get(key)
  if (now) put(key, { ...now, told: written(now.state.edits) })
}
export const hasPending = (at: LookAt) => pending(all.get(lookKey(at)))
