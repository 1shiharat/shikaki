import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowUpRight,
  Check,
  ChevronRight,
  Copy,
  CornerDownRight,
  MessageSquareReply,
  Square
} from 'lucide-react'
import type { Handed, HandoffState, Received } from '../../core/bots/handoff'
import type { ChatMessage, Run, Snapshot } from '../../shared/model'
import { locale, tr } from '../i18n'
import { Markdown } from '../sessions/markdown'
import { useNow } from '../shell/useNow'
import { ago, clock } from '../sidebar/state'
import { plainly } from './ai'
import { BotFace, DrawnFace } from './face'

type Props = {
  m: ChatMessage
  snapshot: Pick<Snapshot, 'bots' | 'handoffs' | 'waiting'>
  run: Run
  open: (sid: number) => void
  showFile?: (path: string) => void
}
const labels: Partial<Record<HandoffState, string>> = {
  waiting: 'handWaiting',
  working: 'running',
  failed: 'failed',
  interrupted: 'interrupted',
  gone: 'handGone'
}
/** A request to a bot in the middle of another conversation, and below it what the bot says. */
export function HandoffCard({ m, snapshot, run, open, showFile }: Props) {
  const x = JSON.parse(m.body) as Handed
  const hand = snapshot.handoffs.find((h) => h.id === x.id)
  const bot = snapshot.bots.find((b) => b.id === x.bot)
  const work = bot?.chats.find((t) => t.id === hand?.work)
  const state = x.state ?? hand?.state ?? 'gone'
  const asks = state === 'working' && !!work && snapshot.waiting.includes(work.id)
  const now = useNow(1000, state === 'working')
  const rests = state === 'waiting' && bot?.paused
  const label = asks ? 'waiting' : rests ? 'handRests' : labels[state]
  const name = bot?.name ?? x.name
  if (x.room && (x.silent || ['waiting', 'gone'].includes(state)))
    return (
      <p
        className="roomQuiet"
        data-handoff={x.id}
        data-state={x.silent ? 'silent' : state}
        data-message={m.id}
      >
        {bot ? <BotFace bot={bot} size={20} /> : <DrawnFace hue="moss" seed={x.bot} size={20} />}
        <b className="clip">{name}</b>
        <span>{tr(x.silent ? 'roomNothing' : (label ?? 'handWaiting'))}</span>
      </p>
    )
  return (
    <section
      className="handoff"
      data-handoff={x.id}
      data-state={asks ? 'asks' : state}
      data-by={x.by}
      data-room={x.room}
      data-message={x.room && m.id}
    >
      {!x.room && (
        <div className="handAsk" data-message={m.id}>
          <small>
            <CornerDownRight />
            {tr(x.by ? 'handedOn' : 'handed').replace('{name}', name)}
          </small>
          <Folding text={x.body}>
            <div className="userText">{x.body}</div>
          </Folding>
        </div>
      )}
      <div className="handBack" role="group" aria-label={name}>
        <header>
          <span className="handFace">
            {bot ? <BotFace bot={bot} size={26} /> : <DrawnFace hue="moss" seed={x.bot} size={26} />}
          </span>
          <b className="clip">{name}</b>
          {x.room && x.by && <small className="clip">{tr('roomCalledBy').replace('{name}', x.by)}</small>}
          {label && (
            <span className="handState" role="status" key={label}>
              {tr(label)}
            </span>
          )}
          {state === 'working' && work?.since && !asks && (
            <time className="tabular">{clock(now - work.since)}</time>
          )}
          {state === 'answered' && work && <time>{ago(work.updated, now, locale)}</time>}
          <span className="grow" />
          {state === 'working' && work && (
            <button
              className="iconButton"
              data-id="handStop"
              title={tr('stop')}
              onClick={() => void run('stop', { sid: work.id })}
            >
              <Square />
            </button>
          )}
          {x.answer && state === 'answered' && <CopyAnswer text={x.answer} />}
          {work && (
            <button
              className={asks ? 'primary' : 'iconButton'}
              data-id="handOpen"
              title={asks ? undefined : tr('itemTalk')}
              onClick={() => open(work.id)}
            >
              {asks ? tr('handAnswer') : <ArrowUpRight />}
            </button>
          )}
        </header>
        {x.answer && (
          <Folding text={x.answer} most={x.room ? 520 : 340}>
            {state === 'answered' ? (
              <Markdown text={x.answer} showFile={showFile} />
            ) : (
              <p className="handTrouble">
                {plainly(x.answer)
                  ?.replaceAll('{name}', () => name)
                  .replaceAll('{by}', () => x.by ?? '') ?? x.answer}
              </p>
            )}
          </Folding>
        )}
      </div>
    </section>
  )
}
/** Long text begins folded, so that a conversation stays easy to follow. */
function Folding({ text, most = 180, children }: { text: string; most?: number; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [long, setLong] = useState(false)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => setLong(box.current!.scrollHeight > most + 60), [text, most])
  return (
    <>
      <div
        className="folding"
        ref={box}
        data-folded={long && !open}
        style={long && !open ? { maxHeight: most } : undefined}
      >
        {children}
      </div>
      {long && (
        <button className="quietButton" aria-expanded={open} onClick={() => setOpen(!open)}>
          {tr(open ? 'showLess' : 'expand')}
        </button>
      )}
    </>
  )
}
function CopyAnswer({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      className="iconButton"
      title={tr(done ? 'copied' : 'copy')}
      data-done={done}
      onClick={async () => {
        await window.shikaki.call('copy', { code: text })
        setDone(true)
        setTimeout(() => setDone(false), 1600)
      }}
    >
      {done ? <Check /> : <Copy />}
    </button>
  )
}
/** Where a request came from, or whose answer arrived. Everything the bot was told is a click away. */
export function HandedLine({ m, open }: { m: ChatMessage; open?: (sid: number) => void }) {
  const x = JSON.parse(m.body) as Received
  const [shown, show] = useState(false)
  const back = x.kind === 'back'
  const label = back
    ? tr('handAnswered').replace('{name}', x.name)
    : x.name
      ? tr('handFromBot').replace('{name}', x.name)
      : tr('handFrom').replace('{title}', x.title || tr('new'))
  return (
    <div className="causeLine" data-event={x.kind}>
      <button aria-expanded={shown} onClick={() => show(!shown)}>
        {back ? <MessageSquareReply /> : <CornerDownRight />}
        <b className="clip">{label}</b>
        {back && <span className="clip">{x.text.split('\n')[0]}</span>}
        <ChevronRight className="chevron" />
      </button>
      {shown && (
        <div className="causeTold">
          {back ? (
            <>
              <p>{x.body}</p>
              <blockquote>
                <Markdown text={x.text} />
              </blockquote>
            </>
          ) : (
            <>
              <small>{tr('handTold')}</small>
              <pre>{x.text}</pre>
            </>
          )}
          {open && (
            <button className="quietButton" data-id="handSource" onClick={() => open(x.sid)}>
              <ArrowUpRight />
              {tr('itemTalk')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
