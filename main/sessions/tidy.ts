import { dropSessionTurns } from '../git/turns'
import type { Workspace } from '../context'
import { inputs, type Payload } from '../../shared/ipc'

/** Everything in the settings that belongs to one conversation. Some of it has the agent behind the number. */
const kept = [
  'approved',
  'artifacts',
  'began',
  'chosen',
  'draft',
  'edits',
  'fork',
  'goal',
  'hub',
  'noticed',
  'own',
  'pages',
  'past',
  'preparing',
  'room',
  'spent',
  'timers',
  'told',
  'tools',
  'tutorial',
  'work'
]
/** What is done with several conversations at once. */
export function tidy({
  s,
  r,
  terminals
}: Pick<Workspace, 's' | 'r'> & { terminals: { close: (sessions: number[]) => void } }) {
  const idle = (sid: number) =>
    !r.busy(sid) &&
    !s.get("select 1 from tasks where sid=? and state in ('queued','running')", sid) &&
    !s.get("select 1 from beside where sid=? and state='running'", sid)
  /** The main conversation with a bot, its routines and a room go with the bot or the room. */
  const alone = (sid: number) =>
    !s.get("select 1 from threads where id=? and bot is not null and origin is not 'side'", sid) &&
    !s.get('select 1 from rooms where sid=?', sid) &&
    !s.get("select 1 from handoffs where (work=? or sid=?) and state=''", sid, sid)
  async function remove(sid: number) {
    r.stop(sid)
    await r.leave(sid)
    terminals.close([sid])
    await dropSessionTurns(s, [sid])
    s.transaction(() => {
      for (const table of ['inner_steps', 'beside', 'handoffs', 'tasks', 'jobs', 'screens', 'messages'])
        s.run(`delete from ${table} where sid=?`, sid)
      for (const name of kept)
        s.run("delete from settings where k=? or k glob ?||':*'", name + ':' + sid, name + ':' + sid)
      s.run('update memories set sid=null where sid=?', sid)
      s.run('update bot_items set sid=null where sid=?', sid)
      s.set('lastThread', Math.max(s.read('lastThread', 0), sid))
      s.run('delete from threads where id=?', sid)
    })
  }
  return {
    tidy: [
      inputs.tidy,
      async ({ sids, act }: Payload<'tidy'>) => {
        const found = [...new Set(sids)].filter((sid) => s.thread(sid))
        // A conversation that still works, or waits to, is not taken away under it.
        const free = act === 'remove' ? found.filter((sid) => idle(sid) && alone(sid)) : found
        for (const sid of free) {
          if (act === 'remove') await remove(sid)
          else if (act === 'unread') s.run('update threads set unread=1 where id=?', sid)
          else s.run('update threads set archived=? where id=?', +(act === 'archive'), sid)
        }
        const active = s.read('active', 0)
        const thread = active ? s.thread(active) : undefined
        if (active && (!thread || (thread.archived && free.includes(active))))
          s.set(
            'active',
            s.get<{ id: number } | undefined>(
              'select id from threads where archived=0 and bot is null and origin is null order by updated desc limit 1'
            )?.id ?? null
          )
        return { done: free, left: found.length - free.length }
      }
    ] as const
  }
}
