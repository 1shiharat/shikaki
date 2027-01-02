import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { claudeServers, hasScreen, keyless, lastNamed, screenArgs } from '../../core/agents/ownScreen'
import { inputs, type NoScreen, type Payload } from '../../shared/ipc'
import type { Events, Thread } from '../../shared/model'
import type { GivenServers } from '../../shared/servers'
import type { accounts } from '../agents/accounts'
import { find } from '../agents/agents.js'
import {
  clearedInto,
  codexSince,
  lastMoment,
  laterTalk,
  recordOf,
  type PastMessage,
  type Record
} from '../agents/records'
import type { Dialogues } from '../agents/residents'
import type { Store } from '../context'
import type { OwnProgram } from '../files/terminals'
import type { tell } from '../knowledge/tell'
import { accessOf } from '../policy/access'
import { trustedRoot } from '../storage/trust'
import { commandLine } from '../system/launch'
import { approvedRules, beganAs, beganKey, chosenKey, chosenTraits, ruleKey } from './approved'
import type { duty } from './duty'
import { forkKey } from './past'
import type { RunPolicy, runner } from './runner'

const key = (sid: number) => 'own:' + sid
/** What has to be known to bring back what was said, even after the app ended in between. */
const saved = z
  .object({
    provider: z.enum(['claude', 'codex']),
    /** Empty while Codex has not named its new conversation. */
    id: z.string(),
    account: z.string(),
    home: z.string().optional(),
    agent: z.string().optional(),
    /** The latest line of the record that is already here. */
    since: z.number(),
    at: z.number(),
    without: z.array(z.string())
  })
  .nullish()
type Saved = NonNullable<z.output<typeof saved>>
type Terminals = {
  own: (sid: number, agent: string, program: OwnProgram) => void
  finish: (sid: number) => boolean
  working: (sid: number) => boolean
}
type Parts = {
  s: Store
  events: Events
  /** The app data, for files only the person can read. */
  place: string
  live: Pick<Dialogues, 'rest' | 'busyBeside' | 'awake'>
  duties: Pick<ReturnType<typeof duty>, 'view'>
  /** Conversations of a bot or a room depend on what only Shikaki can do. */
  tied: (sid: number) => boolean
  identities: Pick<ReturnType<typeof accounts>, 'terminal'>
  guard: (t: Thread, task: RunPolicy) => void
  premise: ReturnType<typeof tell>
  servers: () => GivenServers | undefined
  /** Whether the rules allow tools from outside. */
  plugins: () => boolean
  runner: () => Pick<ReturnType<typeof runner>, 'active' | 'questions' | 'wake'>
  /** What had to wait until the conversation is back. */
  back: (sid: number) => void
}

class Refused extends Error {
  constructor(readonly code: NoScreen) {
    super(code)
  }
}

