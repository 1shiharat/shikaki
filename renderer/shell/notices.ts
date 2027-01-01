import { useEffect, useRef, useState } from 'react'
import { sideOf } from '../../core/bots/item'
import { plainLine } from '../../core/text/markdown'
import type { Back } from '../../shared/bots'
import type { Notices } from '../../core/bots/bot'
import type { Snapshot } from '../../shared/model'
import { tr } from '../i18n'
import { init } from '../settings/preferences'
import { everyTalk } from '../sidebar/rows'
import { toast } from './toast'

const { call, listen } = window.shikaki
const said = { needs: 'waiting', done: 'done', failed: 'failed' } as const
/** Tells about conversations nobody is looking at. Bots have their own choice, the others share one. */
export function useNotices(snapshot: Snapshot | undefined, show: (sid: number) => void) {
  const ended = useRef(new Set<number>())
  const waiting = useRef<number[]>(undefined)
  /** The last one to say something in a room, until all of them are done there. */
  const spoke = useRef(new Map<number, number>())
  const [, look] = useState(0)
  const back = useRef<Back[]>([])
  const open = useRef(show)
  open.current = show
  useEffect(
    () =>
      listen((...[kind, data]) => {
        if (kind === 'openTalk') open.current(data)
        if (kind === 'back') {
          back.current.push(...data)
          look((n) => n + 1)
        }
        if (kind !== 'finish') return
        ended.current.add(data)
        // The answer it ended with is on its way.
        setTimeout(() => look((n) => n + 1), 300)
      }),
    []
  )
  useEffect(() => {
    if (!snapshot) return
    const roomOf = (sid: number) => {
      const from = snapshot.bots.flatMap((x) => x.chats).find((t) => t.id === sid)?.from
      return snapshot.rooms.find((x) => x.id === from)
    }
    function tell(sid: number, what: keyof Notices) {
      const talk = everyTalk(snapshot!).find((x) => x.id === sid)
      const bot = snapshot!.bots.find((x) => x.chats.some((t) => t.id === sid))
      if (!talk || !(bot ? bot.notify[what] : init().notify)) return
      // An answer is read where it was asked, but a question waits where the bot works.
      const from = bot?.chats.find((t) => t.id === sid)?.from
      const room = roomOf(sid)
      const to = what === 'needs' || !everyTalk(snapshot!).some((x) => x.id === from) ? sid : from!
      const here = document.hasFocus()
      // The answer of a bot appears where it was asked as well.
      if (here && (snapshot!.t?.id === sid || snapshot!.handoffs.some((x) => x.work === sid))) return
      const title = [room?.title, bot?.name || talk.title || tr('new')].filter(Boolean).join(' · ')
      const words = what === 'needs' || !talk.line ? '' : plainLine(talk.line)
      if (here)
        return toast([title, tr(said[what])].join(' · '), {
          kind: what === 'done' ? 'done' : 'info',
          action: { label: tr('openIt'), run: () => open.current(to) }
        })
      void call('notify', {
        sid: to,
        title: title.slice(0, 100),
        message: (words || tr(said[what])).slice(0, 180)
      })
    }
    // What was put off is there again. It tells like a question that was just asked.
    for (const { bot: id, item, text } of back.current.splice(0)) {
      const bot = snapshot.bots.find((x) => x.id === id)
      if (!bot?.notify.needs) continue
      const to = bot.items.find((x) => x.id === item)?.sid ?? bot.home
      const line = plainLine(text)
      if (document.hasFocus())
        toast([bot.name, line].join(' · '), {
          kind: 'info',
          action: { label: tr('openIt'), run: () => open.current(to) }
        })
      else void call('notify', { sid: to, title: bot.name.slice(0, 100), message: line.slice(0, 180) })
    }
    const before = waiting.current
    waiting.current = snapshot.waiting
    if (before) for (const id of snapshot.waiting) if (!before.includes(id)) tell(id, 'needs')
    for (const id of ended.current) {
      if (snapshot.running.includes(id)) continue
      ended.current.delete(id)
      const last = everyTalk(snapshot).find((x) => x.id === id)?.last
      const needs = snapshot.bots.some((x) => x.items.some((i) => i.sid === id && sideOf(i) === 'needs'))
      const room = roomOf(id)?.id
      if (room && last !== 'quiet') spoke.current.delete(room)
      // Who stopped it knows that it ended, and a bot with nothing to tell says so.
      if (last === 'interrupted' || last === 'quiet') continue
      const what = last === 'failed' ? 'failed' : needs ? 'needs' : 'done'
      if (room && what === 'done') spoke.current.set(room, id)
      else tell(id, what)
    }
    // A room tells once, when nobody there has anything to add.
    for (const [id, who] of spoke.current) {
      const room = snapshot.rooms.find((x) => x.id === id)
      if (room?.busy.length) continue
      spoke.current.delete(id)
      if (room) tell(who, 'done')
    }
  })
}
