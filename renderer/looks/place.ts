import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useCovered } from '../shell/covered'

const { call } = window.shikaki
/** Keeps what the system draws where its place on the page is, and leaves a picture of it when it has to step aside. */
export function usePlaced(
  surface: React.RefObject<HTMLDivElement | null>,
  id: number | undefined,
  options: { ready: boolean; wide?: number; round: number; placed?: (scale: number) => void }
) {
  const { ready, wide, round } = options
  const [still, setStill] = useState<string>()
  const covered = useCovered(surface)
  const told = useRef(options.placed)
  told.current = options.placed
  useEffect(() => {
    if (!covered || !ready || id === undefined) return setStill(undefined)
    let live = true
    void call('freezePaper', { paper: id })
      .then((x) => live && setStill(x))
      .catch(() => live && setStill(''))
    return () => {
      live = false
    }
  }, [covered, ready, id])
  const visible = ready && still === undefined
  useLayoutEffect(() => {
    const el = surface.current
    if (!el || id === undefined) return
    const hide = () => void call('placePaper', { paper: id, spot: null }).catch(() => undefined)
    if (!visible) return hide()
    const place = () => {
      const { x, y, width, height } = el.getBoundingClientRect()
      void call('placePaper', { paper: id, spot: { x, y, width, height, wide } }).catch(() => undefined)
      told.current?.(Math.max(1, Math.min(10, (wide ?? width) / (width || 1))))
    }
    place()
    const watch = new ResizeObserver(place)
    watch.observe(el)
    window.addEventListener('resize', place)
    document.addEventListener('transitionend', place, true)
    return () => {
      hide()
      watch.disconnect()
      window.removeEventListener('resize', place)
      document.removeEventListener('transitionend', place, true)
    }
  }, [visible, id, wide, round])
  return { still, visible }
}
