import { useState } from 'react'
import {
  CalendarClock,
  ChevronRight,
  FileUp,
  ListTodo,
  MessagesSquare,
  Pause,
  Play,
  Plus,
  Settings2,
  SquarePen,
  Sun,
  Trash2
} from 'lucide-react'
import { sideOf } from '../../core/bots/item'
import { plainLine } from '../../core/text/markdown'
import type { Bot, Room } from '../../shared/bots'
import type { Run, Snapshot } from '../../shared/model'
import { locale, tr } from '../i18n'
import { verify } from '../shell/controls'
import { openMenu, type MenuItem } from '../shell/menu'
import { preferencesStore as storage } from '../shell/preferences'
import { toast } from '../shell/toast'
import { useNow } from '../shell/useNow'
import { threadState, worst, type State } from '../sidebar/rows'
import { ago, clock } from '../sidebar/state'
import { BotFace } from './face'
import { Faces, membersOf, modes, roomMenu, roomState } from './room'

export const stateOf = (bot: Bot, snapshot: Snapshot): State =>
  worst([
    ...bot.chats.filter((x) => !x.archived).map((x) => threadState(x, snapshot)),
    ...(asked(bot).length ? (['waiting'] as const) : [])
  ])
/** What it waits for the person with, besides the questions of its conversations. */
export const asked = (bot: Bot) => bot.items.filter((x) => sideOf(x) === 'needs')
/** What it suggests, and nobody answered yet. */
export const offered = (bot: Bot) => bot.items.filter((x) => sideOf(x) === 'offers')
export type BotTab = 'chat' | 'items' | 'routines' | 'about'
/** What can be done with a bot, wherever it is shown. */
export function botMenu(
  bot: Bot,
  run: Run,
  { open, own }: { open: (tab: BotTab) => void; own?: boolean }
): (MenuItem | false)[] {
  return [
    {
      id: 'botChat',
      label: tr('botChatNew'),
      icon: <SquarePen />,
      run: () => void run('bots', { command: { do: 'chat', id: bot.id } }).then((x) => x && open('chat'))
    },
    !own && { id: 'botItems', label: tr('botItems'), icon: <ListTodo />, run: () => open('items') },
    !own && {
      id: 'botRoutines',
      label: tr('botRoutines'),
      icon: <CalendarClock />,
      run: () => open('routines')
    },
    !own && { id: 'botAbout', label: tr('botAbout'), icon: <Settings2 />, run: () => open('about') },
    '-',
    {
      id: 'botPause',
      label: tr(bot.paused ? 'botResume' : 'botPause'),
      detail: bot.paused ? undefined : tr('botPauseHelp'),
      icon: bot.paused ? <Play /> : <Pause />,
      run: () => void run('bots', { command: { do: 'pause', id: bot.id, on: !bot.paused } })
    },
    { id: 'botGive', label: tr('botGive'), icon: <FileUp />, run: () => void giveBot(bot, run) },
    '-',
    {
      id: 'botRemove',
      label: tr('botRemove'),
      icon: <Trash2 />,
      danger: true,
      run: () => void removeBot(bot, run)
    }
  ]
}
/** Writes its role, its routines and its face into a file for somebody else. */
async function giveBot(bot: Bot, run: Run) {
  const done = await run('bots', { command: { do: 'give', id: bot.id } })
  if (done?.secret !== undefined) toast(tr('giveSecret').replace('{name}', done.secret), { kind: 'error' })
  else if (done?.given) toast(tr('giveDone'), { kind: 'done' })
}
async function removeBot(bot: Bot, run: Run) {
  if (
    await verify(
      tr('botRemoveAsk').replace('{name}', bot.name),
      true,
      tr('botRemove'),
      tr('cancelChoice'),
      true
    )
  )
    await run('bots', { command: { do: 'remove', id: bot.id } })
}
/** The bots, above the conversations. */
export function BotList({
  snapshot,
  run,
  query,
  open,
  create,
  openRoom,
  putRoom,
  today,
  current
}: {
  snapshot: Snapshot
  /** What the list beside it is filtered by. */
  query: string
  run: Run
  open: (bot: Bot, tab: BotTab) => void
  create: () => void
  openRoom: (sid: number) => void
  /** Makes a room, or changes one. */
  putRoom: (room?: Room) => void
  /** Shows what all of them need. */
  today: () => void
  /** Whether that is on screen. */
  current: boolean
}) {
  const { bots } = snapshot
  const words = query.trim().toLowerCase()
  const states = new Map(bots.map((x) => [x.id, stateOf(x, snapshot)]))
  const [quiet, hush] = useState(storage.getItem('botsResting') === 'hidden')
  // One that waits for the person, or that they look at, is never out of sight.
  const resting = bots.filter(
    (x) => x.paused && states.get(x.id) !== 'waiting' && (current || snapshot.t?.bot !== x.id)
  )
  const shown = words
    ? bots.filter((x) => (x.name + '\n' + x.line).toLowerCase().includes(words))
    : quiet
      ? bots.filter((x) => !resting.includes(x))
      : bots
  const rooms = words
    ? snapshot.rooms.filter((x) =>
        [x.title, ...membersOf(x, snapshot).map((b) => b.name)].join('\n').toLowerCase().includes(words)
      )
    : snapshot.rooms
  const [folded, fold] = useState(storage.getItem('botsFolded') === '1')
  const [dragged, drag] = useState(0)
  const [before, setBefore] = useState<number | null>()
  const now = useNow([...states.values()].includes('running') ? 1000 : 30000)
  const needy = bots.reduce(
    (n, x) =>
      n +
      asked(x).length +
      x.chats.filter((t) => !t.archived && threadState(t, snapshot) === 'waiting').length +
      offered(x).length +
      x.routines.filter((r) => r.offered).length,
    0
  )
  function put() {
    if (dragged && before !== undefined && before !== dragged)
      void run('bots', { command: { do: 'move', id: dragged, before } })
    drag(0)
    setBefore(undefined)
  }
  if (words && !shown.length && !rooms.length) return null
  return (
    <section className="bots" aria-label={tr('bots')}>
      <header>
        <button
          className="botsHead"
          aria-expanded={!folded || !!words}
          onClick={() => {
            storage.setItem('botsFolded', folded ? '' : '1')
            fold(!folded)
          }}
        >
          <ChevronRight className="chevron" />
          <span>{tr('bots')}</span>
          {folded && needy > 0 && (
            <b className="countBadge" key={needy}>
              {needy}
            </b>
          )}
        </button>
        {bots.length > 1 && (
          <button className="iconButton" data-id="newRoom" title={tr('roomNew')} onClick={() => putRoom()}>
            <MessagesSquare />
          </button>
        )}
        <button className="iconButton" data-id="newBot" title={tr('botNew')} onClick={create}>
          <Plus />
        </button>
      </header>
      {(!folded || !!words) && (
        <ul>
          {bots.length > 0 && !words && (
            <li className="todayLink">
              <button className="botRow" data-id="today" aria-current={current} onClick={today}>
                <Sun />
                <span className="grow">{tr('today')}</span>
                {needy > 0 && (
                  <b className="countBadge" key={needy}>
                    {needy}
                  </b>
                )}
              </button>
            </li>
          )}
          {shown.map((bot) => {
            const state = states.get(bot.id)!
            const live = bot.chats.find((x) => x.since)
            const latest = bot.chats.reduce((max, x) => Math.max(max, x.last ? x.updated : 0), 0)
            const line = bot.chats.find((x) => x.last)?.line
            const said = bot.paused
              ? tr('botPaused')
              : state === 'waiting' && asked(bot).length
                ? asked(bot)[0].question
                : state === 'waiting' || state === 'running' || state === 'failed'
                  ? tr(state)
                  : line
                    ? plainLine(line)
                    : bot.line || tr('botFreshLine')
            return (
              <li
                key={bot.id}
                draggable={!words}
                data-bot={bot.id}
                data-before={dragged > 0 && before === bot.id}
                onDragStart={(e) => {
                  e.dataTransfer.effectAllowed = 'move'
                  drag(bot.id)
                }}
                onDragEnd={() => {
                  drag(0)
                  setBefore(undefined)
                }}
                onDragOver={(e) => {
                  if (!dragged) return
                  e.preventDefault()
                  const box = e.currentTarget.getBoundingClientRect()
                  const next = shown[shown.indexOf(bot) + 1]?.id ?? null
                  setBefore(e.clientY < box.top + box.height / 2 ? bot.id : next)
                }}
                onDrop={(e) => {
                  e.preventDefault()
                  put()
                }}
              >
                <button
                  className="botRow"
                  aria-current={!current && snapshot.t?.bot === bot.id}
                  onClick={() => open(bot, 'chat')}
                  onContextMenu={(e) => openMenu(e, botMenu(bot, run, { open: (tab) => open(bot, tab) }))}
                >
                  <BotFace bot={bot} state={state} size={30} />
                  <span className="rowText">
                    <span className="rowTitle">
                      <span className="grow clip">{bot.name}</span>
                      {live?.since ? (
                        <time>{clock(now - live.since)}</time>
                      ) : (
                        latest > 0 && <time>{ago(latest, now, locale)}</time>
                      )}
                    </span>
                    <span className="rowLine" data-state={bot.paused ? 'paused' : state}>
                      <span className="clip">{said}</span>
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
          {!bots.length && (
            <li>
              <button className="botRow botNone" data-id="firstBot" onClick={create}>
                <span className="faceBlank">
                  <Plus />
                </span>
                <span className="rowText">
                  <span className="rowTitle">{tr('botFirst')}</span>
                  <span className="rowLine">
                    <span className="clip">{tr('botFirstHelp')}</span>
                  </span>
                </span>
              </button>
            </li>
          )}
          {dragged > 0 && before === null && <li className="botEnd" data-before="true" />}
          {!words && resting.length > 0 && (
            <li>
              <button
                className="restRow"
                data-id="restingBots"
                aria-expanded={!quiet}
                title={tr(quiet ? 'botsShow' : 'botsHide')}
                onClick={() => {
                  storage.setItem('botsResting', quiet ? '' : 'hidden')
                  hush(!quiet)
                }}
              >
                <ChevronRight className="chevron" />
                <span>{tr('botsHidden').replace('{n}', String(resting.length))}</span>
                {!quiet && <small className="clip">{tr('botsHide')}</small>}
              </button>
            </li>
          )}
          {rooms.map((room) => {
            const state = roomState(room, snapshot)
            const members = membersOf(room, snapshot)
            const busy = members.filter((x) => room.busy.includes(x.id))
            const line =
              state === 'waiting'
                ? tr('waiting')
                : busy.length
                  ? busy.map((x) => x.name).join(', ') + ': ' + tr('running')
                  : room.line
                    ? plainLine(room.line)
                    : tr(modes[room.mode].help)
            return (
              <li key={'room' + room.id} data-room={room.id}>
                <button
                  className="botRow"
                  aria-current={!current && snapshot.t?.id === room.id}
                  onClick={() => openRoom(room.id)}
                  onContextMenu={(e) =>
                    openMenu(
                      e,
                      roomMenu(room, run, () => putRoom(room))
                    )
                  }
                >
                  <Faces bots={members} size={20} state={state} />
                  <span className="rowText">
                    <span className="rowTitle">
                      <span className="grow clip">{room.title}</span>
                      {!!room.last && <time>{ago(room.updated, now, locale)}</time>}
                    </span>
                    <span className="rowLine" data-state={state}>
                      <span className="clip">{line}</span>
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
