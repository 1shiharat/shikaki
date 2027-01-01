import { useEffect, useRef, useState } from 'react'
import type { PageAt } from '../../shared/browser'

/** Several pages of one conversation can follow the same folder. */
const followers = new Map<number, number>()
function count(sid: number, by: 1 | -1) {
  const before = followers.get(sid) ?? 0
  followers.set(sid, before + by)
  const { call } = window.shikaki
  if (!before && by > 0) return call('followFiles', { sid, on: true })
  if (before + by === 0) void call('followFiles', { sid, on: false }).catch(() => undefined)
  return Promise.resolve()
}
/** A change so soon after a reload was probably caused by it. */
const ECHO = 1500
/**
 * Loads a page again when files of the project change. What the person has written stops it, and while an
 * agent uses the page it waits.
 */
export function useFollow(at: PageAt, on: boolean, busy: boolean, gaveUp: () => void) {
  const [held, setHeld] = useState(false)
  const waits = useRef(false)
  const last = useRef({ at: 0, echoes: 0 })
  const latest = useRef(gaveUp)
  latest.current = gaveUp
  async function renew() {
    const { call } = window.shikaki
    const now = Date.now()
    const echoes = now - last.current.at < ECHO ? last.current.echoes + 1 : 0
    if (echoes >= 3) {
      last.current = { at: 0, echoes: 0 }
      return latest.current()
    }
    const result = await call('renewPage', at).catch(() => 'done' as const)
    waits.current = result === 'used'
    setHeld(result === 'written')
    if (result === 'done') last.current = { at: Date.now(), echoes }
  }
  const { sid, page } = at
  useEffect(() => {
    if (!on) return
    void count(sid, 1).catch(() => latest.current())
    const stop = window.shikaki.listen((...[kind, data]) => {
      if (kind === 'filesChanged' && data.sid === sid) void renew()
    })
    return () => {
      stop()
      void count(sid, -1)
      waits.current = false
      setHeld(false)
    }
  }, [sid, page, on])
  useEffect(() => {
    if (!busy && waits.current) void renew()
  }, [busy])
  return { held, settle: () => setHeld(false) }
}
