import { useSyncExternalStore } from 'react'
import { nothing, type LookCommand, type Looked } from '../../core/looks/edits'
import type { LookAt } from '../../shared/browser'

/**
 * What is being changed somewhere. It stays readable after the page itself went away. Whether something is left to
 * hand on is only known to main, which tells the panel the same.
 */
export type Looking = { state: Looked; over: boolean; pending: boolean }
const all = new Map<string, Looking>()
const listeners = new Set<() => void>()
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
    const { state, over = false, pending = false } = data
    if (state || all.has(key)) put(key, state && { state, over, pending })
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
  if (began && !all.has(key)) put(key, { state: nothing, over: false, pending: false })
  return began
}
export function endLooking(at: { sid: number; page: number }) {
  void window.shikaki.call('lookPage', { ...at, on: false }).catch(() => undefined)
  void window.shikaki.call('placeLooks', { ...at, shown: null }).catch(() => undefined)
  put(lookKey(at), undefined)
}
export const hasPending = (at: LookAt) => !!all.get(lookKey(at))?.pending
/** What the person asks of the app from the panel over the page. */
export const onSaid = (fn: (said: LookAt & { say: 'leave' | 'save' | 'attach'; text?: string }) => void) =>
  window.shikaki.listen((...[kind, data]) => {
    if (kind === 'looksSaid') fn(data)
  })
