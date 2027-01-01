import { useEffect, type RefObject } from 'react'

/** Closes a card that hangs from a button: by a press beside it, or by Escape. */
export function useDismiss(open: boolean, box: RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => {
      // A menu that the card opened lies outside of it, but belongs to it.
      const target = e.target instanceof Element ? e.target : undefined
      if (target && !box.current?.contains(target) && !target.closest('.menu, .toasts')) close()
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.menu:popover-open')) return
      e.stopPropagation()
      close()
      box.current?.querySelector<HTMLElement>('[aria-expanded]')?.focus()
    }
    addEventListener('pointerdown', outside, true)
    addEventListener('keydown', escape, true)
    return () => {
      removeEventListener('pointerdown', outside, true)
      removeEventListener('keydown', escape, true)
    }
  }, [open])
}