/** A command line of Windows holds 32767 characters, and only one line when cmd.exe or PowerShell reads it. */
function holds(program: string, words = '') {
  if (process.platform !== 'win32') return true
  const { file, verbatim } = commandLine(program, [])
  const weight = JSON.stringify(words).replace(/["\\]/g, '$&$&').length
  return !verbatim && !/powershell\.exe$/i.test(file) && weight < 30000
}
/**
 * Lets a conversation go on in the screen of its own agent, and brings back what was said there. Until then
 * nothing else goes on with it: two programs that write to one record would lose what the other one knows.
 */
export function ownScreen(parts: Parts) {
  const { s, events, live } = parts
  const away = new Map<number, Saved>()
  /** Away already, but their screen is not there yet to be looked at. */
  const opening = new Set<number>()
  /** What the program was told at its start, to be remembered once its conversation is known. */
  const told = new Map<number, ReturnType<ReturnType<typeof tell>>>()
  const waiting = new Map<number, (() => void)[]>()
  const folder = path.join(parts.place, 'own')
  let terminals: Terminals | undefined
  let leaving = false
  for (const { k } of s.all<{ k: string }>("select k from settings where k like 'own:%'")) {
    const sid = Number(k.slice(4))
    const known = s.load(k, saved.catch(null))
    if (known && s.thread(sid)) away.set(sid, known)
  }
  // Whatever a crash left there belongs to a program that is over.
  fs.rmSync(folder, { recursive: true, force: true })

  function keep(name: string, text: string) {
    fs.mkdirSync(folder, { recursive: true, mode: 0o700 })
    const file = path.join(folder, name)
    fs.writeFileSync(file, text, { mode: 0o600 })
    return file
  }

  async function enter({ sid, accepted }: Payload<'ownScreen'>) {
    if (away.has(sid)) return { without: away.get(sid)!.without }
    const t = s.thread(sid)
    const r = parts.runner()
    const { provider } = t
    if (!hasScreen(provider) || parts.tied(sid)) throw new Refused('kind')
    if (r.questions.has(sid)) throw new Refused('question')
    if (r.active.has(sid)) throw new Refused('busy')
    const { goal, timers } = parts.duties.view(sid)
    if (live.busyBeside(sid) || live.awake(sid) || timers.length || goal?.state === 'active')
      throw new Refused('beside')
    try {
      trustedRoot(s, t.root)
    } catch {
      throw new Refused('folder')
    }
    const plugins = parts.plugins()
    const task: RunPolicy = { terminal: true }
    try {
      parts.guard(t, task)
    } catch {
      throw new Refused('rules')
    }
    // Codex has no way to leave the servers of the person's own settings away.
    if (task.review || (!plugins && provider === 'codex')) throw new Refused('rules')
    const access = accessOf(s, t)
    if (access === 'read' && !accepted) throw new Refused('read')
    const program = find(provider)
    if (!program) throw new Refused('missing')
    const lease = parts.identities.terminal(t)
    let state: Saved
    let files: { premise?: string; servers?: string } = {}
    const drop = () => Object.values(files).forEach((file) => file && fs.rmSync(file, { force: true }))
    try {
      // Another account knows nothing of the conversation.
      const same = s.read('ai.last:' + sid, 'default') === lease.id
      const remote = same ? t.remote : null
      if (remote && s.read(forkKey(sid), '') === remote) throw new Refused('copy')
      // It would not know what was said before. A request in the chat tells it.
      if (!remote && s.get("select 1 from messages where sid=? and role='assistant' limit 1", sid))
        throw new Refused('unsent')
      const home = provider === 'claude' ? lease.env.CLAUDE_CONFIG_DIR : lease.env.CODEX_HOME
      const began = s.load(beganKey(sid), beganAs)
      const agent =
        provider !== 'claude' || access === 'read'
          ? undefined
          : remote
            ? began?.remote === remote
              ? began.agent
              : undefined
            : s.load(chosenKey(sid, provider), chosenTraits).agent
      const given = plugins && access !== 'read' ? (parts.servers()?.list ?? []) : []
      const words = remote ? undefined : parts.premise(t, '')
      const premise = words && provider === 'codex' && !holds(program, words.whole) ? undefined : words
      const fresh = randomUUID()
      state = {
        provider,
        id: remote ?? (provider === 'claude' ? fresh : ''),
        account: lease.id,
        home,
        agent: agent || undefined,
        since: 0,
        at: Date.now(),
        without: provider === 'codex' ? given.filter((x) => !keyless(x)).map((x) => x.name) : []
      }
      // From here on nothing else begins in the conversation, also while its process ends.
      away.set(sid, state)
      opening.add(sid)
      if (!(await live.rest([sid]))) throw new Refused('beside')
      const record = remote ? await recordOf(provider, remote, home) : undefined
      if (record) state.since = await lastMoment(record)
      if (provider === 'claude')
        files = {
          ...(premise?.whole && { premise: keep(fresh + '.md', premise.whole) }),
          ...(given.length && { servers: keep(fresh + '.json', claudeServers(given)) })
        }
      const line = commandLine(
        program,
        screenArgs({
          provider,
          remote,
          fresh,
          access,
          model: t.model,
          effort: t.effort,
          agent,
          rules: s.load(ruleKey(sid), approvedRules),
          files,
          premise: premise?.whole,
          servers: given,
          strict: !plugins
        })
      )
      s.set(key(sid), state)
      if (premise) told.set(sid, premise)
      terminals!.own(sid, provider, {
        launch: [line.file, ...line.args],
        env: lease.env,
        over: ({ tail, code, stopped }) => {
          lease.release()
          drop()
          // The records are read when the app is there again.
          if (!leaving) void over(sid, tail, code && !stopped ? tail.slice(-400) : undefined)
        }
      })
    } catch (e) {
      lease.release()
      drop()
      away.delete(sid)
      told.delete(sid)
      s.set(key(sid), null)
      events('refresh', sid)
      throw e
    } finally {
      opening.delete(sid)
    }
    events('refresh', sid)
    return { without: state.without }
  }

  /** The records the program wrote to, the oldest first. */
  async function written(x: Saved, root: string, tail: string) {
    const own = x.id ? await recordOf(x.provider, x.id, x.home) : undefined
    const list: { record: Record; since: number }[] = own ? [{ record: own, since: x.since }] : []
    if (own && x.provider === 'claude')
      for (const record of await clearedInto(own, x.at)) list.push({ record, since: 0 })
    if (x.provider === 'claude') return { list, unsure: false }
    const named = lastNamed(tail)
    const began = await codexSince(root, x.at, x.home)
    const found = named ? began.filter((y) => y.id === named) : x.id ? [] : began
    // Two that began in the same folder cannot be told apart.
    if (found.length > 1) return { list, unsure: true }
    for (const record of found) if (record.id !== x.id) list.push({ record, since: 0 })
    return { list, unsure: false }
  }

  async function over(sid: number, tail = '', trouble?: string) {
    const x = away.get(sid)
    if (!x) return
    const talk: PastMessage[] = []
    let last: { id: string; cost?: number } | undefined
    let unsure = false
    try {
      const t = s.thread(sid)
      if (!t) return
      const found = await written(x, t.root, tail)
      unsure = found.unsure
      for (const { record, since } of found.list) {
        const { messages, cost } = await laterTalk(x.provider, record, since)
        if (!messages.length) continue
        talk.push(...messages)
        last = { id: record.id, cost }
      }
      if (last) take(sid, x, talk, last)
    } catch {
      unsure = true
    } finally {
      away.delete(sid)
      if (s.thread(sid)) s.set(key(sid), null)
      const said = talk.filter((m) => m.role === 'user' || m.role === 'assistant').length
      told.delete(sid)
      waiting.get(sid)?.forEach((go) => go())
      waiting.delete(sid)
      events('refresh', sid)
      events('cameBack', { sid, said, cleared: !!last && !!x.id && last.id !== x.id, unsure, trouble })
      parts.back(sid)
      parts.runner().wake(sid)
    }
  }

  function take(sid: number, x: Saved, talk: PastMessage[], { id, cost }: { id: string; cost?: number }) {
    const t = s.thread(sid)
    const add = (role: string, body: string, created: number) =>
      s.run(
        'insert into messages(sid,role,body,created,provider) values(?,?,?,?,?)',
        sid,
        role,
        body,
        created,
        role === 'assistant' ? x.provider : null
      )
    s.transaction(() => {
      add('own', 'in', x.at)
      for (const m of talk) add(m.role, m.body, m.created || x.at)
      add('own', x.id && id !== x.id ? 'cleared' : 'out', Date.now())
      const first = talk.find((m) => m.role === 'user')
      if (!t.title && first)
        s.run(
          'update threads set title=? where id=?',
          first.body.replace(/\s+/g, ' ').trim().slice(0, 64),
          sid
        )
      s.run('update threads set remote=?,updated=? where id=?', id, Date.now(), sid)
      if (s.read('active') !== sid) s.run('update threads set unread=1 where id=?', sid)
      // The next request in the chat has to find the same account, agent and costs, or it would begin anew.
      if (t.remote !== id) {
        s.set('ai.last:' + sid, x.account)
        s.set(beganKey(sid), x.agent ? { remote: id, agent: x.agent } : null)
      }
      if (cost !== undefined) s.set('spent:' + sid, { remote: id, total: cost })
      if (talk.some((m) => m.role === 'compacted')) s.set('told:' + sid, null)
      else if (id === x.id || !x.id) told.get(sid)?.settle(id, false)
    })
  }

  return {
    connect: (found: Terminals) => (terminals = found),
    is: (sid: number) => away.has(sid),
    any: (sids: number[]) => sids.some((sid) => away.has(sid)),
    /** How a conversation stands in a list. */
    mark: <T extends { id: number; beside?: boolean }>(t: T): T & { away: boolean } => ({
      ...t,
      away: away.has(t.id),
      beside: t.beside || !!terminals?.working(t.id)
    }),
    view(sid: number) {
      const x = opening.has(sid) ? undefined : away.get(sid)
      return x && { since: x.at, working: !!terminals?.working(sid), without: x.without }
    },
    /** Brings back what was said in programs that ended together with the app. */
    async recover() {
      for (const sid of [...away.keys()]) await over(sid)
    },
    /** From now on the app closes, and with it the place everything is kept in. */
    close: () => (leaving = true),
    actions: {
      ownScreen: [
        inputs.ownScreen,
        async (p: Payload<'ownScreen'>): Promise<{ refused?: NoScreen; without?: string[] }> => {
          if (!p.on) {
            if (!away.has(p.sid)) return {}
            const back = new Promise<void>((go) => waiting.set(p.sid, [...(waiting.get(p.sid) ?? []), go]))
            if (terminals?.finish(p.sid)) await back
            else await over(p.sid)
            return {}
          }
          try {
            return await enter(p)
          } catch (e) {
            if (e instanceof Refused) return { refused: e.code }
            throw e
          }
        }
      ] as const
    }
  }
}
