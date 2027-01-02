import { useSyncExternalStore } from 'react'
import { mostFiles } from '../../shared/attachments'
import type { Picked } from '../../shared/ipc'

export type FileRef = Picked
/** Files that stand in the draft of each conversation, for as long as the window lives. */
const kept = new Map<number, FileRef[]>()
/** Files added to a request that waits for its turn and is being changed. */
const beside = new Map<string, string[]>()
const listeners = new Set<() => void>()
const none: FileRef[] = []
/** The app keeps what stands in a draft, and only that. */
const declare = () => {
  const ids = [...kept.values()].flatMap((list) => list.map((x) => x.id))
  void window.shikaki
    .call('holdFiles', { ids: [...ids, ...[...beside.values()].flat()] })
    .catch(() => undefined)
}
export const readFiles = (sid: number) => kept.get(sid) ?? none
export function changeFiles(sid: number, change: (old: FileRef[]) => FileRef[]) {
  const next = change(readFiles(sid)).slice(0, mostFiles)
  if (next.length) kept.set(sid, next)
  else kept.delete(sid)
  for (const listener of listeners) listener()
  declare()
}
export const addFiles = (sid: number, added: FileRef[]) =>
  changeFiles(sid, (old) => [...old, ...added.filter((x) => !old.some((y) => y.id === x.id))])
export const dropFiles = (sid: number, gone: FileRef[]) =>
  changeFiles(sid, (old) => old.filter((x) => !gone.some((y) => y.id === x.id)))
/** Without ids nothing of it is needed any more. */
export function holdBeside(key: string, ids?: string[]) {
  if (ids?.length) beside.set(key, ids)
  else if (!beside.delete(key)) return
  declare()
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
export const useFiles = (sid: number) => useSyncExternalStore(subscribe, () => readFiles(sid))

export type WaitingFiles = [sid: number, files: FileRef[]][]
/** For the time in which the window loads again. The pictures themselves may be too much to keep there. */
export const packFiles = (sid: number, bare: boolean): WaitingFiles =>
  [...kept].map(([id, list]) => [
    id,
    list.map(({ src, ...rest }) => (src && id === sid && !bare ? { ...rest, src } : rest))
  ])
export function restoreFiles(files: WaitingFiles) {
  for (const [sid, list] of files) kept.set(sid, list)
}
/** What an earlier window held is known to nobody now. */
export const beginFiles = declare
