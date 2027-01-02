import { namesIn } from '../../core/text/attached'
import type { ThreadSummary } from '../../shared/model'
import type { Store } from '../context'
import type { runner } from './runner'

export type Talk = ThreadSummary & { bot: number | null; origin: string | null }
/** Every conversation in one line each, the newest first. */
export const talks = (s: Store, r: Pick<ReturnType<typeof runner>, 'started' | 'busy' | 'active'>): Talk[] =>
  s
    .all<Talk>(
      `select t.id, t.project, t.title, t.pinned, t.archived, t.unread, t.provider, t.model, t.bot, t.origin,
              t.updated, t.created,
              (select role from messages m where m.sid=t.id order by id desc limit 1) last,
              (select substr(trim(iif(role='handoff',coalesce(json_extract(body,'$.name')||': '||nullif(json_extract(body,'$.answer'),''),json_extract(body,'$.body')),body)),1,160) from messages m where m.sid=t.id
                 and role in ('user','added','assistant','failed','handoff')
                 and iif(role='handoff',json_extract(body,'$.room') is null or coalesce(json_extract(body,'$.answer'),'')<>'',1) order by id desc limit 1) line
         from threads t order by t.updated desc, t.id desc`
    )
    .map((x) => ({
      ...x,
      line: x.line && said(x.line),
      since: r.started.get(x.id),
      beside: r.busy(x.id) && !r.active.has(x.id)
    }))
/** The words alone, or what was sent without any. */
function said(line: string) {
  const { body, files, skills } = namesIn(line)
  return body.trim() || [...skills, ...files].join(' · ')
}
