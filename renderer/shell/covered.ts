import { useEffect, useRef, useState } from 'react'

/** The page is drawn by the system above everything else, so it has to step aside for menus and dialogs. */
export function useCovered(surface: React.RefObject<HTMLDivElement | null>) {
  const [covered, set] = useState(false)
  const look = useRef<() => void>(undefined)
  useEffect(() => {
    let frame = 0
    const check = () => {
      frame = 0
      const box = surface.current?.getBoundingClientRect()
      if (!box) return
      const over = [...document.querySelectorAll(':popover-open:not(.tip, .toasts), .toast')].some((el) => {
        const at = el.getBoundingClientRect()
        return at.left < box.right && at.right > box.left && at.top < box.bottom && at.bottom > box.top
      })
      set(over || !!document.querySelector('dialog[open], [data-dragged=true], [data-dropping=true]'))
    }
    const soon = () => {
      frame ||= requestAnimationFrame(check)
    }
    look.current = soon
    const watch = new MutationObserver(soon)
    const toasts = document.querySelector('.toasts')
    if (toasts) watch.observe(toasts, { childList: true })
    const events = ['toggle', 'dragstart', 'dragend', 'dragenter', 'drop'] as const
    for (const name of events) document.addEventListener(name, soon, true)
    return () => {
      cancelAnimationFrame(frame)
      watch.disconnect()
      for (const name of events) document.removeEventListener(name, soon, true)
    }
  }, [])
  useEffect(() => {
    if (!covered) return
    // What is taken out of the window while it is open never says that it closed. Nor does what it stood in.
    const watch = new MutationObserver(() => look.current?.())
    watch.observe(document.documentElement, { childList: true, subtree: true })
    return () => watch.disconnect()
  }, [covered])
  return covered
}
