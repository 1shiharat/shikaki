import { useSyncExternalStore } from 'react'
import { dark, light, renewed, settings, type Preferences } from '../../shared/theme'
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
