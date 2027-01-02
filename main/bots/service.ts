import { hues, notices, placeOfBot, type Hue, type Origin } from '../../core/bots/bot'
import type { Bot, BotCommand, BotReply } from '../../shared/bots'
import { ability, serves } from '../../shared/abilities'
import { fileMost, readBot, writeBot } from '../../shared/botFile'
import { accesses, editKey, least, type Access } from '../../shared/catalog'
import { bridged } from '../agents/bridge'
import { accessOf, wordsOnly } from '../policy/access'
import { inputs, type Payload } from '../../shared/ipc'
import type { AgentTools, Attachment, Thread, ThreadSummary } from '../../shared/model'
import type { Store } from '../context'
import type { Knowledge } from '../knowledge/store'
import { unsent } from '../sessions/approved'
import type { Bounds } from '../sessions/runner'
import { items } from './items'
import { lately } from './rounds'
import { rounds } from '../../core/bots/item'
import { handoffs, type Handoffs } from './handoffs'
import { rooms } from './rooms'
import { routines } from './routines'
import { skills } from './skills'
import { botTools, tidyTools, type Call } from './tools'

export type BotRow = {
  id: number
  name: string
  hue: Hue
  seed: number
  picture: string
  /** When the picture changed. */
  changed: number
  provider: string
  model: string
  effort: string
  access: Access
  project: number
  paused: number
  notify: string
  /** The names of its skills, as a list in JSON. */
  skills: string
  home: number
  place: number
  created: number
}
type Work = {
  /** Looks at once for what can begin. */
  resume: () => void
  enqueue: (sid: number, body: string) => void
  /** Lets a conversation go on with what waits in it. */
  wake: (sid: number) => void
  insert: (sid: number, add: () => void) => void
  /** Ends the answer at work and keeps back what waits. */
  stop: (sid: number) => void
  leave: (sid: number) => Promise<unknown>
  /** Chooses the AI of a conversation, now or once it rests. */
  choose: (p: Payload<'provider'>) => void
  available: () => string[]
  /** Asks for a file and writes into it. Nothing happens when the person changes their mind. */
  save: (name: string, text: string) => Promise<boolean>
  /** Asks for a file and reads it. */
  open: (most: number) => Promise<string | undefined>
}
const everything = Object.fromEntries(notices.map((x) => [x, true])) as Bot['notify']

