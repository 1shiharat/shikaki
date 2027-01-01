import { inside, local } from '../../core/browser/address'
import type { Power } from '../../shared/browser'

/** Where a page keeps its sign-ins. Pages of this computer have a place per conversation, because browsers do
 * not tell ports apart and two copies of one app would sign each other out. */
export const profileFor = (url: string, sid: number, agent: boolean) =>
  local(url) ? 'persist:local-' + sid : agent ? 'persist:agent' : 'persist:web'

/** Parts of the browser itself, such as its reader for PDF. */
const own = /^(?:chrome|chrome-extension|devtools|chrome-untrusted):/
const carried = /^(?:data|blob|about|filesystem):/
/** What a page may load. Files of this computer are never among it. */
export const mayLoad = (url: string) => /^(?:https?|wss?):/i.test(url) || carried.test(url) || own.test(url)

const host = (url: string | undefined | null) => {
  try {
    return new URL((url || '').replace(/^blob:/, '')).hostname
  } catch {
    return ''
  }
}
/**
 * A site must not reach what only this computer can: development servers, the router, other devices.
 * Going there as a whole page stays possible, or signing in to an app under development would end nowhere.
 */
export function crosses(url: string, kind: string, from: (string | undefined | null)[]) {
  if (kind === 'mainFrame' || carried.test(url) || own.test(url) || !inside(host(url))) return false
  const asking = from.map(host).filter(Boolean)
  return !asking.length || asking.some((x) => !inside(x))
}

/** The request of a page in the words people know. Anything unknown is not even asked. */
export function powersOf(permission: string, media: readonly string[] = []): Power[] | undefined {
  if (permission === 'media')
    return media.length
      ? [
          ...(media.includes('video') ? (['camera'] as const) : []),
          ...(media.includes('audio') ? (['microphone'] as const) : [])
        ]
      : ['screen']
  const known: Record<string, Power> = {
    geolocation: 'location',
    notifications: 'notifications',
    'clipboard-read': 'clipboard',
    'display-capture': 'screen'
  }
  return Object.hasOwn(known, permission) ? [known[permission]] : undefined
}
/** What every browser grants without a word, because it needs a click or does no harm. */
export const harmless = new Set(['clipboard-sanitized-write', 'fullscreen', 'pointerLock', 'keyboardLock'])

/** Sites that look at the name of the browser should see the one that draws them. */
export const plainAgent = (agent: string) =>
  agent.replace(/ (?!Mozilla|AppleWebKit|Chrome|Safari|Version|Mobile)[\w.-]+\/\S+(?= )/g, '')
