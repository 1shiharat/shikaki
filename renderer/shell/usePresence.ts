import { useEffect } from 'react'
import { systemWords, type SystemWords } from '../../shared/presence'
import type { Preferences } from '../../shared/theme'
import { locale, tr } from '../i18n'

const { call } = window.shikaki
/** What became of the key for the whole computer, for the page where it is chosen. */
let taken = false
const listeners = new Set<() => void>()
export const quickTaken = () => taken
export function watchQuick(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}
/** Tells the system part of the app how to show itself, in the language and with the keys of the person. */
export function usePresence({ keys, tray, awake, quick }: Preferences) {
  const lang = locale
  useEffect(() => {
    const words = Object.fromEntries(systemWords.map((x) => [x, tr(x)])) as SystemWords
    void call('present', { words, keys, tray: !!tray, awake: !!awake, quick: quick ?? '' })
      .then((reply) => {
        taken = reply.quick === 'taken'
        for (const listener of listeners) listener()
      })
      .catch(() => undefined)
  }, [lang, keys, tray, awake, quick])
}
