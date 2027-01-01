import { useEffect, useState } from 'react'
import { hubLists, type HubAnswer, type HubList } from '../../shared/hub'

type Entry = { answer?: HubAnswer; at: number; loading?: Promise<void> }
/** What GitHub said last, kept while the window lives. The page and the sidebar show the same numbers. */
const known = new Map<string, Entry>()
const watchers = new Set<() => void>()
const changed = () => watchers.forEach((tell) => tell())
const keyOf = (project: number, list: HubList) => project + ':' + list
export const listOf = (project: number, list: HubList) => known.get(keyOf(project, list))

// Two requests at a time are enough for a person, and polite to GitHub.
let running = 0
const waiting: (() => void)[] = []
async function turn<T>(work: () => Promise<T>) {
  if (running >= 2) await new Promise<void>((go) => waiting.push(go))
  running++
  try {
    return await work()
  } finally {
    running--
    waiting.shift()?.()
  }
}
/** Reads a list unless it is fresh enough. */
export function readHub(project: number, list: HubList, age = 0) {
  const key = keyOf(project, list)
  const entry = known.get(key) ?? { at: 0 }
  if (entry.loading) return entry.loading
  if (Date.now() - entry.at < age) return Promise.resolve()
  entry.loading = turn(() => window.shikaki.call('hub', { project, list }))
    .then(
      (answer) => {
        // A short failure does not take away what was already read.
        if (answer.state !== 'failed' || !entry.answer?.items.length) entry.answer = answer
        entry.at = Date.now()
      },
      () => {
        entry.answer ??= { state: 'failed', items: [] }
        entry.at = Date.now()
      }
    )
    .finally(() => {
      entry.loading = undefined
      changed()
    })
  known.set(key, entry)
  changed()
  return entry.loading
}
export function useHubStore() {
  const [, bump] = useState(0)
  useEffect(() => {
    const tell = () => bump((n) => n + 1)
    watchers.add(tell)
    return () => void watchers.delete(tell)
  }, [])
}
const minutes = (n: number) => n * 60000
/** Keeps the numbers of the open page current while someone can see it. */
export function useHub(project: number) {
  useHubStore()
  useEffect(() => {
    const read = (age: number) => {
      if (!document.hidden) for (const list of hubLists) void readHub(project, list, age)
    }
    read(minutes(1))
    const timer = setInterval(() => read(minutes(3)), minutes(1))
    const back = () => read(minutes(3))
    document.addEventListener('visibilitychange', back)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', back)
    }
  }, [project])
}
/** Counts the reviews that wait for this person, for the repositories in the sidebar. */
export function useReviews(projects: string, on: boolean) {
  useHubStore()
  useEffect(() => {
    if (!on || !projects) return
    const read = () => {
      if (document.hidden) return
      for (const project of projects.split(',').slice(0, 10).map(Number)) {
        const state = listOf(project, 'reviews')?.answer?.state
        // Without GitHub or an account there is nothing to ask for again and again.
        if (!state || state === 'ok' || state === 'failed') void readHub(project, 'reviews', minutes(10))
      }
    }
    const first = setTimeout(read, 3000)
    const timer = setInterval(read, minutes(2))
    return () => {
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [projects, on])
}
export const reviewsOf = (project: number) => listOf(project, 'reviews')?.answer?.items.length ?? 0
