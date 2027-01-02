import { createContext, useCallback, useContext, useSyncExternalStore } from 'react'
import { dark, density, light, renewed, settings, type Preferences } from '../../shared/theme'
import { preferencesStore as storage } from '../shell/preferences'

export const shortcuts = {
  sidebar: 'b',
  palette: 'k',
  new: 'n',
  search: 'f',
  terminal: 'j',
  ownScreen: '',
  files: 'e',
  git: 'g',
  schedule: 'u',
  settings: ',',
  tree: '',
  back: '',
  forward: '',
  tabLast: '',
  tabBack: '',
  tabForward: '',
  tabNextSame: '',
  tabPreviousSame: '',
  tabNextTerminal: '',
  tabPreviousTerminal: '',
  list: '',
  previousTree: '',
  nextTree: '',
  zoomIn: '',
  zoomOut: '',
  preview: '',
  providers: '',
  resize: ''
}
export function init(): Preferences {
  let value: unknown
  try {
    value = JSON.parse(storage.getItem('options') || '{}')
  } catch {
    value = {}
  }
  const checked = settings.safeParse(value)
  const options = checked.success ? checked.data : {}
  return {
    ...options,
    theme: options.theme ? renewed(options.theme) : light,
    keys: { ...shortcuts, ...options.keys }
  }
}
const night = matchMedia('(prefers-color-scheme: dark)')
const watch = (change: () => void) => {
  night.addEventListener('change', change)
  return () => night.removeEventListener('change', change)
}
/** Colors follow the computer when asked to. Type and spacing always stay as chosen. */
export function useTheme(preferences: Preferences) {
  const isNight = useSyncExternalStore(watch, () => night.matches)
  if (!preferences.system) return preferences.theme
  const { size, space, font } = preferences.theme
  return { ...(isNight ? dark : light), size, space, font }
}
/** The spacing and the text size that are on screen, for lists that place their rows themselves. */
export const Spacing = createContext({ dense: density(), size: light.size })
/**
 * How tall a row of such a list is now. Only the room around its text follows the spacing,
 * and even the smallest row is easy to hit. Large text can fill a whole row, so more spacing
 * adds what it adds to text of the usual size.
 */
export function useRowHeight() {
  const { dense, size } = useContext(Spacing)
  return useCallback(
    (usual: number, lines = 1) => {
      const text = Math.min(usual, lines * (dense > 1 ? Math.min(size, light.size) : size) * 1.2)
      return Math.max(25, Math.round(text + (usual - text) * dense))
    },
    [dense, size]
  )
}
