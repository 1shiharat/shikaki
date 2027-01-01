import {
  answered,
  before,
  clipped,
  given,
  handoffLimits,
  returned,
  type Handed,
  type HandoffState,
  type Received
} from '../../core/bots/handoff'
import { quietly } from '../../core/bots/routine'
import type { Hand } from '../../shared/bots'
import { least, providerTitle, type Access } from '../../shared/catalog'
import type { Attachment, Thread } from '../../shared/model'
import type { Store } from '../context'
import type { Completion } from '../sessions/runner'
import type { BotRow } from './service'

export type HandRow = {
  id: number
  /** The conversation it came from, and the message that shows it there. */
  sid: number
  message: number
  bot: number
  /** The conversation of the bot, and the request in it. */
  work: number
  task: number
  /** The request that brought the answer to the bot that asked. */
  back: number | null
  asker: number | null
  depth: number
  /** The most it may do, when a bot asked. */
  access: Access | null
  given: string
  state: HandoffState | ''
  heard: number
  created: number
}
type Deps = {
  begin: (bot: BotRow, origin: 'side', title: string, aside: true) => number
  row: (id: number) => BotRow
  /** Lets a conversation go on with what waits in it. */
  wake: (sid: number) => void
  /** Adds something below the answer at work, without joining it. */
  insert: (sid: number, add: () => void) => void
  /** One of them has ended, for the room it stands in. */
  over: (x: HandRow, answer: string) => void
}
/** Takes requests from any conversation to a bot, and brings back what came of them. */
export function handoffs(s: Store, { begin, row, wake, insert, over }: Deps) {
  const card = (x: Pick<HandRow, 'message'>) => {
    const found = s.get<{ body: string } | undefined>('select body from messages where id=?', x.message)
    return found && (JSON.parse(found.body) as Handed)
  }
  /** Who asked for what runs in a conversation right now, when that was a bot. */
  const chain = (sid: number) =>
    s.get<HandRow | undefined>(
      `select h.* from handoffs h join tasks t on t.id in (h.task,h.back)
        where t.sid=? and t.state='running' and h.asker is not null order by h.id desc limit 1`,
      sid
    )
  const queue = (sid: number, body: string, files: Attachment[] = [], state = 'queued') =>
    Number(
      s.run(
        'insert into tasks(sid,body,files,state) values(?,?,?,?)',
        sid,
        body,
        JSON.stringify(files),
        state
      ).lastInsertRowid
    )
  /** Which answers a conversation was told with the request at work. */
  const telling = new Map<number, number[]>()
  /** Fails when bots ask each other without end. */
  function allow(asker: BotRow, depth: number) {
    if (depth > handoffLimits.depth) throw Error('Bots asked each other often enough. Tell the person.')
    const { n } = s.get<{ n: number }>(
      'select count(*) n from handoffs where asker=? and created>?',
      asker.id,
      Date.now() - 3_600_000
    )
    if (n >= handoffLimits.hourly) throw Error('You asked others often enough for now. Tell the person.')
  }
  /** The latest request from a conversation to a bot whose own conversation can still go on. */
  const latest = (sid: number, bot: number) =>
    s.get<Pick<HandRow, 'work' | 'message'> | undefined>(
      `select h.work,h.message from handoffs h join threads t on t.id=h.work
        where h.sid=? and h.bot=? and t.bot=h.bot and t.archived=0 order by h.id desc limit 1`,
      sid,
      bot
    )
  type Request = {
    body: string
    files?: Attachment[]
    /** What the bot is told before it. */
    words?: string
    asker?: BotRow
    depth?: number
    access?: Access | null
    /** In a room it waits for its turn, and what was asked stands there already. */
    room?: boolean
  }
  /** Puts a request into the conversation the bot has for this one, and shows it here. */
  function put(sid: number, bot: BotRow, x: Request) {
    const title = x.body.trim().replace(/\s+/g, ' ').slice(0, 64)
    const work = latest(sid, bot.id)?.work ?? begin(bot, 'side', s.thread(sid).title || title, true)
    const task = queue(work, x.body, x.files, x.room ? 'later' : 'queued')
    const now = Date.now()
    const { lastInsertRowid: id } = s.run(
      'insert into handoffs(sid,message,bot,work,task,asker,depth,access,given,state,heard,created) values(?,0,?,?,?,?,?,?,?,?,0,?)',
      sid,
      bot.id,
      work,
      task,
      x.asker?.id ?? null,
      x.depth ?? 0,
      x.access ?? null,
      x.words ?? '',
      '',
      now
    )
    insert(sid, () => {
      const shown: Handed = {
        id: Number(id),
        bot: bot.id,
        name: bot.name,
        body: x.body,
        by: x.asker?.name,
        room: x.room
      }
      const message = Number(s.add(sid, 'handoff', JSON.stringify(shown)))
      s.run('update handoffs set message=? where id=?', message, id)
    })
    s.run(
      "update threads set updated=?,title=case when title='' then ? else title end where id=?",
      now,
      title,
      sid
    )
    return work
  }
  function give(
    sid: number,
    bot: BotRow,
    body: string,
    files: Attachment[] = [],
    asked?: { asker: BotRow; access: Access }
  ) {
    const from = s.thread(sid)
    if (bot.paused) throw Error('“' + bot.name + '” is taking a break.')
    if (from.bot === bot.id) throw Error('It is its own conversation.')
    const link = asked && chain(sid)
    const depth = asked ? (link?.depth ?? 0) + 1 : 0
    if (asked) allow(asked.asker, depth)
    const work = s.transaction(() => {
      const last = latest(sid, bot.id)
      const said = s
        .all<{ role: string; body: string }>(
          `select role,body from messages where sid=? and id>? and role in ('user','added','assistant')
            order by id desc limit ?`,
          sid,
          last?.message ?? 0,
          handoffLimits.messages
        )
        .reverse()
      const { root: own } = s.get<{ root: string }>('select root from projects where id=?', bot.project)
      const words = given({
        title: from.title,
        agent: asked?.asker.name ?? providerTitle(from.provider),
        root: from.root,
        own,
        // A bot says itself what another one has to know.
        said: asked ? [] : said,
        asker: asked?.asker.name,
        again: !!last
      })
      const access = asked ? least(asked.access, link?.access ?? 'full') : null
      return put(sid, bot, { body, files, words, asker: asked?.asker, depth, access })
    })
    wake(work)
    return work
  }
  /** How far one is that is not over. */
  function stateOf(x: HandRow): HandoffState {
    if (x.state) return x.state
    const state = s.get<{ state: string } | undefined>('select state from tasks where id=?', x.task)?.state
    if (!state) return 'gone'
    if (['queued', 'editing', 'held', 'heldEditing', 'later'].includes(state)) return 'waiting'
    // It may have joined an answer that is still at work.
    return s.get("select 1 from tasks where sid=? and state='running' limit 1", x.work) || pending(x.work)
      ? 'working'
      : 'interrupted'
  }
  const goesOn = (x: HandRow) => ['waiting', 'working'].includes(stateOf(x))
  /** Whether the bot itself still waits for another one before it can really answer. */
  function pending(work: number): boolean {
    return s
      .all<HandRow>("select * from handoffs where sid=? and asker is not null and state=''", work)
      .some(goesOn)
  }
  /** Brings back what came of the requests in a conversation of a bot, once its answer is over. */
  function settle(work: number, state: string, reply: string) {
    const open = s.all<HandRow>(
      `select h.* from handoffs h join tasks k on k.id=h.task
        where h.work=? and h.state='' and k.state in ('done','failed','interrupted') order by h.id`,
      work
    )
    // It asked another one, and answers for good once that has answered.
    if (!open.length || (state === 'done' && pending(work))) return
    const last = s.get<{ id: number; body: string } | undefined>(
      `select id,body from messages where sid=? and role=? order by id desc limit 1`,
      work,
      state === 'done' ? 'assistant' : state
    )
    const whole = state === 'done' && !reply.trim() ? '' : (last?.body.trim() ?? '')
    const how = state === 'done' ? 'answered' : (state as HandoffState)
    const waiting = new Set<number>()
    const stuck = new Set<number>()
    const heard: { x: HandRow; answer: string }[] = []
    s.transaction(() => {
      for (const x of open) {
        const shown = card(x)
        const quiet = shown?.room && how === 'answered' ? quietly(whole) : undefined
        if (quiet) s.run("update messages set role='quiet',body=? where id=?", quiet.said, last!.id)
        const answer = clipped(quiet ? '' : whole, handoffLimits.answer)
        if (shown)
          s.run(
            'update messages set body=? where id=?',
            JSON.stringify({ ...shown, state: how, answer, silent: quiet && true }),
            x.message
          )
        s.run('update handoffs set state=? where id=?', how, x.id)
        // Who asked reads the answer there.
        if (s.read('active') !== x.sid && !quiet) s.run('update threads set unread=1 where id=?', x.sid)
        s.run('update threads set updated=? where id=?', Date.now(), x.sid)
        // What is read in a room is not new where the bot worked on it.
        if (shown?.room || (how !== 'interrupted' && !x.asker))
          s.run('update threads set unread=0 where id=?', work)
        heard.push({ x, answer })
        if (!x.asker || s.thread(x.sid).bot !== x.asker) continue
        // A person who stopped it does not want it to go on elsewhere.
        if (how === 'interrupted') {
          stuck.add(x.sid)
          continue
        }
        const back = queue(x.sid, answer || '(nothing)')
        s.run('update handoffs set back=? where id=?', back, x.id)
        waiting.add(x.sid)
      }
    })
    for (const sid of waiting) wake(sid)
    // Whoever waited for it answered as far as it could.
    for (const sid of stuck)
      if (!s.get("select 1 from tasks where sid=? and state='running' limit 1", sid))
        settle(sid, 'done', ' .')
    for (const { x, answer } of heard) over(x, answer)
  }
  return {
    give,
    put,
    latest,
    allow,
    goesOn,
    chain,
    /** Those a conversation shows. The others say themselves how they ended. */
    views: (sid: number): Hand[] =>
      s
        .all<HandRow>(
          `select * from handoffs where id in
            (select json_extract(body,'$.id') from messages where sid=? and role='handoff' order by id desc limit 200)`,
          sid
        )
        .map((x) => ({ id: x.id, work: x.work, state: stateOf(x) })),
    /** What a request in the conversation of a bot is told before, when it came from elsewhere. */
    passed(task: { id: number; body: string }) {
      const x = s.get<HandRow | undefined>(
        'select * from handoffs where task=? or back=? order by back is ? desc',
        task.id,
        task.id,
        task.id
      )
      if (!x) return
      const access = x.access ?? undefined
      if (x.back === task.id) {
        const shown = card(x)
        const { name = '', body = '' } = shown ?? {}
        const line: Received = { kind: 'back', sid: x.work, bot: x.bot, name, body, text: task.body }
        return { line, said: true, opening: returned(name, body, shown?.state !== 'answered'), access }
      }
      const { title } = s.thread(x.sid)
      const name = x.asker
        ? s.get<{ name: string } | undefined>('select name from bots where id=?', x.asker)?.name
        : undefined
      const line: Received = { kind: 'gave', sid: x.sid, title, name, text: x.given }
      return { line, said: false, opening: before(x.given), access }
    },
    /** Answers of bots the agent of a conversation has not heard of. */
    news(sid: number) {
      const list = s.all<HandRow>(
        "select * from handoffs where sid=? and asker is null and heard=0 and state in ('answered','failed') order by id desc limit 5",
        sid
      )
      telling.set(
        sid,
        list.map((x) => x.id)
      )
      return answered(list.reverse().flatMap((x) => card(x) ?? []))
    },
    /** Brings back what came of it, once the answer it stands in is over. */
    finish({ t, state, reply }: Completion) {
      const told = telling.get(t.id)
      telling.delete(t.id)
      if (state === 'done') for (const id of told ?? []) s.run('update handoffs set heard=1 where id=?', id)
      settle(t.id, state, reply)
    },
    others(id: number) {
      const list = s.all<Pick<BotRow, 'name' | 'paused'> & { role: string | null }>(
        "select b.name,b.paused,f.instructions role from bots b left join folders f on f.place='bot:'||b.id where b.id!=? order by b.place,b.id",
        id
      )
      const line = (x: (typeof list)[number]) =>
        `- ${x.name}${x.paused ? ' (taking a break)' : ''}: ${clipped((x.role ?? '').replace(/\s+/g, ' ').trim(), 300) || 'no role yet'}`
      return list.map(line).join('\n') || 'There are no others.'
    },
    /** A bot asks another one, which cannot do more for it than it may itself. */
    ask(t: Thread, asker: BotRow, name: string, body: string, access: Access) {
      const all = s.all<BotRow>('select * from bots order by place,id')
      const found = all.find((x) => x.name.toLowerCase() === name.trim().replace(/^@/, '').toLowerCase())
      if (!found) throw Error('There is no such bot. Look with “list_bots”.')
      if (found.id === asker.id) throw Error('That is you.')
      give(t.id, row(found.id), body, [], { asker, access })
      return found.name
    }
  }
}
export type Handoffs = ReturnType<typeof handoffs>
