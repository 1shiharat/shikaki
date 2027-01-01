import { furthest, itemLimits, itemList, sameTitle, workingOn, type ItemState } from '../../core/bots/item'
import type { Back, BotItem, ItemCommand } from '../../shared/bots'
import type { Store } from '../context'
import type { BotRow } from './service'

type Row = Omit<BotItem, 'offered' | 'choices' | 'state' | 'until'> & {
  until: number | null
  bot: number
  state: ItemState | 'dropped'
  offered: number
  choices: string
}
type Deps = {
  begin: (bot: BotRow, origin: 'side', title: string) => number
  row: (id: number) => BotRow
}
/** What a bot takes care of: where it stands, what it waits for, and what it would like to do. */
export function items(s: Store, { begin, row }: Deps) {
  const one = (id: number) => {
    const found = s.get<Row | undefined>("select * from bot_items where id=? and state!='dropped'", id)
    if (!found) throw Error('Not found')
    return found
  }
  const open = (bot: number) =>
    s.all<Row>(
      "select * from bot_items where bot=? and offered=0 and state in ('needs','doing','later') order by updated desc,id desc",
      bot
    )
  const offers = (bot: number) =>
    s.all<Row>(
      "select * from bot_items where bot=? and offered=1 and state!='dropped' and (created>? or until is not null) order by id",
      bot,
      Date.now() - itemLimits.stays
    )
  const refused = (bot: number) =>
    s.all<Row>(
      "select * from bot_items where bot=? and state='dropped' and updated>? order by id desc limit 40",
      bot,
      Date.now() - itemLimits.rests
    )
  const over = (bot: number) =>
    s.all<Row>(
      "select * from bot_items where bot=? and offered=0 and state='done' and updated>? order by updated desc limit 40",
      bot,
      Date.now() - itemLimits.shown
    )
  const seen = ({ bot: _, choices, offered, state, until, ...x }: Row): BotItem => ({
    ...x,
    ...(until && { until }),
    state: state as ItemState,
    offered: !!offered,
    choices: JSON.parse(choices) as string[]
  })
  function add(bot: BotRow, x: Partial<Row> & { title: string; sid: number | null }) {
    const now = Date.now()
    const y = {
      note: '',
      question: '',
      choices: '[]',
      why: '',
      request: '',
      offered: 0,
      state: 'doing',
      ...x
    }
    return Number(
      s.run(
        'insert into bot_items(bot,sid,title,note,state,question,choices,why,request,offered,created,updated) values(?,?,?,?,?,?,?,?,?,?,?,?)',
        bot.id,
        y.sid,
        y.title,
        y.note,
        y.state,
        y.question,
        y.choices,
        y.why,
        y.request,
        y.offered,
        now,
        now
      ).lastInsertRowid
    )
  }
  const change = (
    id: number,
    x: Partial<Pick<Row, 'state' | 'question' | 'choices' | 'sid' | 'offered' | 'until'>>
  ) => {
    // Whatever is decided about it, it is not put off any longer.
    const next = { ...one(id), until: null, ...x }
    s.run(
      'update bot_items set state=?,question=?,choices=?,sid=?,offered=?,until=?,updated=? where id=?',
      next.state,
      next.question,
      next.choices,
      next.sid,
      next.offered,
      next.until,
      Date.now(),
      id
    )
  }
  return {
    views: (bot: number) => [...offers(bot), ...open(bot), ...over(bot)].map(seen),
    open,
    refused: (bot: number) => refused(bot).map((x) => x.title),
    told(bot: number) {
      const list = [...open(bot), ...over(bot).slice(0, 10)]
      const offered = offers(bot)
      return (
        [
          itemList(list),
          offered.length && 'Suggested, not answered yet:\n' + offered.map((x) => '- ' + x.title).join('\n')
        ]
          .filter(Boolean)
          .join('\n\n') || 'Nothing.'
      )
    },
    /** What the agent hears before a request in a conversation that works on something. */
    about: (sid: number) =>
      workingOn(
        s.all<Row>(
          "select * from bot_items where sid=? and offered=0 and state in ('needs','doing','later') order by updated desc limit 3",
          sid
        )
      ),
    /** The bot writes down where something stands. */
    track(
      bot: BotRow,
      sid: number,
      x: {
        id?: number
        title?: string
        state?: ItemState
        note?: string
        question?: string
        choices?: string[]
      }
    ) {
      return s.transaction(() => {
        const list = open(bot.id)
        const old = x.id ? one(x.id) : list.find((y) => x.title && sameTitle(y.title, x.title))
        if (old && old.bot !== bot.id) throw Error('There is no such item. Look with “list_items”.')
        if (!old && !x.title) throw Error('Give it a title.')
        if (!old && list.length >= itemLimits.open) throw Error('There are too many. Finish some first.')
        const state = x.question ? 'needs' : (x.state ?? old?.state ?? 'doing')
        if (state === 'needs' && !(x.question || old?.question))
          throw Error('Say with “question” what you need from the person.')
        const asks = state === 'needs'
        const next = {
          title: x.title ?? old!.title,
          note: x.note ?? old?.note ?? '',
          state,
          question: asks ? (x.question ?? old!.question) : '',
          choices: asks ? (x.choices || x.question ? JSON.stringify(x.choices ?? []) : old!.choices) : '[]'
        }
        if (!old) return add(bot, { ...next, sid })
        s.run(
          'update bot_items set title=?,note=?,state=?,question=?,choices=?,offered=0,until=?,updated=? where id=?',
          next.title,
          next.note,
          next.state,
          next.question,
          next.choices,
          // Only something new to say brings it back before its time.
          x.question || (x.state && x.state !== old.state) ? null : old.until,
          Date.now(),
          old.id
        )
        return old.id
      })
    },
    suggest(bot: BotRow, sid: number, x: { title: string; why: string; request: string }) {
      return s.transaction(() => {
        const known = [...open(bot.id), ...offers(bot.id), ...refused(bot.id)]
        const same = known.find((y) => sameTitle(y.title, x.title))
        if (same)
          throw Error(
            same.state === 'dropped' ? 'The person did not want this.' : 'This is on the list already.'
          )
        if (offers(bot.id).filter((y) => !y.until).length >= itemLimits.offers)
          throw Error('Enough suggestions wait already.')
        s.run(
          "delete from bot_items where bot=? and ((offered=1 and until is null and created<?) or (state='dropped' and updated<?))",
          bot.id,
          Date.now() - itemLimits.rests,
          Date.now() - itemLimits.rests
        )
        return add(bot, { ...x, sid, offered: 1, state: 'later' })
      })
    },
    /** Whatever was put off until now comes back as it was. */
    wake(now = Date.now()): Back[] {
      const due = s.all<Row>(
        "select * from bot_items where until<=? and state in ('needs','doing','later') order by until",
        now
      )
      if (due.length)
        s.run(
          `update bot_items set until=null,updated=?,created=case when offered=1 then ? else created end
            where until<=?`,
          now,
          now,
          now
        )
      return due.map((x) => ({ bot: x.bot, item: x.id, text: x.question || x.title }))
    },
    /** What the person decides. Whatever has to be said goes where the work is done. */
    command(c: ItemCommand, enqueue: (sid: number, body: string) => void) {
      if (c.do === 'itemNew') {
        const bot = row(c.id)
        const title = c.body.trim().split('\n')[0].slice(0, itemLimits.title)
        const sid = begin(bot, 'side', title)
        const id = add(bot, { title, sid, request: c.body })
        enqueue(sid, c.body)
        return { id, sid }
      }
      const x = one(c.item)
      const bot = row(x.bot)
      const here = x.sid && s.get('select 1 from threads where id=? and archived=0 and bot=?', x.sid, bot.id)
      switch (c.act) {
        case 'go': {
          if (!x.offered) throw Error('Not found')
          const sid = begin(bot, 'side', x.title)
          change(x.id, { sid, offered: 0, state: 'doing' })
          enqueue(sid, c.text?.trim() || x.request)
          return { id: x.id, sid }
        }
        case 'answer': {
          if (!c.text?.trim()) throw Error('Empty')
          const sid = here ? x.sid! : bot.home
          change(x.id, { state: 'doing', question: '', choices: '[]', sid })
          enqueue(sid, `> ${x.question || x.title}\n\n${c.text.trim()}`)
          return { id: x.id, sid }
        }
        case 'done':
        case 'later':
        case 'again':
          change(x.id, { state: c.act === 'again' ? 'doing' : c.act, question: '', choices: '[]' })
          return { id: x.id }
        case 'off': {
          const now = Date.now()
          if (!c.until || c.until <= now || c.until > now + furthest || x.state === 'done')
            throw Error('Time')
          change(x.id, { until: c.until })
          return { id: x.id }
        }
        case 'on':
          change(x.id, {})
          return { id: x.id }
        case 'gone':
          if (x.offered) change(x.id, { state: 'dropped' as ItemState })
          else s.run('delete from bot_items where id=?', x.id)
          return { id: x.id }
      }
    }
  }
}
export type Items = ReturnType<typeof items>
