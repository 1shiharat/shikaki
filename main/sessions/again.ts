import { z } from 'zod'
import { release } from '../../shared/identity'
import { inputs, type Payload } from '../../shared/ipc'
import type { Store } from '../context'

const key = 'parked'
const parked = z
  .object({ version: z.string(), at: z.number(), sids: z.array(z.number()), body: z.string() })
  .nullable()
  .default(null)
const hour = 3600000

/** Keeps in mind which conversations an update of Shikaki is about to stop. */
export const parkActions = (s: Store) => ({
  park: [
    inputs.park,
    ({ body }: Payload<'park'>) => {
      const sids = s
        .all<{ sid: number }>(
          // What a bot asked for may do no more than that bot, and nobody could tell that from a new request.
          `select distinct sid from tasks k where state='running' and job is null and body<>''
            and not exists(select 1 from handoffs h where h.asker is not null and k.id in (h.task,h.back))`
        )
        .map((x) => x.sid)
        .filter((sid) => !s.get('select 1 from rooms where sid=?', sid))
      s.set(key, { version: release, at: Date.now(), sids, body })
      return sids.length
    }
  ] as const
})
/**
 * Lets them go on in the new version. When the update did not happen, or somebody spoke in the conversation
 * since then, nothing is said.
 */
export function goOn(
  s: Store,
  enqueue: (sid: number, body: string, files: [], job: null, slot: null, first: boolean) => unknown,
  version = release
) {
  const found = s.load(key, parked)
  s.set(key, null)
  if (!found || found.version === version || Date.now() - found.at > hour) return []
  const sids = found.sids.filter(
    (sid) =>
      s.get<{ role: string }>('select role from messages where sid=? order by id desc limit 1', sid)?.role ===
      'interrupted'
  )
  for (const sid of sids) enqueue(sid, found.body, [], null, null, true)
  return sids
}
