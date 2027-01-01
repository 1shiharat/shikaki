import { useLayoutEffect, useRef } from 'react'
import { tr } from '../i18n'
import { preferencesStore as storage } from '../shell/preferences'
const { call } = window.shikaki
export function useDraftPersistence(sid: number, draft: string, setError: (message: string) => void) {
  const draftSid = useRef(0)
  useLayoutEffect(() => {
    if (draftSid.current === sid && sid) {
      const key = `draft:${sid}` as const,
        marker = `unsaved:${sid}` as const
      try {
        storage.setItem(key, draft)
        storage.setItem(marker, '1')
      } catch {
        setError(tr('storageError'))
      }
      void call('draft', { sid, body: draft })
        .then(() => {
          if (storage.getItem(key) === draft) {
            storage.removeItem(marker)
            if (!draft) storage.removeItem(key)
          }
        })
        .catch(() => setError(tr('storageError')))
    }
    draftSid.current = sid
  }, [sid, draft])
}
