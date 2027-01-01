import { useState } from 'react'
import {
  AlarmClock,
  AlarmClockOff,
  ArrowUp,
  Check,
  Clock,
  Ellipsis,
  MessageSquare,
  RotateCcw,
  Trash2
} from 'lucide-react'
import { itemLimits, sideOf } from '../../core/bots/item'
import type { Bot, BotItem, ItemCommand } from '../../shared/bots'
import type { Run, Snapshot } from '../../shared/model'
import { locale, tr } from '../i18n'
import { useBegun } from '../knowledge/kept'
import { Markdown } from '../sessions/markdown'
import { openMenu } from '../shell/menu'
import { toast } from '../shell/toast'
import { ago, StateMark } from '../sidebar/state'
import { soon } from './cause'
import { BotFace } from './face'
import { PutOff, usePutOff } from './putOff'

export type Show = (sid: number) => void
type Act = Extract<ItemCommand, { do: 'item' }>['act']
type Acts = {
  act: (act: Act, text?: string) => Promise<boolean>
  off: (until: number) => Promise<unknown>
}
type Props = {
  bot: Bot
  item: BotItem
  snapshot: Snapshot
  run: Run
  show: Show
  now: number
  /** Among the items of several bots, each says whose it is. */
  named?: boolean
}
/** What can be done with an item, and what happens to it then. */
function useAct({ item, bot, run, show }: Pick<Props, 'item' | 'bot' | 'run' | 'show'>) {
  const [busy, setBusy] = useState(false)
  return {
    busy,
    /** It leaves the page at once, so the way back is offered with the word that it did. */
    async off(until: number) {
      const step = (command: { act: 'off'; until: number } | { act: 'on' }) =>
        run('bots', { command: { do: 'item', item: item.id, ...command } })
      const before = item.until
      const done = await step({ act: 'off', until })
      if (done)
        toast(tr('offBack').replace('{time}', soon(until)), {
          kind: 'done',
          action: {
            label: tr('takeBack'),
            run: () => void step(before ? { act: 'off', until: before } : { act: 'on' })
          }
        })
      return !!done
    },
    async act(act: Act, text?: string) {
      setBusy(true)
      const done = await run('bots', { command: { do: 'item', item: item.id, act, ...(text && { text }) } })
      setBusy(false)
      if (done?.sid)
        toast(tr(act === 'go' ? 'itemBegun' : 'itemAnswered').replace('{name}', bot.name), {
          kind: 'info',
          action: { label: tr('openIt'), run: () => show(done.sid!) }
        })
      return !!done
    }
  }
}
const Whose = ({ bot }: { bot: Bot }) => (
  <span className="itemWhose">
    <BotFace bot={bot} size={18} />
    {bot.name}
  </span>
)
/** Something that waits for the person: the question, answers to choose from, and room for another one. */
export function NeedCard({ bot, item, run, show, now, named }: Props) {
  const { busy, act, off } = useAct({ item, bot, run, show })
  const [draft = '', setDraft] = useBegun('item' + item.id)
  async function answer(text: string) {
    if (!text.trim() || busy) return
    if (await act('answer', text)) setDraft(undefined)
  }
  return (
    <section className="itemCard" data-item={item.id} data-kind="needs" aria-label={item.title}>
      <header>
        {named && <Whose bot={bot} />}
        <b className="grow">{item.title}</b>
        <time>{ago(item.updated, now, locale)}</time>
        <PutOff {...{ item, off }} />
        <ItemMenu {...{ item, act, off, show }} />
      </header>
      {item.note && (
        <div className="itemNote">
          <Markdown text={item.note} />
        </div>
      )}
      <p className="itemQuestion">{item.question}</p>
      {item.choices.length > 0 && (
        <div className="itemChoices" role="group" aria-label={item.question}>
          {item.choices.map((x) => (
            <button key={x} disabled={busy} onClick={() => void answer(x)}>
              {x}
            </button>
          ))}
        </div>
      )}
      <form
        className="itemAnswer"
        onSubmit={(e) => {
          e.preventDefault()
          void answer(draft)
        }}
      >
        <textarea
          rows={1}
          data-id="itemAnswer"
          aria-label={tr('itemAnswer')}
          placeholder={tr(item.choices.length ? 'itemOther' : 'itemAnswer')}
          maxLength={itemLimits.request}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
            e.preventDefault()
            void answer(draft)
          }}
        />
        <button className="iconButton" title={tr('send')} disabled={!draft.trim() || busy}>
          <ArrowUp />
        </button>
      </form>
    </section>
  )
}
/** Something the bot would like to do. It says why, and shows on request what it would be asked. */
export function OfferCard({ bot, item, run, show, now, named }: Props) {
  const { busy, act, off } = useAct({ item, bot, run, show })
  const [text, setText] = useState<string>()
  return (
    <section className="itemCard" data-item={item.id} data-kind="offer" aria-label={item.title}>
      <header>
        {named && <Whose bot={bot} />}
        <b className="grow">{item.title}</b>
        <time>{ago(item.created, now, locale)}</time>
      </header>
      <p className="itemNote">{item.why}</p>
      {text !== undefined && (
        <textarea
          data-id="itemRequest"
          aria-label={tr('itemRequest')}
          rows={4}
          maxLength={itemLimits.request}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      )}
      <div className="row">
        <button className="primary" data-id="itemGo" disabled={busy} onClick={() => void act('go', text)}>
          {tr('itemGo')}
        </button>
        <button
          aria-expanded={text !== undefined}
          onClick={() => setText(text === undefined ? item.request : undefined)}
        >
          {tr('itemRequest')}
        </button>
        <span className="grow" />
        <PutOff {...{ item, off }} />
        <button className="quietButton" data-id="itemNo" disabled={busy} onClick={() => void act('gone')}>
          {tr('itemNo')}
        </button>
      </div>
    </section>
  )
}
/** One line for what goes on, is planned or is over. */
export function ItemRow({ bot, item, snapshot, run, show, now, named }: Props) {
  const { act, off } = useAct({ item, bot, run, show })
  const [open, setOpen] = useState(false)
  const working = !!item.sid && snapshot.running.includes(item.sid)
  const state = item.state === 'done' ? 'done' : working ? 'running' : undefined
  return (
    <li className="itemRow" data-item={item.id} data-state={sideOf(item)}>
      <div>
        <button
          className="itemMain"
          aria-expanded={item.note ? open : undefined}
          onClick={() => (item.note ? setOpen(!open) : item.sid && show(item.sid))}
        >
          {item.until ? (
            <AlarmClock className="itemMark" />
          ) : item.state === 'done' ? (
            <Check className="itemMark" />
          ) : item.state === 'later' ? (
            <Clock className="itemMark" />
          ) : (
            <StateMark state={state ?? 'new'} />
          )}
          <span className="clip">{item.title}</span>
          {!open && (item.note || (item.until && item.question)) && (
            <small className="clip">
              {(item.until && item.question ? item.question : item.note)
                .replace(/[#*_`>]/g, '')
                .split('\n')
                .find((x) => x.trim())}
            </small>
          )}
        </button>
        {named && <Whose bot={bot} />}
        <time>
          {item.until ? soon(item.until) : working ? tr('running') : ago(item.updated, now, locale)}
        </time>
        <ItemMenu {...{ item, act, off, show }} />
      </div>
      {open && item.note && (
        <div className="itemNote">
          <Markdown text={item.note} />
        </div>
      )}
    </li>
  )
}
function ItemMenu({ item, act, off, show }: { item: BotItem; show: Show } & Acts) {
  const { choose, dialog } = usePutOff(item, {
    off,
    ...(!item.offered && item.state !== 'later' && { someday: () => void act('later') })
  })
  return (
    <>
      <button
        className="iconButton"
        data-id="itemMenu"
        title={tr('actions')}
        onClick={(e) => {
          const button = e.currentTarget
          openMenu(e, [
            !!item.until && {
              id: 'itemOn',
              label: tr('offEnd'),
              icon: <AlarmClockOff />,
              run: () => void act('on')
            },
            !!item.sid &&
              !item.offered && {
                id: 'itemTalk',
                label: tr('itemTalk'),
                icon: <MessageSquare />,
                run: () => show(item.sid!)
              },
            item.state !== 'done' &&
              !item.offered && {
                id: 'itemDone',
                label: tr('itemDone'),
                icon: <Check />,
                run: () => void act('done')
              },
            item.state === 'done' && {
              id: 'itemAgain',
              label: tr('itemAgain'),
              icon: <RotateCcw />,
              run: () => void act('again')
            },
            item.state !== 'done' && {
              id: 'itemLater',
              label: tr(item.until ? 'offOther' : 'itemLater') + '…',
              icon: <AlarmClock />,
              run: () => choose(button)
            },
            '-',
            {
              id: 'itemGone',
              label: tr(item.offered ? 'itemNo' : 'itemGone'),
              icon: <Trash2 />,
              danger: true,
              run: () => void act('gone')
            }
          ])
        }}
      >
        <Ellipsis />
      </button>
      {dialog}
    </>
  )
}
