import {
  awaited,
  causes,
  errand,
  happened,
  quietly,
  routineLimits,
  type Cause,
  type Happening
} from '../../core/bots/routine'
import type { Memory } from '../../core/knowledge/model'
import { enough, tidying } from '../../core/bots/tidy'
import { ability } from '../../shared/abilities'
import type { Routine, RoutineCommand, Tidy } from '../../shared/bots'
import type { Job } from '../../shared/model'
import type { Store } from '../context'
import { run } from '../git/git'
import { next } from '../sessions/jobs'
import type { Completion } from '../sessions/runner'
import type { BotRow } from './service'

type Row = Job & {
  bot: number
  name: string
  event: Happening | null
  words: string
  act: number
  /** 1 makes its rounds, 2 puts its memory in order. */
  look: number
  offered: number
}
type Deps = {
  begin: (bot: BotRow, origin: 'routine', title: string) => number
  row: (id: number) => BotRow
  /** The folder a conversation belongs to, whichever worktree it works in. */
  placeOf: (root: string) => string
  /** Whether the organization lets agents work by themselves. */
  allowed: () => boolean
  /** What a bot that makes its rounds has to know. */
  rounds: (bot: BotRow) => Promise<string>
  memories: (bot: number) => Memory[]
  /** What a conversation changed in the memory since a moment. */
  changed: (sid: number, since: number) => number | undefined
}
const inWords = (name: string, body: string) => name.trim() || body.trim().split('\n')[0].slice(0, 60)

