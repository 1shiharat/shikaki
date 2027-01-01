import { useSyncExternalStore } from 'react'
import { ownPane } from '../../core/work/commands'
import { divide, leaves, single, type Split } from '../files/panes'

/** Terminals somebody opened next to the CLI of a conversation. They stay while other conversations are read. */
const splits = new Map<number, Split>()
const watchers = new Set<() => void>()
const watch = (tell: () => void) => {
  watchers.add(tell)
  return () => watchers.delete(tell)
}
function write(sid: number, split?: Split) {
  if (split && split.shape !== ownPane) splits.set(sid, split)
  else splits.delete(sid)
  for (const tell of watchers) tell()
}
export const besideOwn = (sid: number) => {
  const split = splits.get(sid)
  return split ? leaves(split.shape).filter((pane) => pane !== ownPane) : []
}
export const useOwnSplit = (sid: number) => useSyncExternalStore(watch, () => splits.get(sid))
export function changeOwnSplit(sid: number, update: (split: Split) => Split | undefined) {
  const next = update(splits.get(sid) ?? single(ownPane))
  if (next) write(sid, next)
}
export const forgetOwnSplit = (sid: number) => write(sid)
/** The CLI begins again, next to the terminals that are still there. */
export function withOwn(sid: number) {
  const split = splits.get(sid)
  if (split && !leaves(split.shape).includes(ownPane))
    write(sid, divide(split, split.chosen, ownPane, 'left'))
}
