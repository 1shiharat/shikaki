import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChatMessage, Run } from '../../shared/model'

const pageSize = 80
/** The newest messages plus everything the person has scrolled back to. */
export function useHistory(sid: number, latest: ChatMessage[], run: Run) {
  const [older, setOlder] = useState<ChatMessage[]>([])
  const [detached, setDetached] = useState<ChatMessage[]>()
  const [ended, setEnded] = useState(latest.length < pageSize)
  const [loading, setLoading] = useState(false)
  const shown = useRef(latest)
  useEffect(() => {
    // The window of newest messages slides. Keep what falls out while older text is on screen.
    const first = latest[0]?.id
    const dropped = first === undefined ? [] : shown.current.filter((m) => m.id < first)
    shown.current = latest
    if (dropped.length)
      setOlder((old) => {
        const last = old.at(-1)?.id ?? 0
        return [...old, ...dropped.filter((m) => m.id > last)]
      })
  }, [latest])
  const loaded = older.length ? [...older, ...latest] : latest
  const messages = detached ?? loaded
  const reachable = useRef(loaded)
  reachable.current = loaded
  const first = messages[0]?.id
  const busy = useRef(false)
  const more = useCallback(async () => {
    if (busy.current || first === undefined) return false
    busy.current = true
    setLoading(true)
    try {
      const page = await run('history', { sid, before: first })
      if (!page) return false
      if (page.length < pageSize) setEnded(true)
      if (!page.length) return false
      const put = (old: ChatMessage[]) => [...page, ...old]
      if (detached) setDetached((old) => old && put(old))
      else setOlder(put)
      return true
    } finally {
      busy.current = false
      setLoading(false)
    }
  }, [sid, first, !!detached])
  const jump = useCallback(
    async (id: number) => {
      // Stay with the live messages when the target is among them, so new answers keep arriving.
      if (reachable.current.some((m) => m.id === id)) return setDetached(undefined)
      const page = await run('jump', { sid, id })
      if (!page?.length) return
      setEnded(false)
      setDetached(page)
    },
    [sid]
  )
  const back = useCallback(() => {
    setDetached(undefined)
    setEnded(false)
  }, [])
  return { messages, more: ended ? undefined : more, loading, jump, detached: !!detached, back }
}
