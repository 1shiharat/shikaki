import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { within } from '../../core/notes/place'

type Spot = { x: number; y: number }
/** Lets something be dragged by a part of it, and keeps it inside of the window. */
export function useMovable(card: React.RefObject<HTMLElement | null>) {
  const [spot, setSpot] = useState<Spot>()
  const [moved, setMoved] = useState(false)
  const held = useRef<{ x: number; y: number; began: boolean }>(undefined)
  const size = () => ({ width: card.current?.offsetWidth ?? 0, height: card.current?.offsetHeight ?? 0 })
  const fit = (at: Spot) => within(at, size(), { width: innerWidth, height: innerHeight })
  useEffect(() => {
    const stay = () => setSpot((old) => old && fit(old))
    window.addEventListener('resize', stay)
    return () => window.removeEventListener('resize', stay)
  }, [])
  // What grows while it is open must not grow out of the window.
  useLayoutEffect(() => {
    const el = card.current
    if (!el) return
    const watch = new ResizeObserver(() =>
      setSpot((old) => {
        const next = old && fit(old)
        return next?.x === old?.x && next?.y === old?.y ? old : next
      })
    )
    watch.observe(el)
    return () => watch.disconnect()
  }, [card.current])
  return {
    spot,
    moved,
    put(next?: Spot) {
      setMoved(false)
      setSpot(next)
    },
    handle: {
      onPointerDown(e: React.PointerEvent) {
        if (e.button || (e.target as Element).closest('button')) return
        const box = card.current?.getBoundingClientRect()
        if (!box) return
        held.current = { x: e.clientX - box.x, y: e.clientY - box.y, began: false }
        e.currentTarget.setPointerCapture(e.pointerId)
      },
      onPointerMove(e: React.PointerEvent) {
        const at = held.current
        if (!at) return
        at.began = true
        setMoved(true)
        setSpot(fit({ x: e.clientX - at.x, y: e.clientY - at.y }))
      },
      onPointerUp() {
        held.current = undefined
      },
      onPointerCancel() {
        held.current = undefined
      }
    }
  }
}
