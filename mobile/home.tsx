import { useDeferredValue, useMemo, useState } from 'react'
import { MessagesSquare, Pin, Search, SquarePen, X } from 'lucide-react'
import { plainLine } from '../core/text/markdown'
import type { PhoneBot, PhoneList, PhoneTalk } from '../shared/phone'
import { locale, providerName, tr } from '../renderer/i18n'
import { BotFace } from '../renderer/bots/face'
import { ProviderMark } from '../renderer/shell/providerMark'
import { useNow } from '../renderer/shell/useNow'
import { folderName, threadState, worst, type State } from '../renderer/sidebar/rows'
import { ago, clock, StateMark } from '../renderer/sidebar/state'
import { groupsOf } from './groups'

type Props = { list: PhoneList; chosen?: number; open: (sid: number) => void; start: () => void }
export function Home({ list, chosen, open, start }: Props) {
  const [query, setQuery] = useState('')
  const asked = useDeferredValue(query)
  const now = useNow(list.running.length ? 1000 : 30000)
  const minute = Math.floor(now / 60000)
  const groups = useMemo(() => groupsOf(list, asked, minute * 60000), [list, asked, minute])
  const bots = new Map(list.bots.map((b) => [b.id, b]))
  const folders = new Map(list.projects.map((p) => [p.id, folderName(p.root)]))
  return (
    <main className="phoneHome">
      <header className="phoneTop">
        <h1>Shikaki</h1>
        <button className="phoneNew" data-id="new" aria-label={tr('new')} onClick={start}>
          <SquarePen />
        </button>
      </header>
      <div className="phoneScroll">
        <label className="phoneSearch">
          <Search />
          <input
            type="search"
            enterKeyHint="search"
            aria-label={tr('search')}
            placeholder={tr('search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button className="iconButton" aria-label={tr('close')} onClick={() => setQuery('')}>
              <X />
            </button>
          )}
        </label>
        {!query && list.bots.length > 0 && (
          <nav className="phoneCrew" aria-label={tr('bots')}>
            {list.bots.map((bot) => (
              <button key={bot.id} data-bot={bot.id} onClick={() => open(bot.home)}>
                <BotFace bot={bot} state={stateOf(bot, list)} size={52} />
                <span className="clip">{bot.name}</span>
              </button>
            ))}
          </nav>
        )}
        {groups.map(({ label, talks }) => (
          <section key={label} data-group={label}>
            <h2>
              {tr(label)}
              <small className="tabular">{talks.length}</small>
            </h2>
            {talks.map((t) => (
              <Row
                key={t.id}
                {...{ t, now }}
                state={threadState(t, list)}
                bot={t.bot ? bots.get(t.bot) : undefined}
                folder={folders.get(t.project) ?? ''}
                chosen={t.id === chosen}
                open={() => open(t.id)}
              />
            ))}
          </section>
        ))}
        {!groups.length && (
          <div className="phoneEmpty">
            <MessagesSquare />
            <p>{tr(query ? 'empty' : 'phoneEmpty')}</p>
            {!query && (
              <button className="primary" onClick={start}>
                {tr('new')}
              </button>
            )}
          </div>
        )}
      </div>
    </main>
  )
}
const stateOf = (bot: PhoneBot, list: PhoneList): State =>
  worst(list.talks.filter((t) => t.bot === bot.id).map((t) => threadState(t, list)))

function Row({
  t,
  state,
  bot,
  folder,
  chosen,
  now,
  open
}: {
  t: PhoneTalk
  state: State
  bot?: PhoneBot
  folder: string
  chosen: boolean
  now: number
  open: () => void
}) {
  const title = t.title || bot?.name || tr('new')
  return (
    <button
      className="phoneRow"
      data-sid={t.id}
      data-state={state}
      aria-current={chosen || undefined}
      onClick={open}
    >
      <span className="phoneMark">
        {bot ? <BotFace bot={bot} size={38} /> : <ProviderMark name={t.provider} />}
        {!['done', 'new'].includes(state) && <StateMark state={state} />}
      </span>
      <span className="phoneSaid">
        <b className="clip">{title}</b>
        <span className="clip">{state === 'waiting' ? tr('waiting') : plainLine(t.line ?? '')}</span>
        <small className="clip">
          {!!t.pinned && <Pin />}
          {folder} · {bot && bot.name !== title ? bot.name : providerName(t.provider)}
        </small>
      </span>
      <time className="tabular">
        {state === 'running' && t.since ? clock(now - t.since) : ago(t.updated, now, locale)}
      </time>
    </button>
  )
}
