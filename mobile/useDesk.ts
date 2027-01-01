import { useEffect, useRef, useState } from 'react'
import { ask, Over, paired } from './bridge'
import { take, type Known } from './take'

/** Follows the computer for as long as somebody looks. */
export function useDesk(sid?: number) {
  const [known, set] = useState<Known>({ line: paired() ? 'begin' : 'over', talks: new Map() })
  const at = useRef(0)
  useEffect(() => {
    if (!paired()) return
    let over = false,
      misses = 0,
      request: AbortController | undefined,
      wake: (() => void) | undefined
    const rest = (ms: number) =>
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms)
        wake = () => {
          clearTimeout(timer)
          resolve()
        }
      })
    // A phone that slept may hold a dead line, so it asks anew.
    const nudge = () => {
      request?.abort()
      wake?.()
    }
    async function follow() {
      while (!over) {
        if (document.hidden) {
          await rest(3600000)
          continue
        }
        const mine = (request = new AbortController())
        let silent = false
        const limit = setTimeout(() => {
          silent = true
          mine.abort()
        }, 30000)
        try {
          const news = await ask('sync', { at: at.current, sid }, mine.signal)
          if (over) return
          at.current = news.at
          misses = 0
          set((old) => take(old, news, sid))
        } catch (e) {
          if (over) return
          at.current = 0
          if (e instanceof Over) return set((old) => ({ ...old, line: 'over' }))
          if (mine.signal.aborted && !silent) continue
          // One miss may be a change of network.
          if (++misses > 1) set((old) => ({ ...old, line: 'lost' }))
          await rest(Math.min(10000, 400 * 2 ** misses))
        } finally {
          clearTimeout(limit)
        }
      }
    }
    void follow()
    document.addEventListener('visibilitychange', nudge)
    window.addEventListener('online', nudge)
    window.addEventListener('offline', nudge)
    return () => {
      over = true
      document.removeEventListener('visibilitychange', nudge)
      window.removeEventListener('online', nudge)
      window.removeEventListener('offline', nudge)
      nudge()
    }
  }, [sid])
  return known
}
