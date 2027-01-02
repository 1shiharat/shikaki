import { useEffect, useState } from 'react'
import { AlarmClock, Check, MessageSquare, RotateCcw } from 'lucide-react'
import { priority, synopsis } from '../../core/inbox/rooms'
import type { Service } from '../../shared/integrations/catalog'
import type { Entry } from '../../shared/integrations/inbox'
import type { Request } from '../../shared/ipc'
import type { Inbox as Data } from '../../shared/integrations/inbox'
import { locale, tr } from '../i18n'
import { openMenu } from '../shell/menu'
import { preferencesStore } from '../shell/preferences'
import { ProviderMark } from '../shell/providerMark'
import { ago } from '../sidebar/state'

/** Where letters come from: a service, or the tools of a server, which only read. */
export type Source = {
  id: string
  revision?: string
  organization?: string
  config: { name: string; service: Service | 'mcp'; allowWrite: boolean }
}
export type Command = Request<'inbox'>['command']
export type Apply = (command: Command) => Promise<Data | undefined>
export const keyOf = (entry: Entry) => entry.account + ':' + entry.id
export const refOf = (entry: Entry) => ({ account: entry.account, id: entry.id })
/** The name alone. The address behind it stays in the tip. */
export const senderName = (sender: string) =>
  sender
    .replace(/\s*<[^<>]*>\s*$/u, '')
    .replace(/^"|"$/g, '')
    .trim() || sender
export const stageLabel = (value: string) =>
  tr(value === 'readonly' ? 'readLater' : value === 'reviewing' ? 'pendingReview' : value)

const minute = 60000
/** Moments people actually put things off to, in their own time zone. */
function moments(now: number) {
  const at = (days: number) => {
    const day = new Date(now)
    day.setDate(day.getDate() + days)
    day.setHours(9, 0, 0, 0)
    return day.getTime()
  }
  const monday = (8 - new Date(now).getDay()) % 7 || 7
  return [
    { label: 'inAnHour', at: now + 60 * minute },
    { label: 'thisEvening', at: new Date(now).setHours(18, 0, 0, 0) },
    { label: 'tomorrowMorning', at: at(1) },
    { label: 'nextMonday', at: at(monday) }
  ].filter((x) => x.at > now + 30 * minute)
}
export function snoozeMenu(source: React.MouseEvent | Element, choose: (at: number) => void) {
  const now = Date.now()
  openMenu(
    source,
    moments(now).map((x) => ({
      label: tr(x.label),
      id: x.label,
      icon: <AlarmClock />,
      hint: new Date(x.at).toLocaleString(locale, {
        ...(x.label === 'nextMonday' ? { month: 'numeric', day: 'numeric' } : { weekday: 'short' }),
        hour: 'numeric',
        minute: '2-digit'
      }),
      run: () => choose(x.at)
    }))
  )
}
/** Reads the linked services now, and again every five minutes while the page is open. */
export function useSync(accounts: Source[], show: (data: Data) => void) {
  const [busy, wait] = useState(false)
  const [failed, setFailed] = useState<Source[]>([])
  const [poll, setPoll] = useState(() => preferencesStore.getItem('poll') !== 'off')
  // Tools are read by the app itself, each as often as it was told to.
  const services = accounts.filter((x) => x.config.service !== 'mcp')
  const ids = services.map((x) => x.id + x.revision).join()
  async function refresh(asked = accounts) {
    if (busy || !asked.length) return
    wait(true)
    const missed: Source[] = []
    // One at a time. A service that fails must not hide what the others brought.
    for (const account of asked)
      try {
        show(await window.shikaki.call('inbox', { command: { action: 'refresh', account: account.id } }))
      } catch {
        missed.push(account)
      }
    setFailed(missed)
    wait(false)
  }
  useEffect(() => {
    if (!poll || !ids) return
    void refresh(services)
    const timer = setInterval(() => {
      if (!document.hidden) void refresh(services)
    }, 5 * minute)
    return () => clearInterval(timer)
  }, [ids, poll])
  return {
    busy,
    failed,
    poll,
    refresh: () => void refresh(),
    setPoll: (on: boolean) => {
      preferencesStore.setItem('poll', on ? 'on' : 'off')
      setPoll(on)
    }
  }
}
export function QueueRow({
  entry,
  account,
  active,
  leaving,
  now,
  count,
  linked,
  choose,
  finish,
  reopen,
  snooze
}: {
  entry: Entry
  account?: Source
  active: boolean
  leaving: boolean
  now: number
  count: number
  linked?: string
  choose: () => void
  finish: () => void
  reopen: () => void
  snooze: (at: number) => void
}) {
  const stage = priority(entry, entry.preference, now)
  const unread = !entry.preference.read && entry.unread
  const later = entry.preference.snooze > now
  const done = stage === 'done'
  return (
    <div
      className="rowBox session mailRow"
      data-active={active}
      data-leaving={leaving}
      data-unread={unread}
      data-room={entry.room}
    >
      <button className="rowMain thread" aria-current={active || undefined} onClick={choose}>
        <span className="mailMark">
          <ProviderMark name={account?.config.service || 'mail'} />
          {unread && <i role="img" aria-label={tr('unread')} />}
        </span>
        <span className="rowText">
          <span className="rowTitle">
            <span className="clip grow">
              {senderName(entry.sender)}
              {count > 1 && <small> {count}</small>}
            </span>
            <time>{ago(entry.at, now, locale)}</time>
          </span>
          <span className="mailSubject clip">{entry.preference.topic || entry.subject}</span>
          <span className="rowLine">
            {['due', 'reviewing', 'running'].includes(stage) && (
              <em data-stage={stage}>{stageLabel(stage)}</em>
            )}
            {linked && <MessageSquare aria-label={linked} />}
            <span className="clip">{synopsis(entry).quote}</span>
          </span>
        </span>
      </button>
      <span className="rowActions">
        {done || later ? (
          <button className="iconButton" title={tr('putBack')} onClick={reopen}>
            <RotateCcw />
          </button>
        ) : (
          <>
            <button
              className="iconButton"
              title={tr('later')}
              aria-haspopup="menu"
              onClick={(e) => snoozeMenu(e, snooze)}
            >
              <AlarmClock />
            </button>
            <button className="iconButton" data-id="finishRow" title={tr('markDone')} onClick={finish}>
              <Check />
            </button>
          </>
        )}
      </span>
      {leaving && (
        <span className="mailStamp" aria-hidden="true">
          <Check />
        </span>
      )}
    </div>
  )
}
