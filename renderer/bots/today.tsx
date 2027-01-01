import { useEffect, useRef } from 'react'
import { PanelLeftOpen, Square, Sun } from 'lucide-react'
import type { Bot } from '../../shared/bots'
import type { Run, Snapshot } from '../../shared/model'
import { locale, tr } from '../i18n'
import { plainLine } from '../../core/text/markdown'
import { useNow } from '../shell/useNow'
import { keyLabel } from '../shell/tooltip'
import { threadState } from '../sidebar/rows'
import { ago, clock, StateMark } from '../sidebar/state'
import { BotFace } from './face'
import { sideOf } from '../../core/bots/item'
import { ItemRow, NeedCard, OfferCard, type Show } from './itemCard'
import { Section } from './items'
import type { BotTab } from './list'

const recent = 3 * 86_400_000
/** What all bots need, suggest, do and have done, on one page. */
export function Today({
  snapshot,
  run,
  show,
  open,
  collapsed,
  sidebarKey,
  showSidebar
}: {
  snapshot: Snapshot
  run: Run
  show: Show
  open: (bot: Bot, tab: BotTab) => void
  collapsed: boolean
  sidebarKey: string
  showSidebar: () => void
}) {
  const page = useRef<HTMLDivElement>(null)
  useEffect(() => page.current?.focus(), [])
  const { bots } = snapshot
  const chats = bots.flatMap((bot) =>
    bot.chats.filter((x) => !x.archived).map((chat) => ({ bot, chat, state: threadState(chat, snapshot) }))
  )
  const asking = chats.filter((x) => x.state === 'waiting')
  const working = chats.filter((x) => x.state === 'running')
  const now = useNow(working.length ? 1000 : 30000)
  const items = bots.flatMap((bot) => bot.items.map((item) => ({ bot, item })))
  const needs = items.filter((x) => sideOf(x.item) === 'needs')
  const offers = items.filter((x) => sideOf(x.item) === 'offers')
  const routines = bots.flatMap((bot) => bot.routines.map((routine) => ({ bot, routine })))
  const suggested = routines.filter((x) => x.routine.offered)
  const over = items.filter(
    (x) => !x.item.offered && x.item.state === 'done' && x.item.updated > Date.now() - recent
  )
  // Only what had something to say.
  const told = routines.filter(
    ({ routine: { last } }) =>
      last?.state === 'done' && last.role === 'assistant' && last.at > Date.now() - recent
  )
  const shared = { snapshot, run, show, now, named: true }
  const quiet = !asking.length && !needs.length && !offers.length && !suggested.length
  const hour = new Date(now).getHours()
  return (
    <>
      <header className="chatHeader">
        {collapsed && (
          <button
            className="iconButton"
            data-id="sidebar"
            data-keys={keyLabel(sidebarKey)}
            title={tr('showSidebar')}
            onClick={showSidebar}
          >
            <PanelLeftOpen />
          </button>
        )}
        <div className="chatTitle">
          <Sun className="todaySun" />
          <strong className="clip">{tr('today')}</strong>
          <small className="clip">
            {new Date(now).toLocaleDateString(locale, { month: 'long', day: 'numeric', weekday: 'long' })}
          </small>
        </div>
      </header>
      <div
        className="place botItems"
        ref={page}
        tabIndex={-1}
        role="region"
        aria-label={tr('today')}
        data-id="todayPage"
      >
        <div className="routinePage">
          {quiet && (
            <div className="todayQuiet">
              <span>
                {bots.slice(0, 5).map((x) => (
                  <BotFace key={x.id} bot={x} size={34} />
                ))}
              </span>
              <h2>{tr(hour < 11 ? 'todayMorning' : hour < 18 ? 'todayDay' : 'todayEvening')}</h2>
              <p>{tr('todayQuiet')}</p>
            </div>
          )}
          {asking.length + needs.length > 0 && (
            <Section id="needs" title={tr('itemsNeeds')} count={asking.length + needs.length}>
              {asking.map(({ bot, chat }) => (
                <button
                  className="todayTalk"
                  key={chat.id}
                  data-state="waiting"
                  onClick={() => show(chat.id)}
                >
                  <BotFace bot={bot} state="waiting" size={26} />
                  <span>
                    <b className="clip">{bot.name}</b>
                    <small className="clip">
                      {tr('waiting')} · {chat.title || tr('new')}
                    </small>
                  </span>
                </button>
              ))}
              {needs.map(({ bot, item }) => (
                <NeedCard key={item.id} {...{ bot, item }} {...shared} />
              ))}
            </Section>
          )}
          {offers.length + suggested.length > 0 && (
            <Section id="offers" title={tr('itemsOffers')} count={offers.length + suggested.length}>
              {offers.map(({ bot, item }) => (
                <OfferCard key={item.id} {...{ bot, item }} {...shared} />
              ))}
              {suggested.map(({ bot, routine }) => (
                <button className="todayTalk" key={routine.id} onClick={() => open(bot, 'routines')}>
                  <BotFace bot={bot} size={26} />
                  <span>
                    <b className="clip">{routine.name}</b>
                    <small className="clip">{tr('routineOffer').replace('{name}', bot.name)}</small>
                  </span>
                </button>
              ))}
            </Section>
          )}
          {working.length > 0 && (
            <Section id="working" title={tr('todayWorking')} count={working.length}>
              {working.map(({ bot, chat }) => (
                <div className="todayTalk" key={chat.id} data-state="running">
                  <button onClick={() => show(chat.id)}>
                    <BotFace bot={bot} state="running" size={26} />
                    <span>
                      <b className="clip">{bot.name}</b>
                      <small className="clip">{chat.title || tr('new')}</small>
                    </span>
                    {chat.since && <time className="tabular">{clock(now - chat.since)}</time>}
                  </button>
                  <button
                    className="iconButton"
                    title={tr('stop')}
                    onClick={() => void run('stop', { sid: chat.id })}
                  >
                    <Square />
                  </button>
                </div>
              ))}
            </Section>
          )}
          {over.length + told.length > 0 && (
            <Section id="over" title={tr('todayOver')} count={over.length + told.length}>
              <ul className="itemList">
                {over.map(({ bot, item }) => (
                  <ItemRow key={item.id} {...{ bot, item }} {...shared} />
                ))}
                {told.map(({ bot, routine }) => (
                  <li className="itemRow" key={'routine' + routine.id}>
                    <div>
                      <button className="itemMain" onClick={() => show(routine.sid)}>
                        <StateMark state="done" />
                        <span className="clip">{routine.name}</span>
                        <small className="clip">{plainLine(routine.last!.said)}</small>
                      </button>
                      <span className="itemWhose">
                        <BotFace bot={bot} size={18} />
                        {bot.name}
                      </span>
                      <time>{ago(routine.last!.at, now, locale)}</time>
                    </div>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      </div>
    </>
  )
}
