import type { CommandKind } from '../../core/work/commands'
import { inputs, type Payload } from '../../shared/ipc'
import type { Store } from '../context'

const day = 86400000
/** How long and how much is kept: a week, and the last ten of each conversation. */
const kept = { days: 7, each: 10 }
type Screen = { id: string; sid: number; pane: number; agent?: string; task?: CommandKind; at: number }

/** Keeps what terminals showed for after a restart, when the person asks for it. It lies there encrypted. */
export function screens(
  s: Store,
  { seal, unseal }: { seal: (value: string) => string; unseal: (value: string) => string },
  alive: () => ReadonlySet<string>
) {
  const isOn = () => s.read('keepScreens', false)
  const tidy = () => s.run('delete from screens where at<?', Date.now() - kept.days * day)
  function save(x: Screen, text: string) {
    // A conversation may be deleted while its terminal still ends.
    if (!isOn() || !text || !s.thread(x.sid)) return
    s.run(
      'insert or replace into screens(id,sid,pane,agent,task,at,body) values(?,?,?,?,?,?,?)',
      x.id,
      x.sid,
      x.pane,
      x.agent ?? null,
      x.task ?? null,
      x.at,
      seal(text)
    )
    s.run(
      'delete from screens where sid=? and id not in (select id from screens where sid=? order by at desc limit ?)',
      x.sid,
      x.sid,
      kept.each
    )
  }
  const view = (sid = 0) => {
    tidy()
    const running = alive()
    return {
      on: isOn(),
      list: s
        .all<
          Omit<Screen, 'agent' | 'task'> & { agent: string | null; task: CommandKind | null; body: string }
        >('select * from screens where sid=? order by at desc', sid)
        .filter((x) => !running.has(x.id))
        .flatMap(({ id, pane, agent, task, at, body }) => {
          try {
            return [{ id, pane, agent: agent ?? undefined, task: task ?? undefined, at, text: unseal(body) }]
          } catch {
            // Sealed on another computer, or by a key that is gone.
            return []
          }
        })
    }
  }
  return {
    isOn,
    save,
    actions: {
      screens: [inputs.screens, (p: Payload<'screens'>) => view(p.sid)] as const,
      /** Turning it off also takes away what was kept. */
      keepScreens: [
        inputs.keepScreens,
        ({ on }: Payload<'keepScreens'>) => {
          if (on) {
            let sealed = ''
            try {
              sealed = seal('x')
            } catch {
              sealed = ''
            }
            if (!sealed) throw Error('Key storage')
          } else s.run('delete from screens')
          s.set('keepScreens', on)
          return on
        }
      ] as const,
      dropScreens: [
        inputs.dropScreens,
        (p: Payload<'dropScreens'>) => {
          s.run('delete from screens where sid=?', p.sid)
          return view(p.sid)
        }
      ] as const
    }
  }
}