/** What bots do by themselves: at hours the person set, and when something happens. */
export function routines(s: Store, deps: Deps) {
  const all = (bot: number) =>
    s.all<Row>('select * from jobs where bot=? and look<2 order by offered desc, id', bot)
  const order = (bot: number) => s.get<Row | undefined>('select * from jobs where bot=? and look=2', bot)
  /** What a bot was told when it began to put its memory in order. */
  const given = new Map<number, Memory[]>()
  const one = (id: number) => {
    const found = s.get<Row | undefined>('select * from jobs where id=? and bot is not null', id)
    if (!found) throw Error('Not found')
    return found
  }
  /** What the AI of a routine may do while nobody watches. Its conversation may have another one than the bot. */
  const may = (sid: number) => ability(s.thread(sid).provider).alone
  const held = (alone: ReturnType<typeof may>) => {
    if (alone === 'none')
      throw Error('The AI of this bot cannot be held to reading, so nothing may begin while nobody watches.')
  }
  const hours = (x: Row) => ({
    kind: x.kind,
    expr: x.expr,
    zone: x.zone,
    catchup: !!x.catchup,
    act: !!x.act
  })
  function tidy(bot: number): Tidy | undefined {
    const x = order(bot)
    if (!x) return
    // A day on which nothing was said is no answer to the question what came of it.
    const last = s.get<{ state: string; slot: number } | undefined>(
      "select state,slot from tasks where job=? and state!='skipped' order by id desc limit 1",
      x.id
    )
    const said = s.get<{ role: string; body: string } | undefined>(
      'select role,substr(body,1,400) body from messages where sid=? order by id desc limit 1',
      x.sid
    )
    const change = last && deps.changed(x.sid, last.slot)
    return {
      id: x.id,
      sid: x.sid,
      when: hours(x),
      on: !x.paused,
      loose: may(x.sid) === 'none',
      due: x.paused || may(x.sid) === 'none' ? null : x.due || null,
      ...(last && {
        last: {
          state: last.state,
          at: last.slot,
          said: said?.role === 'quiet' ? said.body : '',
          ...(change && { change })
        }
      })
    }
  }
  function views(bot: number): Routine[] {
    return all(bot).map((x) => {
      const last = s.get<{ state: string; slot: number } | undefined>(
        'select state,slot from tasks where job=? order by id desc limit 1',
        x.id
      )
      const said = s.get<{ role: string; body: string } | undefined>(
        "select role,substr(body,1,200) body from messages where sid=? and role in ('assistant','quiet','failed') order by id desc limit 1",
        x.sid
      )
      return {
        id: x.id,
        sid: x.sid,
        name: x.name,
        body: x.body,
        look: !!x.look,
        when: x.event ? { kind: 'event' as const, event: x.event, words: x.words } : hours(x),
        on: !x.paused,
        offered: !!x.offered,
        loose: may(x.sid) === 'none',
        due: x.paused || may(x.sid) === 'none' ? null : x.due || null,
        last: last && { state: last.state, at: last.slot, said: said?.body ?? '', role: said?.role ?? '' }
      }
    })
  }
  /** Writes one down, or changes it. */
  function put(
    bot: BotRow,
    c: Omit<Extract<RoutineCommand, { do: 'routine' }>, 'do' | 'id'>,
    offered = false
  ) {
    if (!deps.allowed()) throw Error('Policy')
    const { when } = c
    const own = all(bot.id)
    if (c.tidy) c = { ...c, routine: order(bot.id)?.id }
    const alone = c.routine ? may(one(c.routine).sid) : ability(bot.provider).alone
    held(alone)
    if (!c.routine && !c.tidy && own.length >= routineLimits.routines) throw Error('Too many')
    if (c.tidy && when.kind === 'event') throw Error('Tidy')
    if (offered && own.filter((x) => x.offered).length >= routineLimits.offered) throw Error('Too many')
    const due = when.kind === 'event' ? null : next(when, Date.now())
    if (when.kind !== 'event' && !due) throw Error('ISO 8601 > now')
    const name = inWords(c.name, c.body)
    const values = [
      name,
      c.body,
      when.kind,
      when.kind === 'event' ? '' : when.expr,
      when.kind === 'event' ? '' : when.zone,
      when.kind === 'event' ? 0 : +when.catchup,
      due,
      when.kind === 'event' ? when.event : null,
      when.kind === 'event' ? when.words : '',
      when.kind === 'event' || c.look || c.tidy || alone !== 'act' ? 0 : +when.act,
      c.tidy ? 2 : +!!(c.look && when.kind !== 'event')
    ]
    let id = c.routine
    s.transaction(() => {
      if (id) {
        const old = one(id)
        if (old.bot !== bot.id) throw Error('Not found')
        s.run(
          'update jobs set name=?,body=?,kind=?,expr=?,zone=?,catchup=?,due=?,event=?,words=?,act=?,look=? where id=?',
          ...values,
          id
        )
        if (c.tidy) s.run('update jobs set paused=? where id=?', +!!c.off, id)
        s.run('update threads set title=? where id=?', name, old.sid)
      } else
        id = Number(
          s.run(
            'insert into jobs(name,body,kind,expr,zone,catchup,due,event,words,act,look,sid,bot,provider,model,effort,paused,offered) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
            ...values,
            deps.begin(bot, 'routine', name),
            bot.id,
            bot.provider,
            bot.model,
            bot.effort,
            +(offered || !!c.off),
            +offered
          ).lastInsertRowid
        )
    })
    // What is there already is no news, so it is written down at once.
    void watch(0)
    return id!
  }
  const slot = (job: number) =>
    Math.max(
      Date.now(),
      (s.get<{ n: number | null }>('select max(slot) n from tasks where job=?', job).n ?? 0) + 1
    )
  const waiting = "select id,cause from tasks where job=? and state='queued'"
  /** Begins a routine, or adds to the one that is about to begin. */
  function start(job: Row, what?: Cause) {
    const before = s.get<{ id: number; cause: string | null } | undefined>(waiting, job.id)
    if (before) {
      if (!what) throw Error('Busy')
      const list = causes.parse(JSON.parse(before.cause ?? '[]'))
      if (list.length < routineLimits.together)
        s.run('update tasks set cause=? where id=?', JSON.stringify([...list, what]), before.id)
      return
    }
    const { n } = s.get<{ n: number }>(
      "select count(*) n from tasks where job=? and state!='skipped' and slot>?",
      job.id,
      Date.now() - 3600_000
    )
    const over = !!what && n >= routineLimits.hourly
    s.run(
      "insert into tasks(sid,body,files,state,job,slot,cause,ready) values(?,?,'[]',?,?,?,?,?)",
      job.sid,
      job.body,
      over ? 'skipped' : 'queued',
      job.id,
      slot(job.id),
      what ? JSON.stringify([what]) : null,
      // What follows within a moment is told at once.
      what ? Date.now() + 5000 : 0
    )
  }
  const listening = (event: Happening) =>
    s
      .all<Row & { root: string }>(
        `select j.*,p.root from jobs j join bots b on b.id=j.bot join projects p on p.id=b.project
        where j.event=? and j.paused=0 and j.offered=0 and b.paused=0`,
        event
      )
      .filter((x) => may(x.sid) !== 'none')
  function tell(event: Happening, what: Cause, root?: string) {
    if (!deps.allowed()) return
    const it = happened(what)
    for (const job of listening(event))
      if ((!root || deps.placeOf(job.root) === deps.placeOf(root)) && awaited(job.words, it)) start(job, it)
  }

  /** Where each folder stood when it was last looked at. */
  const seen = new Map<string, { head: string; at: number }>()
  let looked = 0
  let looking: Promise<void> | undefined
  const git = (root: string, ...args: string[]) =>
    run(root, 'git', ['--no-pager', ...args]).then((x) => String(x).trim())
  /** Without the programs a repository may name for showing files. */
  const compare = (root: string, from: string, to: string) =>
    git(root, 'diff', '--no-color', '--no-ext-diff', '--no-textconv', from, to).catch(() => '')
  async function look(root: string) {
    const head = await git(root, 'rev-parse', 'HEAD')
    const before = seen.get(root)
    const at = Date.now()
    seen.set(root, { head, at })
    if (!before || before.head === head) return
    // Another branch brings many commits that are not new.
    const since = '--since=' + new Date(before.at - 1000).toISOString()
    const log = await git(
      root,
      'log',
      since,
      '-n',
      '20',
      '--format=%h%x09%an%x09%s',
      before.head + '..' + head
    )
    const rows = log
      .split('\n')
      .filter(Boolean)
      .map((x) => x.split('\t'))
    if (!rows.length) return
    const oldest = rows.at(-1)![0]
    const diff = await compare(root, oldest + '~1', head)
    tell(
      'commit',
      {
        title: rows[0].slice(2).join(' ') + (rows.length > 1 ? ` (+${rows.length - 1})` : ''),
        from: [...new Set(rows.map((x) => x[1]))].join(', '),
        text: rows.map(([hash, , ...words]) => hash + ' ' + words.join(' ')).join('\n') + '\n\n' + diff,
        at
      },
      root
    )
  }
  /** Looks for new commits, at most once in a while. */
  function watch(every = 30_000) {
    if (looking || Date.now() - looked < every) return looking
    looked = Date.now()
    looking = (async () => {
      const roots = new Set(listening('commit').map((x) => x.root))
      for (const root of seen.keys()) if (!roots.has(root)) seen.delete(root)
      for (const root of roots) await look(root).catch(() => undefined)
    })().finally(() => (looking = undefined))
    return looking
  }
  return {
    views,
    tidy,
    /** What was told to a bot that puts its memory in order now. It can answer once. */
    given(sid: number) {
      const list = given.get(sid)
      given.delete(sid)
      return list
    },
    /** It did not work, so it may try once more. */
    again: (sid: number, list: Memory[]) => void given.set(sid, list),
    /** Its AI must not work unwatched, or nothing new was said, so there is nothing to put in order. */
    idle(job: Pick<Job, 'id' | 'sid'>) {
      const x = s.get<Row | undefined>('select * from jobs where id=? and bot is not null', job.id)
      if (!x) return false
      if (may(x.sid) === 'none') return true
      if (x.look !== 2) return false
      const { n } = s.get<{ n: number | null }>(
        "select max(slot) n from tasks where job=? and state='done'",
        x.id
      )
      return (
        deps.memories(x.bot).filter((m) => m.source !== 'own').length < enough ||
        !s.get(
          "select 1 from messages m join threads t on t.id=m.sid where t.bot=? and t.id!=? and m.role='assistant' and m.created>?",
          x.bot,
          x.sid,
          n ?? 0
        )
      )
    },
    put,
    one,
    tell,
    watch,
    listens: (event: Happening) => listening(event).length > 0,
    /** What the runner has to know about a task that began by itself. */
    errand(task: { job?: number | null; cause?: string | null }) {
      const job = task.job
        ? s.get<Row | undefined>('select * from jobs where id=? and bot is not null', task.job)
        : undefined
      if (!job) return
      const list = task.cause ? causes.parse(JSON.parse(task.cause)) : []
      return {
        act: !!job.act && !job.event && may(job.sid) === 'act',
        event: job.event ?? undefined,
        look: job.look === 1,
        tidy: job.look === 2,
        opening: async () => {
          if (job.look === 2) {
            const list = deps.memories(job.bot)
            given.set(job.sid, list)
            return tidying(list)
          }
          const why = errand(job.name, job.event ?? undefined, list)
          return job.look ? (await deps.rounds(deps.row(job.bot))) + '\n\n' + why : why
        },
        line: JSON.stringify({
          routine: job.id,
          name: job.name,
          event: job.event ?? 'time',
          body: job.body,
          causes: list.map((x) => ({ ...x, text: x.text.slice(0, 1200) }))
        })
      }
    },
    finish({ task, t, state, reply, duration }: Completion) {
      if (task.job && state === 'done') {
        const job = s.get<Row | undefined>('select * from jobs where id=? and bot is not null', task.job)
        // Only its last words count. What it said on the way stands above them already.
        const last = s.get<{ id: number; body: string } | undefined>(
          "select id,body from messages where sid=? and role='assistant' order by id desc limit 1",
          t.id
        )
        // After its rounds the suggestions speak for themselves, whatever it says besides.
        const silent = last && (quietly(last.body) ?? (job?.look ? { said: last.body.trim() } : undefined))
        if (silent && job)
          s.transaction(() => {
            s.run("update messages set role='quiet',body=? where id=?", silent.said, last.id)
            s.run('update threads set unread=0 where id=?', t.id)
          })
      }
      if (state !== 'done' || task.job || !reply.trim() || s.read('tutorial:' + t.id)) return
      if (s.thread(t.id)?.bot || !listening('answer').length) return
      const at = Date.now()
      const turn = s.get<{ before: string; after: string; root: string } | undefined>(
        'select "before","after",root from turns where sid=? and created>? order by message desc limit 1',
        t.id,
        at - duration - 5000
      )
      const title = s.thread(t.id).title || t.title
      const words = `Asked:\n${task.body.slice(0, 3000)}\n\nAnswered:\n${reply.slice(-8000)}`
      void (async () => {
        const changed = turn?.after ? await compare(turn.root, turn.before, turn.after) : ''
        tell(
          'answer',
          { title, from: t.provider, text: words + (changed ? '\n\nChanged:\n' + changed : ''), at },
          t.root
        )
      })()
    },
    /** Whatever changes how a bot works counts for its routines as well. */
    follow(bot: BotRow) {
      s.run(
        'update jobs set provider=?,model=?,effort=? where bot=?',
        bot.provider,
        bot.model,
        bot.effort,
        bot.id
      )
    },
    async command(c: RoutineCommand) {
      if (c.do === 'routine') return put(deps.row(c.id), c)
      const job = one(c.routine)
      if (c.do === 'routineNow') {
        if (deps.row(job.bot).paused) throw Error('Busy')
        held(may(job.sid))
        s.transaction(() => start(job))
      }
      if (c.do === 'routineOn') {
        if (c.on) held(may(job.sid))
        const due = job.event || !c.on ? job.due : next(job, Date.now())
        if (c.on && !job.event && !due) throw Error('ISO 8601 > now')
        s.transaction(() => {
          s.run('update jobs set paused=?,offered=0,due=? where id=?', +!c.on, due, job.id)
          if (!c.on) s.run("update tasks set state='skipped' where job=? and state='queued'", job.id)
        })
        void watch(0)
      }
      if (c.do === 'routineGone')
        s.transaction(() => {
          s.run("delete from tasks where job=? and state='queued'", job.id)
          s.run('delete from jobs where id=?', job.id)
          s.run('update threads set archived=1 where id=?', job.sid)
        })
      return job.id
    },
    /** What the bot reads when it asks what it already does by itself. */
    told: (bot: number) =>
      all(bot)
        .map(
          (x) =>
            `- ${x.name}: ${x.look ? 'making your rounds, ' : ''}${x.event ? 'when ' + x.event + (x.words ? ' contains ' + x.words : '') : x.kind + ' ' + x.expr}${x.offered ? ' (suggested, not answered yet)' : x.paused ? ' (off)' : ''}`
        )
        .join('\n') || 'Nothing yet.'
  }
}
export type Routines = ReturnType<typeof routines>
