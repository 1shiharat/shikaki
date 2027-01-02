import type { Handed } from '../../core/bots/handoff'
import { namesIn, skillsIn, withNames } from '../../core/text/attached'
import { called, roomLimits, turnOf, type RoomMode } from '../../core/bots/room'
import type { Room, RoomCommand } from '../../shared/bots'
import { ability } from '../../shared/abilities'
import { least, type Access } from '../../shared/catalog'
import type { Attachment, ThreadSummary } from '../../shared/model'
import type { Store } from '../context'
import { accessOf } from '../policy/access'
import type { Handoffs, HandRow } from './handoffs'
import type { BotRow } from './service'

type Row = { sid: number; bots: string; mode: RoomMode; created: number }
type Deps = {
  row: (id: number) => BotRow
  /** The first line of its role. */
  line: (bot: number) => string
  /** The requests to the bots. They need to know when one is over, so both know each other. */
  hands: () => Handoffs
  wake: (sid: number) => void
  stop: (sid: number) => void
}
/** Conversations in which the person talks with several bots. They answer one after the other. */
export function rooms(s: Store, { row, line, hands, wake, stop }: Deps) {
  const one = (sid: number) => s.get<Row | undefined>('select * from rooms where sid=?', sid)
  const members = (x: Row) =>
    (JSON.parse(x.bots) as number[]).flatMap(
      (id) => s.get<BotRow | undefined>('select * from bots where id=?', id) ?? []
    )
  const open = (sid: number) =>
    s.all<HandRow & { waits: string }>(
      `select h.*,k.state waits from handoffs h left join tasks k on k.id=h.task
        where h.sid=? and h.state='' order by h.id`,
      sid
    )
  /** Whom something the person wrote is for. */
  function chosen(sid: number, room: Row, body: string) {
    const all = members(room)
    const named = called(body, all)
    if (room.mode !== 'called' && all.every((x) => x.paused)) throw Error('Everyone here is taking a break.')
    const able = (named.length ? named : room.mode === 'all' ? all : []).filter((x) => !x.paused)
    if (named.length || room.mode !== 'one') {
      if (named.length && !able.length) throw Error('“' + named[0].name + '” is taking a break.')
      return able
    }
    const ready = all.filter((x) => !x.paused)
    const last = s.get<{ bot: number } | undefined>(
      "select bot from handoffs where sid=? and state='answered' order by id desc limit 1",
      sid
    )?.bot
    return [ready.find((x) => x.id === last) ?? ready[0]]
  }
  /** What was said since a bot had its turn. */
  function said(sid: number, bot: BotRow, x: HandRow, body: string) {
    const since =
      s.get<{ message: number | null }>(
        "select max(message) message from handoffs where sid=? and bot=? and id<? and state='answered'",
        sid,
        bot.id,
        x.id
      ).message ?? 0
    return s
      .all<{ role: string; body: string }>(
        `select role,body from messages where sid=? and id>? and role in ('user','handoff') order by id desc limit 60`,
        sid,
        since
      )
      .reverse()
      .flatMap((m) => {
        if (m.role === 'user') return namesIn(m.body).body === body ? [] : [{ who: 'Person', text: m.body }]
        const y = JSON.parse(m.body) as Handed
        return y.answer && y.bot !== bot.id && y.answer !== body ? [{ who: y.name, text: y.answer }] : []
      })
  }
  /** Gives the word to whoever is next. */
  function next(sid: number) {
    const room = one(sid)
    if (!room) return
    const list = open(sid)
    if (list.some((x) => x.waits !== 'later' && hands().goesOn(x))) return
    for (const x of list.filter((y) => y.waits === 'later')) {
      const all = members(room)
      const bot = all.find((y) => y.id === x.bot)
      if (!bot || bot.paused) {
        skip(x)
        continue
      }
      const { body } = s.get<{ body: string }>('select body from tasks where id=?', x.task)
      const named = called(body, all, false)
      const words = turnOf({
        room: s.thread(sid).title,
        me: bot.name,
        others: all.filter((y) => y !== bot).map((y) => ({ name: y.name, line: line(y.id) })),
        said: said(sid, bot, x, body),
        by: x.asker ? row(x.asker).name : undefined,
        free:
          !!x.asker ||
          (!named.includes(bot) && (room.mode === 'all' || called(body, all).length > named.length))
      })
      s.transaction(() => {
        s.run('update handoffs set given=? where id=?', words, x.id)
        s.run("update tasks set state='queued' where id=?", x.task)
      })
      wake(x.work)
      return
    }
  }
  function skip(x: Pick<HandRow, 'id' | 'task'>) {
    s.run("update handoffs set state='gone' where id=?", x.id)
    s.run("delete from tasks where id=? and state='later'", x.task)
  }
  function check(c: Extract<RoomCommand, { do: 'roomPut' }>) {
    const list = [...new Set(c.bots)].map(row)
    if (list.length < 2) throw Error('A room needs two bots.')
    return list
  }
  return {
    is: (sid: number) => !!one(sid),
    /** What the person writes in a room. */
    say(sid: number, body: string, files: Attachment[]) {
      const room = one(sid)!
      const list = chosen(sid, room, body)
      s.transaction(() => {
        s.add(sid, 'user', withNames(body, files), null, skillsIn(files))
        s.run('update threads set updated=? where id=?', Date.now(), sid)
        for (const bot of list) hands().put(sid, bot, { body, files, room: true })
      })
      next(sid)
    },
    /** One had its turn. Whom it called comes after those who wait already. */
    over(x: HandRow, answer: string) {
      const room = one(x.sid)
      if (!room) return
      const self = s.get<BotRow | undefined>('select * from bots where id=?', x.bot)
      if (self && answer) {
        const waiting = new Set(open(x.sid).map((y) => y.bot))
        const depth = x.depth + 1
        // Only the person calls everyone.
        for (const bot of called(answer, members(room), false)) {
          if (bot.id === self.id || bot.paused || waiting.has(bot.id)) continue
          try {
            hands().allow(self, depth)
          } catch {
            break
          }
          const t = s.thread(x.work)
          const may = ability(t.provider).hands ? accessOf(s, t) : 'read'
          const body = answer
          let access: Access
          try {
            access = hands().granted(x.sid, bot, least(may, x.access ?? 'full'), !!x.alone)
          } catch {
            hands().decline(x.sid, bot, { body, asker: self, why: 'Asked by one that only reads' })
            continue
          }
          hands().put(x.sid, bot, { body, asker: self, depth, access, alone: !!x.alone, room: true })
        }
      }
      next(x.sid)
    },
    /** Goes on where the app was closed, or where a bot was taken away. */
    resume() {
      for (const { sid } of s.all<{ sid: number }>(
        "select distinct h.sid from handoffs h join tasks k on k.id=h.task where h.state='' and k.state='later'"
      ))
        next(sid)
    },
    /** Ends the turn at work and all that wait. */
    stop(sid: number) {
      const list = open(sid)
      for (const x of list) if (x.waits === 'later') skip(x)
      for (const x of list) if (x.waits !== 'later' && hands().goesOn(x)) stop(x.work)
    },
    views(threads: ThreadSummary[]): Room[] {
      const all = new Map(threads.map((t) => [t.id, t]))
      return s.all<Row>('select r.* from rooms r order by r.created').flatMap((x) => {
        const t = all.get(x.sid)
        if (!t) return []
        const busy = open(x.sid).filter((y) => y.waits !== 'later' && hands().goesOn(y))
        return [{ ...t, bots: members(x).map((y) => y.id), mode: x.mode, busy: busy.map((y) => y.bot) }]
      })
    },
    command(c: RoomCommand) {
      if (c.do === 'roomGone') {
        this.stop(c.sid)
        s.transaction(() => {
          s.run('delete from rooms where sid=?', c.sid)
          s.run('update threads set archived=1,origin=null where id=?', c.sid)
          if (s.read('active', 0) === c.sid)
            s.set(
              'active',
              s.get<{ id: number } | undefined>(
                'select id from threads where archived=0 and bot is null and origin is null order by updated desc limit 1'
              )?.id ?? null
            )
        })
        return {}
      }
      const list = check(c)
      const bots = JSON.stringify(list.map((x) => x.id))
      if (c.sid) {
        if (!one(c.sid)) throw Error('Not found')
        s.run('update rooms set bots=?,mode=? where sid=?', bots, c.mode, c.sid)
        s.run('update threads set title=? where id=?', c.name, c.sid)
        return { sid: c.sid }
      }
      const { n } = s.get<{ n: number }>('select count(*) n from rooms')
      if (n >= roomLimits.rooms) throw Error('Too many rooms')
      const sid = Number(s.create(list[0].project, list[0].provider, c.name))
      s.run("update threads set origin='room' where id=?", sid)
      s.run('insert into rooms(sid,bots,mode,created) values(?,?,?,?)', sid, bots, c.mode, Date.now())
      return { sid }
    }
  }
}
export type Rooms = ReturnType<typeof rooms>
