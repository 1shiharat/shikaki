import { useEffect, useRef, useSyncExternalStore } from 'react'
import { ownPane, taskOf } from '../../core/work/commands'
import type { NotificationArgs } from '../../shared/ipc'
import { providerName, tr } from '../i18n'
import { init } from '../settings/preferences'
import { toast } from '../shell/toast'
import { commandLook } from '../work/commands'

const { call, listen } = window.shikaki
export const paneName = (pane: number, agent?: string) => {
  const task = taskOf(pane)
  return task
    ? tr(commandLook[task].label)
    : pane === ownPane
      ? providerName(agent ?? '') + ' CLI'
      : (agent ? providerName(agent) : tr('terminal')) + ' ' + (pane + 1)
}
/** Terminals something can be said about, each by its conversation and its number. */
function marks() {
  let now: ReadonlySet<string> = new Set()
  const watchers = new Set<() => void>()
  const watch = (tell: () => void) => {
    watchers.add(tell)
    return () => watchers.delete(tell)
  }
  return {
    has: (key: string) => now.has(key),
    set(key: string, on: boolean) {
      if (now.has(key) === on) return
      const next = new Set(now)
      if (on) next.add(key)
      else next.delete(key)
      now = next
      for (const tell of watchers) tell()
    },
    use: () => useSyncExternalStore(watch, () => now)
  }
}
/** They called while nobody looked at them. Their tabs carry a mark until somebody does. */
const calling = marks()
/** The agent in them works right now. */
const working = marks()
export const useCalling = calling.use
export const useWorking = working.use
export const looked = (sid: number, pane: number) => calling.set(sid + ':' + pane, false)
const inSight = (key: string) =>
  document.hasFocus() && !!document.querySelector(`.terminalPane[data-owner="${key}"]:not([hidden])`)

type Call = Extract<NotificationArgs, ['called', unknown]>[1]
/** Tells about a terminal that rang, said something or ended while it was out of sight. */
export function useTerminalNews(on: {
  /** The name of a conversation other than the one shown, with a mark behind it. */
  name: (sid: number) => string
  show: (call: Call) => void
}) {
  const latest = useRef(on)
  latest.current = on
  useEffect(() => {
    void call('terminals')
      .then((list) => list.forEach((x) => x.working && working.set(x.sid + ':' + x.pane, true)))
      .catch(() => undefined)
    return listen((...[kind, data]) => {
      if (kind === 'working') working.set(data.sid + ':' + data.pane, data.on)
      if (kind === 'exit') working.set(data, false)
    })
  }, [])
  useEffect(
    () =>
      listen((...[kind, data]) => {
        if (kind !== 'called') return
        const { sid, pane, agent, words, over } = data
        const key = sid + ':' + pane
        const options = init()
        if (options.terminal?.tell === false || inSight(key)) return
        // One that rings again and again is told once, until somebody has looked.
        const again = calling.has(key)
        calling.set(key, true)
        if (again && over === undefined) return
        const what =
          over === undefined ? words || tr('termCalls') : tr('termOver') + (over ? ` (${over})` : '')
        const title = latest.current.name(sid) + paneName(pane, agent)
        if (document.hasFocus())
          toast(title + ' · ' + what, {
            kind: over ? 'error' : 'info',
            action: { label: tr('openIt'), run: () => latest.current.show(data) }
          })
        else if (options.notify)
          void call('notify', { sid, title: title.slice(0, 100), message: what.slice(0, 180) })
      }),
    []
  )
}
