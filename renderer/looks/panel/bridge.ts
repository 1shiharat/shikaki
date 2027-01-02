import { createContext, useContext, useEffect, useRef, useSyncExternalStore } from 'react'
import type { Kept, LookCommand, Looked, Picked, Styles } from '../../../core/looks/edits'
import type { PanelAsk, PanelBridge, PanelNews } from '../../../shared/looks'

declare global {
  interface Window {
    looking: PanelBridge
  }
}
let now: PanelNews = {}
const listeners = new Set<() => void>()
const lefts = new Set<() => void>()
/** What a keyboard is still putting together belongs to it alone, in every field there is. */
export const aside = (to: Window) =>
  to.addEventListener(
    'keydown',
    (e) => {
      if (e.isComposing || e.keyCode === 229) e.stopImmediatePropagation()
    },
    true
  )
/** In a field with something typed this takes back only that, and not a step before it. */
export function takesBack(e: React.KeyboardEvent, draft: string | undefined, back: () => void) {
  const letter = e.key.toLowerCase()
  if (draft === undefined || !(e.metaKey || e.ctrlKey) || (letter !== 'z' && letter !== 'y')) return false
  e.preventDefault()
  e.stopPropagation()
  if (letter === 'z' && !e.shiftKey) back()
  return true
}
export function begin() {
  aside(window)
  window.looking.listen(({ left, settle, ...news }) => {
    if (left) for (const x of lefts) x()
    if (settle) void settled()
    now = { ...now, ...news }
    for (const x of listeners) x()
  })
  void ask({ ask: 'ready' })
}
const subscribe = (then: () => void) => {
  listeners.add(then)
  return () => {
    listeners.delete(then)
  }
}
export const useNews = () => useSyncExternalStore(subscribe, () => now)
/** The person went on in the page. */
export function onLeft(then: () => void) {
  lefts.add(then)
  return () => {
    lefts.delete(then)
  }
}
export const ask = (what: PanelAsk) => window.looking.ask(what).catch(() => undefined)

/** Something typed that does not count yet. */
type Draft = { on: boolean; commit: () => void }
const drafts = new Set<React.RefObject<Draft>>()
/** Registers a field, so that what was typed in it counts before anything is saved or handed on. */
export function useDraft(on: boolean, commit: () => void) {
  const now = useRef<Draft>({ on, commit })
  now.current = { on, commit }
  useEffect(() => {
    drafts.add(now)
    return () => {
      drafts.delete(now)
    }
  }, [])
}
const asked = new Set<Promise<unknown>>()
/** Answers once everything that was typed has reached the page. */
async function settled() {
  for (const { current } of drafts) if (current.on) current.commit()
  flush()
  await Promise.all(asked)
  void ask({ ask: 'settled' })
}
function look(command: LookCommand) {
  const answer = ask({ ask: 'look', command }).finally(() => asked.delete(answer))
  asked.add(answer)
}

/** A hand moves more often than anything is drawn. Of each run only the last wish of a frame goes out. */
let waiting: LookCommand | undefined
function flush() {
  const command = waiting
  waiting = undefined
  if (command) look(command)
}
export function send(command: LookCommand) {
  if (command.do !== 'style' || command.run === undefined) {
    flush()
    return look(command)
  }
  if (waiting?.do === 'style' && waiting.run !== command.run) flush()
  if (!waiting) requestAnimationFrame(flush)
  waiting = command
}
let runs = Date.now()
/** Changes that belong together are taken back together. */
export const nextRun = () => ++runs

export type Change = (x: Picked, i: number) => Styles | undefined
/** Changes each of several elements in its own way, as one step. */
export function change(picks: Picked[], set: Change, run?: number, kept?: (x: Picked, i: number) => Kept) {
  const sets = picks.map((x, i) => ({ id: x.id, set: set(x, i) ?? {}, kept: kept?.(x, i) }))
  if (sets.length) send({ do: 'style', sets, run })
}
/** What every section works with. */
export type Desk = {
  picks: Picked[]
  state: Looked
  /** The name of the file that is changed. On a page of the browser there is none. */
  paper?: string
  open: (pop: Pop | undefined) => void
  /** What the window for colors was opened for. */
  popped?: string
  /** Says at the foot why something did not happen. */
  say: (text: string) => void
}
/** Something that opens beside the panel, at the height of what it was opened from. */
export type Pop = {
  id: string
  from: number
  title: string
  body: (close: () => void) => React.ReactNode
  undo?: () => void
}
export const Desk = createContext<Desk>({
  picks: [],
  state: {} as Looked,
  open: () => undefined,
  say: () => undefined
})
export const useDesk = () => useContext(Desk)
