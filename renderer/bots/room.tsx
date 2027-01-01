import { useState } from 'react'
import {
  Check,
  ChevronDown,
  Ellipsis,
  MessageCircle,
  PanelLeftOpen,
  PanelRight,
  Search,
  Settings2,
  Trash2,
  UserRound,
  UsersRound,
  AtSign
} from 'lucide-react'
import { roomLimits, roomModes, type RoomMode } from '../../core/bots/room'
import type { Bot, Room } from '../../shared/bots'
import type { Run, Snapshot } from '../../shared/model'
import { tr } from '../i18n'
import { verify } from '../shell/controls'
import { openMenu, type MenuItem } from '../shell/menu'
import { Modal } from '../shell/modal'
import { keyLabel } from '../shell/tooltip'
import type { State } from '../sidebar/rows'
import { BotFace } from './face'

export const modes = {
  one: { label: 'roomOne', help: 'roomOneHelp', Icon: UserRound },
  all: { label: 'roomAll', help: 'roomAllHelp', Icon: UsersRound },
  called: { label: 'roomCalled', help: 'roomCalledHelp', Icon: AtSign }
} satisfies Record<RoomMode, { label: string; help: string; Icon: typeof AtSign }>
export const membersOf = (room: Room, snapshot: Pick<Snapshot, 'bots'>) =>
  room.bots.flatMap((id) => snapshot.bots.find((x) => x.id === id) ?? [])
