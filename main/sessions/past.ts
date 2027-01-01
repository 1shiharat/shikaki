import fs from 'node:fs'
import { inputs, type Payload } from '../../shared/ipc'
import type { PastSession } from '../../shared/model'
import type { Store } from '../context'
import { pastSessions, pastTalk } from '../agents/records'

const keyOf = (sid: number) => 'past:' + sid
/** Names the conversation of another program that this one began with. It is never written to. */
export const forkKey = (sid: number) => 'fork:' + sid

/** Brings conversations of Claude Code and Codex here, so that they can go on in Shikaki. */
export function past(s: Store) {
  /** Conversations here by the one they continue, or by the one they are to the program itself. */
  function known() {
    const found = new Map<string, number>()
    for (const x of s.all<{ id: number; provider: string; remote: string }>(
      'select id,provider,remote from threads where remote is not null'
    ))
      found.set(x.provider + ':' + x.remote, x.id)
    for (const { k, v } of s.all<{ k: string; v: string }>(
      "select k,v from settings where k like 'past:%' and exists(select 1 from threads where id=cast(substr(k,6) as integer))"
    ))
      found.set(String(JSON.parse(v)), Number(k.slice(5)))
    return found
  }
  /** Whether Shikaki itself began the conversation, so that there is nothing to bring. */
  const own = (here: Map<string, number>) => (key: string) => {
    const sid = here.get(key)
    return sid !== undefined && s.read(keyOf(sid), '') !== key
  }
  let latest: PastSession[] = []
  async function list(automated: boolean) {
    const here = known()
    const { sessions, more } = await pastSessions(automated, own(here))
    const places = new Map<string, boolean>()
    for (const { folder } of sessions)
      if (!places.has(folder))
        places.set(folder, !(await fs.promises.stat(folder).catch(() => undefined))?.isDirectory())
    latest = sessions.map((x) => ({ ...x, known: here.get(x.key), missing: places.get(x.folder)! }))
    return { sessions: latest, more }
  }
  async function take(x: PastSession, place?: number) {
    const here = known().get(x.key)
    if (here) return { sid: here, shortened: false }
    const { messages, shortened } = await pastTalk(x.key)
    if (!messages.length) throw Error('Empty')
    const folder = x.missing ? undefined : fs.realpathSync(x.folder)
    let sid = 0
    s.transaction(() => {
      if (folder) s.run('insert or ignore into projects(root) values(?)', folder)
      const project = folder
        ? s.get<{ id: number }>('select id from projects where root=?', folder)
        : s.get<{ id: number } | undefined>('select id from projects where id=?', place ?? 0)
      if (!project) throw Error('Folder')
      // Bringing in does not lead away from what is open, unless nothing is.
      const active = s.read('active')
      sid = Number(s.create(project.id, x.provider, x.title))
      if (active !== undefined) s.set('active', active)
      for (const m of messages)
        s.run(
          'insert into messages(sid,role,body,created,provider) values(?,?,?,?,?)',
          sid,
          m.role,
          m.body,
          m.created || x.updated,
          m.role === 'assistant' ? x.provider : null
        )
      // Elsewhere the program would not find it, and begins again with what was said.
      const remote = folder ? x.key.slice(x.key.indexOf(':') + 1) : null
      s.run(
        'update threads set remote=?,updated=?,created=? where id=?',
        remote,
        x.updated,
        messages[0].created || x.updated,
        sid
      )
      if (remote) s.set(forkKey(sid), remote)
      s.set(keyOf(sid), x.key)
    })
    return { sid, shortened }
  }
  return {
    pastSessions: [inputs.pastSessions, ({ automated }: Payload<'pastSessions'>) => list(automated)] as const,
    pastTalk: [inputs.pastTalk, ({ key }: Payload<'pastTalk'>) => pastTalk(key)] as const,
    takeOver: [
      inputs.takeOver,
      async ({ keys, place }: Payload<'takeOver'>) => {
        const taken: number[] = []
        let shortened = 0
        let failed = 0
        for (const key of new Set(keys)) {
          const found = latest.find((x) => x.key === key)
          try {
            if (!found) throw Error('Not found')
            const result = await take(found, place)
            taken.push(result.sid)
            if (result.shortened) shortened++
          } catch {
            failed++
          }
        }
        return { taken, shortened, failed }
      }
    ] as const
  }
}
