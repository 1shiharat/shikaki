import { useEffect, useLayoutEffect, useState } from 'react'
import { density } from '../../shared/theme'
import { language } from '../i18n'
import { preferencesStore as storage } from '../shell/preferences'
import { init, useTheme } from './preferences'

/**
 * The colors and the language of the app, for every other page of it, also when they change while it is open.
 * `sized` takes its size and its density as well.
 */
export function useLook(sized = false) {
  const [preferences, setPreferences] = useState(init)
  useEffect(() => {
    const sync = (e: StorageEvent) => {
      if (e.key === 'lang') language(storage.getItem('lang') || 'ja')
      if (e.key === 'lang' || e.key === 'options') setPreferences(init())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])
  const theme = useTheme(preferences)
  const reduce = !!preferences.reduce
  useLayoutEffect(() => {
    dress(document, theme, reduce)
    if (!sized) return
    const { style } = document.documentElement
    style.fontSize = (theme.size || 14) + 'px'
    style.setProperty('--dense', String(density(theme.space)))
    style.setProperty('--space', theme.space + 'px')
  }, [theme, reduce, sized])
  return { theme, reduce }
}
/** Gives a window the colors of the theme. */
export function dress(to: Document, theme: ReturnType<typeof useTheme>, reduce: boolean) {
  const root = to.documentElement
  for (const key of ['bg', 'panel', 'fg', 'sub', 'rule', 'accent', 'soft', 'font'] as const)
    root.style.setProperty('--' + key, theme[key])
  root.dataset.scheme = parseInt(theme.bg.slice(1, 3), 16) < 128 ? 'dark' : 'light'
  to.body.classList.toggle('reduce', reduce)
}
