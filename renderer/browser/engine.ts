import { useSyncExternalStore } from 'react'
import { engines, type Engine } from '../../core/browser/address'
import { preferencesStore as storage } from '../shell/preferences'

export const engineNames: Record<Engine, string> = {
  google: 'Google',
  duckduckgo: 'DuckDuckGo',
  bing: 'Bing'
}
const listeners = new Set<() => void>()
const read = () => engines.find((x) => x === storage.getItem('engine')) ?? 'google'
export function chooseEngine(engine: Engine) {
  storage.setItem('engine', engine)
  for (const listener of listeners) listener()
}
export const useEngine = () =>
  useSyncExternalStore((listener) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }, read)