/** Whether somebody in the room works, or waits for the person. */
export function roomState(room: Room, snapshot: Pick<Snapshot, 'bots' | 'waiting'>): State {
  const asks = snapshot.bots.some((b) =>
    b.chats.some((t) => t.from === room.id && snapshot.waiting.includes(t.id))
  )
  return asks ? 'waiting' : room.busy.length ? 'running' : room.unread ? 'unread' : room.last ? 'done' : 'new'
}
/** The faces of a room, close together. */
export function Faces({
  bots,
  size,
  most = 3,
  state
}: {
  bots: Bot[]
  size: number
  most?: number
  state?: State
}) {
  return (
    <span className="faces faceBox" data-many={Math.min(bots.length, most)} data-state={state}>
      {bots.slice(0, most).map((x) => (
        <BotFace key={x.id} bot={x} size={size} />
      ))}
      {state && ['waiting', 'running', 'unread'].includes(state) && <i className="faceState" />}
    </span>
  )
}
const change = (room: Room, run: Run, x: Partial<Pick<Room, 'title' | 'bots' | 'mode'>>) => {
  const { title, bots, mode } = { ...room, ...x }
  return run('bots', { command: { do: 'roomPut', sid: room.id, name: title, bots, mode } })
}
async function clearRoom(room: Room, run: Run) {
  if (
    await verify(
      tr('roomGoneAsk').replace('{name}', room.title),
      true,
      tr('roomGone'),
      tr('cancelChoice'),
      true
    )
  )
    await run('bots', { command: { do: 'roomGone', sid: room.id } })
}
/** What can be done with a room, wherever it is shown. */
export const roomMenu = (room: Room, run: Run, edit: () => void): (MenuItem | '-')[] => [
  { id: 'roomEdit', label: tr('roomEdit'), icon: <Settings2 />, run: edit },
  '-',
  {
    id: 'roomGone',
    label: tr('roomGone'),
    icon: <Trash2 />,
    danger: true,
    run: () => void clearRoom(room, run)
  }
]
/** Who answers when nobody is named. */
export function RoomModeButton({ room, run }: { room: Room; run: Run }) {
  const { Icon, label } = modes[room.mode]
  return (
    <button
      className="quietButton roomMode"
      data-id="roomMode"
      title={tr('roomMode')}
      aria-haspopup="menu"
      onClick={(e) =>
        openMenu(
          e,
          roomModes.map((key) => {
            const { Icon, label, help } = modes[key]
            return {
              id: 'mode-' + key,
              label: tr(label),
              detail: tr(help),
              icon: <Icon />,
              checked: room.mode === key || undefined,
              run: () => void change(room, run, { mode: key })
            }
          })
        )
      }
    >
      <Icon />
      <span>{tr(label)}</span>
      <ChevronDown />
    </button>
  )
}
/** Makes a room, or changes who is in it. */
export function RoomForm({
  snapshot,
  run,
  room,
  close,
  done
}: {
  snapshot: Snapshot
  run: Run
  room?: Room
  close: () => void
  done?: () => void
}) {
  const [name, setName] = useState(room?.title ?? '')
  const [bots, setBots] = useState<number[]>(
    room?.bots ?? (snapshot.bots.length === 2 ? snapshot.bots.map((x) => x.id) : [])
  )
  const [mode, setMode] = useState<RoomMode>(room?.mode ?? 'one')
  const [busy, setBusy] = useState(false)
  const chosen = bots.flatMap((id) => snapshot.bots.find((x) => x.id === id) ?? [])
  const enough = chosen.length >= 2
  // Without a name it is called after those who are in it.
  const called =
    name.trim() ||
    chosen
      .map((x) => x.name)
      .join(', ')
      .slice(0, roomLimits.name)
  async function save() {
    if (!enough || busy) return
    setBusy(true)
    const made = await run('bots', {
      command: { do: 'roomPut', sid: room?.id, name: called, bots: chosen.map((x) => x.id), mode }
    })
    setBusy(false)
    if (!made) return
    close()
    done?.()
  }
  return (
    <Modal title={tr(room ? 'roomEdit' : 'roomNew')} close={close} busy={busy} id="roomForm">
      <form
        className="dialogForm roomForm"
        onSubmit={(e) => {
          e.preventDefault()
          void save()
        }}
      >
        {!room && <p>{tr('roomNewHelp')}</p>}
        <label className="field">
          <span>{tr('botName')}</span>
          <input
            data-id="roomName"
            value={name}
            maxLength={roomLimits.name}
            placeholder={tr('roomNameExample')}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div className="field">
          <span id="roomMembers">
            {tr('roomMembers')}
            {!enough && <small>{tr('roomFew')}</small>}
          </span>
          <div className="roomPick" role="group" aria-labelledby="roomMembers">
            {snapshot.bots.map((x) => {
              const on = bots.includes(x.id)
              return (
                <button
                  type="button"
                  key={x.id}
                  data-member={x.id}
                  aria-pressed={on}
                  disabled={!on && bots.length >= roomLimits.bots}
                  onClick={() => setBots(on ? bots.filter((id) => id !== x.id) : [...bots, x.id])}
                >
                  <BotFace bot={x} size={30} />
                  <span className="grow">
                    <b className="clip">{x.name}</b>
                    {x.line && <small className="clip">{x.line}</small>}
                  </span>
                  <i className="roomTick">{on && <Check />}</i>
                </button>
              )
            })}
          </div>
        </div>
        <div className="field">
          <span id="roomWho">{tr('roomMode')}</span>
          <div className="roomWho" role="radiogroup" aria-labelledby="roomWho">
            {roomModes.map((key) => {
              const { Icon, label, help } = modes[key]
              return (
                <button
                  type="button"
                  role="radio"
                  key={key}
                  data-mode={key}
                  aria-checked={mode === key}
                  onClick={() => setMode(key)}
                >
                  <Icon />
                  <b>{tr(label)}</b>
                  <small>{tr(help)}</small>
                </button>
              )
            })}
          </div>
        </div>
        <div className="modalFoot">
          <span className="grow" />
          <button type="button" disabled={busy} onClick={close}>
            {tr('cancelChoice')}
          </button>
          <button
            type="submit"
            className="primary"
            data-id="saveRoom"
            data-busy={busy}
            disabled={!enough || busy}
          >
            {tr(room ? 'save' : 'botCreate')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
/** The top of a room: who is there, and what can be done with it. */
export function RoomHeader({
  room,
  snapshot,
  run,
  execute,
  open,
  edit,
  keys,
  collapsed,
  areaOpen
}: {
  room: Room
  snapshot: Snapshot
  run: Run
  execute: (key: string) => void
  /** Opens the conversation one always has with a bot. */
  open: (bot: number) => void
  edit: () => void
  keys: Record<string, string>
  collapsed: boolean
  areaOpen: boolean
}) {
  const bots = membersOf(room, snapshot)
  const state = roomState(room, snapshot)
  return (
    <header className="chatHeader botHeader">
      {collapsed && (
        <button
          className="iconButton"
          data-id="sidebar"
          data-keys={keyLabel(keys.sidebar)}
          title={tr('showSidebar')}
          onClick={() => execute('sidebar')}
        >
          <PanelLeftOpen />
        </button>
      )}
      <div className="chatTitle">
        <div className="botTitle">
          <strong className="clip">{room.title}</strong>
          <small className="clip" data-state={state}>
            {['waiting', 'running'].includes(state) ? tr(state) : tr(modes[room.mode].help)}
          </small>
        </div>
      </div>
      <div className="roomPeople">
        {bots.map((x) => (
          <button
            key={x.id}
            className="iconButton"
            data-bot={x.id}
            title={x.name + (x.line ? '\n' + x.line : '')}
            onClick={() => open(x.id)}
          >
            <BotFace
              bot={x}
              state={x.paused ? undefined : room.busy.includes(x.id) ? 'running' : undefined}
              size={26}
            />
          </button>
        ))}
      </div>
      <div className="chatTools">
        <button
          className="iconButton"
          data-id="roomSearch"
          data-keys={keyLabel(keys.search)}
          title={tr('searchChat')}
          onClick={() => execute('search')}
        >
          <Search />
        </button>
        <button
          className="iconButton"
          data-id="roomMenu"
          title={tr('actions')}
          onClick={(e) => openMenu(e, [...roomMenu(room, run, edit)])}
        >
          <Ellipsis />
        </button>
        <span className="toolGap" />
        <button
          className="iconButton"
          data-id="files"
          data-keys={keyLabel(keys.files)}
          title={tr('workArea')}
          aria-pressed={areaOpen}
          onClick={() => execute('area')}
        >
          <PanelRight />
        </button>
      </div>
    </header>
  )
}
/** The beginning of a room. */
export function RoomEmpty({ bots, pick }: { bots: Bot[]; pick: (text: string) => void }) {
  const all = '@' + tr('roomEveryone') + ' '
  return (
    <div className="intro botIntro roomIntro">
      <Faces bots={bots} size={60} most={5} />
      <h2>{tr('roomIntro')}</h2>
      <p>{bots.map((x) => x.name).join(' · ')}</p>
      <div className="introSamples">
        {['roomAsk1', 'roomAsk2', 'roomAsk3'].map((key) => (
          <button key={key} onClick={() => pick(all + tr(key))}>
            <MessageCircle />
            <span>{tr(key)}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
