import { useEffect, useState } from 'react'

/** The current time, refreshed only while something on screen depends on it. */
export function useNow(interval: number, active = true) {
  const [now, set] = useState(Date.now)
  useEffect(() => {
    if (!active) return
    set(Date.now())
    const timer = setInterval(() => {
      if (!document.hidden) set(Date.now())
    }, interval)
    return () => clearInterval(timer)
  }, [interval, active])
  return now
}
