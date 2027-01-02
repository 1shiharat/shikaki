import { useLayoutEffect, useRef, useState } from 'react'
import { tr } from '../i18n'
import { preferencesStore as storage } from '../shell/preferences'
const { call } = window.shikaki
/** Puts words into the draft of a conversation that is not on screen. */
export async function addToHidden(sid: number, value: string) {
  const old = storage.getItem(`draft:${sid}`) ?? ''
  const body = (old.trim() ? old.replace(/\s*$/, '\n\n') : '') + value + '\n'
  storage.setItem(`draft:${sid}`, body)
  storage.setItem(`unsaved:${sid}`, '1')
  await call('draft', { sid, body })
}
type Kept = { sid: number; body: string }
/**
 * What is written in each conversation. The words and the conversation they belong to change together, so that
 * nothing typed at the moment of leaving ends up in the next one, or nowhere.
 */
export function useDraft(sid: number, load: () => string) {
  const [held, hold] = useState<Kept & { left?: Kept }>({ sid: 0, body: '' })
  const now = held.sid === sid ? held : { sid, body: load(), left: { sid: held.sid, body: held.body } }
  if (now !== held) hold(now)
  const [setDraft] = useState(
    () => (next: string | ((old: string) => string)) =>
      hold((old) => ({ ...old, body: typeof next === 'string' ? next : next(old.body) }))
  )
  return { draft: now.body, setDraft, left: now.left }
}
export function useDraftPersistence(
  sid: number,
  draft: string,
  left: Kept | undefined,
  setError: (message: string) => void
) {
  const kept = useRef<Kept>({ sid: 0, body: '' })
  function keep(now: Kept) {
    const key = `draft:${now.sid}` as const,
      marker = `unsaved:${now.sid}` as const
    try {
      storage.setItem(key, now.body)
      storage.setItem(marker, '1')
    } catch {
      setError(tr('storageError'))
    }
    void call('draft', now)
      .then(() => {
        if (storage.getItem(key) === now.body) {
          storage.removeItem(marker)
          if (!now.body) storage.removeItem(key)
        }
      })
      .catch(() => setError(tr('storageError')))
  }
  useLayoutEffect(() => {
    const before = kept.current
    kept.current = { sid, body: draft }
    if (before.sid !== sid) {
      // The last words may have come together with the change, before anybody could keep them.
      if (left?.sid && left.sid === before.sid && left.body !== before.body) keep(left)
      if (sid && draft) keep(kept.current)
    } else if (sid && before.body !== draft) keep(kept.current)
  }, [sid, draft])
}
