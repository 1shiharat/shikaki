import { useEffect, useRef, useState } from 'react'

const rest = 600
/** What the person may say next, once an answer they were waiting for has come to its end. */
export function useNextWords(sid: number, now: { on: boolean; busy: boolean; empty: boolean }) {
  const [words, setWords] = useState('')
  const was = useRef(now.busy)
  const at = useRef(now)
  at.current = now
  useEffect(() => {
    const ended = was.current && !now.busy
    was.current = now.busy
    // Something new is being asked, so what fitted the last answer does not fit any more.
    setWords('')
    if (!ended) return
    let live = true
    const timer = setTimeout(() => {
      if (!at.current.on || !at.current.empty) return
      void window.shikaki.call('nextWords', { sid }).then(
        (found) => live && setWords(found),
        () => undefined
      )
    }, rest)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [now.busy])
  return {
    words: now.on && now.empty && !now.busy ? words : '',
    take: () => {
      setWords('')
      return words
    }
  }
}
