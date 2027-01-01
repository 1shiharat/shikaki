import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'

/** Keep the newest line in view only while the person is already reading the end. */
export function useFollow(ref: RefObject<HTMLElement | null>, scope: number) {
  const following = useRef(true)
  const [away, setAway] = useState(false)
  const toEnd = useCallback(() => {
    const box = ref.current
    if (!box) return
    following.current = true
    setAway(false)
    box.scrollTop = box.scrollHeight
  }, [ref])
  /** Stay at the place the person was taken to, even while more lines arrive below. */
  const hold = useCallback(() => {
    const box = ref.current
    if (!box || box.scrollHeight - box.scrollTop - box.clientHeight < 40) return
    following.current = false
    setAway(true)
  }, [ref])
  useEffect(() => {
    const box = ref.current
    if (!box) return
    toEnd()
    let last = box.scrollTop
    const scroll = () => {
      const rest = box.scrollHeight - box.scrollTop - box.clientHeight
      // Only an upward movement by the person stops following. Growing content must not.
      if (box.scrollTop < last - 2 && rest > 40) following.current = false
      if (rest < 40) following.current = true
      last = box.scrollTop
      setAway(!following.current)
    }
    const grow = () => {
      if (following.current) box.scrollTop = box.scrollHeight
    }
    const observer = new ResizeObserver(grow)
    observer.observe(box)
    if (box.firstElementChild) observer.observe(box.firstElementChild)
    box.addEventListener('scroll', scroll, { passive: true })
    return () => {
      observer.disconnect()
      box.removeEventListener('scroll', scroll)
    }
  }, [ref, scope, toEnd])
  return { away, toEnd, hold }
}
