import { useEffect, useRef, type RefObject } from 'react'
import { ask } from './bridge'
import { isFilled, openedOf, type DraftNow, type Open } from './draft'

/**
 * Tells the app every change of what is being written. The page and this layer can go at any moment, and nobody
 * is asked before. `full` is called when there was no room for a picture, which is then taken away again.
 */
export function useHeld(draft: DraftNow, saving: RefObject<boolean>, full: () => void) {
  const { open } = draft
  const last = useRef<{ id: string; pictures: string[] }>(undefined)
  const send = (now: Open) => {
    const before = last.current?.id === now.id ? last.current.pictures : []
    const { pictures } = now
    last.current = { id: now.id, pictures }
    const told = ask('hold', {
      doc: now.doc,
      draft: openedOf(now),
      ...(pictures !== before && { pictures })
    })
    return told.then(({ room }) => {
      if (room) return true
      last.current = { id: now.id, pictures: before }
      draft.setPictures(() => before)
      full()
      return false
    })
  }
  useEffect(() => {
    if (!open || saving.current) return
    if (isFilled(open)) return void send(open).catch(() => undefined)
    if (last.current?.id !== open.id) return
    last.current = undefined
    void ask('letGo', { id: open.id }).catch(() => undefined)
  }, [open])
  return {
    send,
    /** It was there already, so nothing of it is sent again. */
    know: ({ id, pictures }: Open) => void (last.current = { id, pictures }),
    /** The person threw it away, or it is a note now. */
    forget(drop: boolean) {
      const { id } = last.current ?? {}
      last.current = undefined
      if (drop && id) void ask('letGo', { id }).catch(() => undefined)
    }
  }
}
