import { z } from 'zod'
import { siteLevels, type SiteLevel } from '../../core/browser/consent'
import { inputs, type Payload } from '../../shared/ipc'
import type { Layer } from '../../core/policy/rules'
import type { Store } from '../context'
import type { RunPolicy } from '../sessions/runner'

const kept = z.record(z.string(), z.enum(siteLevels)).catch({}).default({})
const everywhere = 'pages:sites'
const here = (sid: number) => 'pages:' + sid
const MOST = 500

/**
 * Whether an answer gets a browser at all. What came from outside could tell an agent where to go, and a
 * reviewer or a schedule has nobody who watches.
 */
export function lends(
  provider: string,
  task: Pick<RunPolicy, 'sealed' | 'isolated' | 'review' | 'job' | 'rules'>,
  errand?: { event?: string }
) {
  if (provider !== 'claude' && provider !== 'codex') return false
  if (errand?.event || task.sealed || task.isolated || task.review || (task.job && !errand)) return false
  return !(task.rules as Layer[] | undefined)?.some((x) => x.rules.browser === false)
}
/** The sites a person let the agents use, for one conversation or for all of them. */
export function allowed(s: Store) {
  const higher = (a?: SiteLevel, b?: SiteLevel) => (a === 'act' || b === 'act' ? 'act' : (a ?? b))
  function add(key: string, origin: string, level: SiteLevel) {
    const { [origin]: old, ...rest } = s.load(key, kept)
    const entries = [...Object.entries(rest), [origin, higher(old, level)!] as const]
    s.set(key, Object.fromEntries(entries.slice(-MOST)))
  }
  const on = () => !s.read('pagesOff', false)
  return {
    on,
    of: (sid: number, origin: string) =>
      higher(s.load(here(sid), kept)[origin], s.load(everywhere, kept)[origin]),
    add: (sid: number | undefined, origin: string, level: SiteLevel) =>
      add(sid === undefined ? everywhere : here(sid), origin, level),
    actions: {
      agentSites: [
        inputs.agentSites,
        (p: Payload<'agentSites'>) => {
          if (p.action === 'use') s.set('pagesOff', !p.on)
          if (p.action === 'remove') {
            const { [p.origin]: _, ...rest } = s.load(everywhere, kept)
            s.set(everywhere, rest)
          }
          const sites = Object.entries(s.load(everywhere, kept))
          return {
            on: on(),
            sites: sites
              .map(([origin, level]) => ({ origin, level }))
              .sort((a, b) => a.origin.localeCompare(b.origin))
          }
        }
      ] as const
    }
  }
}
export type Allowed = ReturnType<typeof allowed>
