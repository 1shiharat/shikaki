import { useEffect, useRef, useSyncExternalStore } from 'react'
import type { Download, PageAsk, PageAt, PageState } from '../../shared/browser'
import * as tabs from '../workspace/model'
import { seenIcon } from './kept'
import { updateArea } from '../workspace/useArea'

/** What the pages of every conversation are doing, also while nobody looks at them. */
const states = new Map<string, PageState>()
const asks = new Map<string, PageAsk[]>()
const nothing: PageAsk[] = []
let saved: Download[] = []
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
const tell = () => {
  for (const listener of listeners) listener()
}
const keyOf = ({ sid, page }: PageAt) => sid + ':' + page
const tabIdOf = (page: number) => tabs.webTab(page).id

export function keepState(state: PageState) {
  states.set(keyOf(state), state)
  tell()
}
export function keepAsks(at: PageAt, list: PageAsk[]) {
  if (!list.length && !asks.has(keyOf(at))) return
  if (list.length) asks.set(keyOf(at), list)
  else asks.delete(keyOf(at))
  tell()
}
export const usePageState = (at: PageAt) => useSyncExternalStore(subscribe, () => states.get(keyOf(at)))
export const usePageAsks = (at: PageAt) =>
  useSyncExternalStore(subscribe, () => asks.get(keyOf(at)) ?? nothing)
/** Files that would be lost together with the last secret page. */
export const loadsInSecret = () =>
  saved.some((x) => x.secret && ['running', 'paused', 'held'].includes(x.state))
export const useDownloads = () => useSyncExternalStore(subscribe, () => saved)

/** Keeps the tabs true to what their pages do. It listens once for the whole window. */
export function usePageNews(notice: (done: Download) => void) {
  const latest = useRef(notice)
  latest.current = notice
  useEffect(() => {
    const { call, listen } = window.shikaki
    void call('downloads')
      .then((list) => {
        saved = list
        tell()
      })
      .catch(() => undefined)
    return listen((...[kind, data]) => {
      if (kind === 'browserState' && !data.frame) {
        keepState(data)
        const { sid, page, url, title } = data
        if (data.icon) seenIcon(url)
        if (url) updateArea(sid, (a) => tabs.patch(a, tabIdOf(page), { url, name: title.slice(0, 200) }))
      }
      if (kind === 'pageOpened') {
        const { sid, page, url, from, front, agent, secret } = data
        const tab = secret ? tabs.secretTab(url || undefined, page) : tabs.webTab(page, url || undefined)
        if (agent) return updateArea(sid, (a) => tabs.openByAgent(a, tab))
        updateArea(sid, (a) => tabs.openBeside(a, tab, tabIdOf(from), front))
      }
      if (kind === 'pageClosed') {
        states.delete(keyOf(data))
        updateArea(data.sid, (a) => tabs.close(a, [tabIdOf(data.page)]))
        tell()
      }
      if (kind === 'pageAsk')
        keepAsks(data, [...(asks.get(keyOf(data)) ?? []).filter((x) => x.id !== data.id), data])
      if (kind === 'pageAskOver') {
        const list = [...asks.values()].find((x) => x.some((ask) => ask.id === data))
        if (list)
          keepAsks(
            list[0],
            list.filter((x) => x.id !== data)
          )
      }
      if (kind === 'downloads') {
        const before = new Map(saved.map((x) => [x.id, x.state]))
        saved = data
        tell()
        for (const x of data)
          if (x.state === 'done' && ['running', 'paused'].includes(before.get(x.id) ?? '')) latest.current(x)
      }
    })
  }, [])
}