/** Bots: agents with a name, a role and a memory of their own, whose conversations stand beside the others. */
export function bots(s: Store, base: Knowledge, allowed = () => true) {
  const row = (id: number) => {
    const found = s.get<BotRow | undefined>('select * from bots where id=?', id)
    if (!found) throw Error('Not found')
    return found
  }
  const of = (sid: number) =>
    s.get<BotRow | undefined>('select b.* from bots b join threads t on t.bot=b.id where t.id=?', sid)
  /**
   * What the person allowed a bot or one of its conversations, also while an AI works there that only reads
   * because it can do nothing else. It counts again with the next one.
   */
  const wishKey = (x: number | { bot: number }) => 'wish:' + (typeof x === 'number' ? x : 'bot:' + x.bot)
  const kept = (x: Parameters<typeof wishKey>[0]) => accesses.find((y) => y === s.read(wishKey(x)))
  const wish = (bot: Pick<BotRow, 'id' | 'provider' | 'access'>) =>
    (wordsOnly(bot.provider) && kept({ bot: bot.id })) || bot.access
  const wishIn = (sid: number) => {
    const t = s.thread(sid)
    return (wordsOnly(t.provider) && kept(sid)) || accessOf(s, t)
  }
  /** What is written down for it: never more than the AI can use. */
  function within(x: Parameters<typeof wishKey>[0], provider: string, access: Access): Access {
    s.set(wishKey(x), wordsOnly(provider) ? access : null)
    return wordsOnly(provider) ? 'read' : access
  }
  const allow = (sid: number, provider: string, access: Access) =>
    void s.set(editKey(sid, provider), within(sid, provider, access))
  const talks = (id: number) =>
    s.all<Pick<Thread, 'id' | 'provider' | 'model' | 'effort' | 'archived'> & { origin: Origin }>(
      'select id,provider,model,effort,archived,origin from threads where bot=?',
      id
    )
  /** A new conversation of a bot. */
  function begin(bot: BotRow, origin: Origin, title = '', aside = origin === 'routine') {
    const seen: unknown = s.read('active')
    const sid = Number(s.create(bot.project, bot.provider, title))
    // Nobody asked to look at it. The bot may even be the one who suggested it.
    if (aside) s.set('active', seen)
    s.run(
      'update threads set bot=?,origin=?,model=?,effort=? where id=?',
      bot.id,
      origin,
      bot.model,
      bot.effort,
      sid
    )
    allow(sid, bot.provider, wish(bot))
    return sid
  }
  const skill = skills(s)
  const list = items(s, { begin, row })
  const own = routines(s, {
    begin,
    row,
    placeOf: base.placeOf,
    allowed,
    memories: (id) => base.memories(base.folder(placeOfBot(id)).id),
    changed: base.changed,
    rounds: async (bot) => {
      const { root } = s.get<{ root: string }>('select root from projects where id=?', bot.project)
      return rounds(list.open(bot.id), list.refused(bot.id), await lately(s, root, base.placeOf))
    }
  })
  let work: Work
  const line = (id: number) =>
    ((base.find(placeOfBot(id))?.instructions ?? '').split('\n').find((x) => x.trim()) ?? '')
      .replace(/^[#\-*\s]+/, '')
      .slice(0, 160)
  const hand: Handoffs = handoffs(s, {
    begin,
    row,
    wake: (sid) => work.wake(sid),
    insert: (sid, add) => work.insert(sid, add),
    over: (x, answer) => talk.over(x, answer)
  })
  const talk = rooms(s, {
    row,
    line,
    hands: () => hand,
    wake: (sid) => work.wake(sid),
    stop: (sid) => work.stop(sid)
  })
  const tools = botTools(base, own, list, hand, skill)
  const order = tidyTools(base, own)
  function views(threads: ThreadSummary[]): Bot[] {
    const mine = new Map(
      s
        .all<{ id: number; bot: number; origin: Origin }>(
          'select id,bot,origin from threads where bot is not null'
        )
        .map((x) => [x.id, x])
    )
    const asked = new Map(
      s.all<{ work: number; sid: number }>('select work,sid from handoffs').map((x) => [x.work, x.sid])
    )
    // Pictures are large and fetched one by one, once each.
    const all = s.all<Omit<BotRow, 'picture'> & { picture: number }>(
      `select id,name,hue,seed,iif(picture='',0,changed) picture,provider,model,effort,access,project,paused,notify,skills,home,created
         from bots order by place,id`
    )
    return all.map((b) => {
      return {
        ...b,
        hue: hues.includes(b.hue) ? b.hue : hues[0],
        paused: !!b.paused,
        skills: skill.names(b),
        notify: { ...everything, ...JSON.parse(b.notify) },
        line: line(b.id),
        chats: threads.flatMap((t) => {
          const its = mine.get(t.id)
          return its?.bot === b.id ? [{ ...t, origin: its.origin, from: asked.get(t.id) }] : []
        }),
        routines: own.views(b.id),
        tidy: own.tidy(b.id),
        items: list.views(b.id)
      }
    })
  }
  /** A service does not know by itself which of its models is meant. */
  function named({ provider, model }: { provider: string; model: string }) {
    if (wordsOnly(provider) && !model) throw Error('Model ID')
  }
  function check(
    { provider, model, project }: { provider: string; model: string; project: number },
    available: string[]
  ) {
    if (!serves(provider, bridged()) || !available.includes(provider)) throw Error('provider')
    named({ provider, model })
    if (!s.get('select id from projects where id=?', project)) throw Error('Not found')
  }
  const actions = (given: Work) => {
    work = given
    return {
      bots: [
        inputs.bots,
        async ({ command: c }: { command: BotCommand }): Promise<BotReply> => {
          switch (c.do) {
            case 'create': {
              check(c, work.available())
              let made: BotReply = {}
              s.transaction(() => {
                const last = s.get<{ n: number | null }>('select max(place) n from bots').n ?? 0
                const now = Date.now()
                const id = Number(
                  s.run(
                    'insert into bots(name,hue,seed,picture,changed,provider,model,effort,access,project,place,created) values(?,?,?,?,?,?,?,?,?,?,?,?)',
                    c.name,
                    c.hue,
                    c.seed,
                    c.picture,
                    now,
                    c.provider,
                    c.model,
                    c.effort,
                    c.access,
                    c.project,
                    last + 1,
                    now
                  ).lastInsertRowid
                )
                s.run('update bots set access=? where id=?', within({ bot: id }, c.provider, c.access), id)
                if (c.role.trim()) base.instruct(base.folder(placeOfBot(id)), c.role)
                const sid = begin(row(id), 'home', c.name)
                s.run('update bots set home=? where id=?', sid, id)
                if (c.skills?.length)
                  s.run('update bots set skills=? where id=?', JSON.stringify([...new Set(c.skills)]), id)
                made = { id, sid }
              })
              let left = 0
              for (const x of c.routines ?? [])
                try {
                  // Nobody here agreed to it yet, and what it may do was agreed to by somebody else.
                  const when = x.when.kind === 'event' ? x.when : { ...x.when, act: false }
                  own.put(row(made.id!), { ...x, when, off: true })
                } catch {
                  left++
                }
              return { ...made, ...(left && { left }) }
            }
            case 'change': {
              const old = row(c.id)
              const next = {
                ...old,
                ...c,
                skills: c.skills ? JSON.stringify([...new Set(c.skills)]) : old.skills
              }
              check(next, work.available())
              const before = wish(old)
              const wanted = c.access ?? before
              s.transaction(() => {
                s.run(
                  'update bots set name=?,hue=?,seed=?,picture=?,changed=?,provider=?,model=?,effort=?,access=?,project=?,notify=?,skills=? where id=?',
                  next.name,
                  next.hue,
                  next.seed,
                  next.picture,
                  next.picture === old.picture ? old.changed : Date.now(),
                  next.provider,
                  next.model,
                  next.effort,
                  within({ bot: c.id }, next.provider, wanted),
                  next.project,
                  JSON.stringify({ ...JSON.parse(old.notify), ...c.notify }),
                  next.skills,
                  c.id
                )
                s.run('update threads set title=? where id=?', next.name, old.home)
                own.follow(row(c.id))
              })
              for (const t of talks(c.id)) {
                // A conversation for which the person chose something else keeps it.
                const follows =
                  t.provider === old.provider && t.model === old.model && t.effort === old.effort
                const access = wishIn(t.id)
                allow(t.id, follows ? next.provider : t.provider, access === before ? wanted : access)
                if (
                  follows &&
                  (next.provider !== t.provider || next.model !== t.model || next.effort !== t.effort)
                )
                  work.choose({ sid: t.id, provider: next.provider, model: next.model, effort: next.effort })
                if (next.project !== old.project) {
                  // An agent cannot move. It begins anew in the other folder and is told what was said.
                  await work.leave(t.id)
                  s.run('update threads set project=?,remote=null where id=?', next.project, t.id)
                }
              }
              return { id: c.id }
            }
            case 'pause': {
              s.run('update bots set paused=? where id=?', +c.on, row(c.id).id)
              if (c.on)
                for (const t of talks(c.id)) {
                  work.stop(t.id)
                  await work.leave(t.id)
                }
              return { id: c.id }
            }
            case 'remove': {
              const bot = row(c.id)
              for (const t of talks(c.id)) {
                work.stop(t.id)
                await work.leave(t.id)
              }
              s.transaction(() => {
                s.run(
                  `delete from tasks where ${unsent} and sid in (select id from threads where bot=?)`,
                  bot.id
                )
                s.run('delete from jobs where bot=?', bot.id)
                s.run('delete from settings where k=?', wishKey({ bot: bot.id }))
                s.run('delete from bot_items where bot=?', bot.id)
                s.run('update threads set archived=1,bot=null,origin=null where bot=?', bot.id)
                const folder = base.find(placeOfBot(bot.id))
                if (folder)
                  for (const table of ['memories', 'memory_log', 'folder_versions', 'sources'])
                    s.run(`delete from ${table} where folder=?`, folder.id)
                s.run('delete from folders where place=?', placeOfBot(bot.id))
                s.run('delete from bots where id=?', bot.id)
                const active = s.read('active', 0)
                if (!active || s.thread(active)?.archived)
                  s.set(
                    'active',
                    s.get<{ id: number } | undefined>(
                      'select id from threads where archived=0 and bot is null and origin is null order by updated desc limit 1'
                    )?.id ?? null
                  )
              })
              return {}
            }
            case 'move': {
              const ids = s.all<{ id: number }>('select id from bots order by place,id').map((x) => x.id)
              ids.splice(ids.indexOf(row(c.id).id), 1)
              const at = c.before === null ? ids.length : ids.indexOf(c.before)
              ids.splice(at < 0 ? ids.length : at, 0, c.id)
              s.transaction(() =>
                ids.forEach((id, i) => s.run('update bots set place=? where id=?', i + 1, id))
              )
              return { id: c.id }
            }
            case 'chat': {
              const bot = row(c.id)
              // One that was never used is as good as a new one.
              const empty = s.get<{ id: number } | undefined>(
                "select id from threads t where bot=? and origin='side' and archived=0 and not exists(select 1 from messages where sid=t.id) limit 1",
                bot.id
              )
              const sid = empty?.id ?? begin(bot, 'side')
              s.set('active', sid)
              return { id: bot.id, sid }
            }
            case 'picture':
              return { id: c.id, picture: row(c.id).picture }
            case 'give': {
              const bot = row(c.id)
              const role = base.find(placeOfBot(bot.id))?.instructions ?? ''
              const file = writeBot({ ...bot, role, skills: skill.names(bot), routines: own.views(bot.id) })
              if ('secret' in file) return { id: c.id, secret: file.secret }
              const name = bot.name.replace(/[\\/:*?"<>|\p{Cc}]+/gu, '-').replace(/^\.+/, '')
              return { id: c.id, given: await work.save((name || 'bot') + '.bot.json', file.text) }
            }
            case 'take':
              try {
                const text = await work.open(fileMost)
                return text === undefined ? {} : { file: readBot(text) }
              } catch (e) {
                const why = e instanceof Error ? e.message : ''
                return { trouble: why === 'Newer' || why === 'Too large' ? why : 'Unreadable' }
              }
            case 'skills':
              return { id: c.id, skills: skill.list(row(c.id)) }
            case 'roomPut':
            case 'roomGone':
              return talk.command(c)
            case 'item':
            case 'itemNew':
              return s.transaction(() => list.command(c, work.enqueue))
            default: {
              const done = { id: await own.command(c) }
              work.resume()
              return done
            }
          }
        }
      ] as const
    }
  }
  return {
    of,
    /** Who the agent of a conversation is, when it is a bot. */
    self(sid: number) {
      const bot = of(sid)
      return bot && { id: bot.id, name: bot.name, skills: skill.chosen(bot) }
    },
    views,
    actions,
    routines: own,
    items: list,
    handoffs: hand,
    rooms: talk,
    /** Whether what the person wrote goes to bots, which then answer in its place. */
    give(p: { sid: number; bot?: number; body: string }, files: Attachment[]) {
      if (talk.is(p.sid)) talk.say(p.sid, p.body, files)
      else if (p.bot) hand.give(p.sid, row(p.bot), p.body, files)
      else return false
      return true
    },
    /** A command has to stand first, so nothing is said before it. */
    topic: (sid: number, body: string) =>
      /^\s*\//.test(body) ? '' : (of(sid) ? list.about(sid) : '') + hand.news(sid),
    /** Whether a conversation belongs to a bot that may not work now. */
    rests: (sid: number) => !!of(sid)?.paused || talk.is(sid),
    /** Whether somebody watches, and what may be done: the one answer for the access and for every tool. */
    bounds(task: { id: number; sid: number; job?: number | null; cause?: string | null }): Bounds {
      const errand = own.errand(task)
      if (!errand && task.job) return { alone: true, access: 'read', task: task.id }
      if (!errand) return { ...hand.bounds(task), task: task.id }
      const { act, event, look, tidy } = errand
      return { alone: true, access: act ? 'full' : 'read', sealed: !!event, look, tidy, task: task.id }
    },
    tools(t: Thread, own: Call['own'], bounds: Bounds): AgentTools | undefined {
      const bot = of(t.id)
      // Whatever arrives from outside must not get into its memory or its role.
      if (bot && !bounds.sealed && serves(t.provider, bridged()))
        return (bounds.tidy ? order : tools)({
          bot,
          t,
          sid: t.id,
          own,
          alone: bounds.alone,
          look: !!bounds.look,
          task: bounds.task,
          // Without hands of its own it must not borrow those of another bot.
          access: () => (ability(t.provider).hands ? least(accessOf(s, t), bounds.access) : 'read')
        })
    },
    /** What the person chose in the conversation a bot always has counts for the bot. */
    chose(sid: number, change: { provider?: string } & Partial<Pick<BotRow, 'model' | 'effort' | 'access'>>) {
      const bot = of(sid)
      if (!bot) return
      const next = { ...bot, ...change }
      const home = bot.home === sid
      if (change.provider) {
        if (!serves(change.provider, bridged())) throw Error('provider')
        named(next)
        // With another AI it may do as much as before, unless the person once said otherwise.
        const fresh = s.read(editKey(sid, change.provider)) === undefined
        if (change.provider !== s.thread(sid).provider && (home || fresh))
          allow(sid, change.provider, wishIn(sid))
      }
      if (!home) return
      s.run(
        'update bots set provider=?,model=?,effort=?,access=? where id=?',
        next.provider,
        next.model,
        next.effort,
        within({ bot: bot.id }, next.provider, change.access ?? wish(bot)),
        bot.id
      )
      s.transaction(() => own.follow(row(bot.id)))
    }
  }
}
export type Bots = ReturnType<typeof bots>
