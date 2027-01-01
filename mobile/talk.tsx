import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  CirclePause,
  CornerDownRight,
  FolderLock,
  ListPlus,
  MessageSquareOff,
  SquareTerminal,
  X,
  Zap
} from 'lucide-react'
import type { PhoneBot, PhoneChat, PhoneList } from '../shared/phone'
import { providerName, tr } from '../renderer/i18n'
import { BotFace } from '../renderer/bots/face'
import { Live } from '../renderer/conversation/live'
import { currentStep } from '../renderer/conversation/steps'
import { Transcript } from '../renderer/conversation/transcript'
import { useHistory } from '../renderer/conversation/useHistory'
import { accessLook } from '../renderer/sessions/access'
import { useFollow } from '../renderer/sessions/follow'
import { Question } from '../renderer/sessions/question'
import { folderName } from '../renderer/sidebar/rows'
import { ask, near } from './bridge'
import { run, sayWhy } from './say'
import type { Held } from './take'

type Props = {
  sid: number
  list: PhoneList
  held?: Held
  /** Whether the computer answers. */
  on: boolean
  wide: boolean
  open: (sid: number) => void
  back: () => void
}
export function Talk(props: Props) {
  const { sid, list, held, back, wide } = props
  const summary = list.talks.find((t) => t.id === sid)
  const bot = list.bots.find((b) => b.id === summary?.bot)
  const chat = held?.chat
  const root = chat?.root ?? list.projects.find((p) => p.id === summary?.project)?.root ?? ''
  const look = chat && accessLook(chat.access, chat.provider)
  const others = list.waiting.filter((x) => x !== sid).length
  return (
    <main className="phoneTalk">
      <header className="phoneTop">
        {!wide && (
          <button className="phoneBack" data-id="back" aria-label={tr('back')} onClick={back}>
            <ChevronLeft />
            {others > 0 && (
              <span className="countBadge" title={tr('needed')}>
                {others}
              </span>
            )}
          </button>
        )}
        {bot && <BotFace bot={bot} size={32} />}
        <div className="phoneTitle">
          <h1 className="clip">{chat?.title || summary?.title || bot?.name || tr('new')}</h1>
          {chat && look && (
            <small className="clip" data-access={chat.access}>
              {folderName(root)} · {providerName(chat.provider)} · {tr(look.label)}
            </small>
          )}
        </div>
      </header>
      {!held ? (
        <div className="phoneWait">
          <i className="spinner" />
        </div>
      ) : chat ? (
        <Body {...props} chat={chat} held={held} bot={bot} since={summary?.since} />
      ) : (
        <div className="phoneEmpty">
          <MessageSquareOff />
          <p>{tr('phoneAway')}</p>
          <button onClick={back}>{tr('back')}</button>
        </div>
      )}
    </main>
  )
}
export function Body({
  sid,
  list,
  held,
  chat,
  bot,
  since,
  on,
  open
}: Props & { held: Held; chat: PhoneChat; bot?: PhoneBot; since?: number }) {
  const log = useRef<HTMLDivElement>(null)
  const older = useHistory(sid, held.messages, run)
  const { messages, more } = older
  const { away, toEnd } = useFollow(log, sid)
  const { busy, question } = chat
  const crew = useMemo(
    () => ({
      // The card of a request needs little of a bot: who it is, and the conversation where it works.
      bots: list.bots.map((b) => ({ ...b, chats: list.talks.filter((t) => t.bot === b.id) })),
      handoffs: chat.handoffs,
      waiting: list.waiting
    }),
    [list, chat.handoffs]
  ) as unknown as React.ComponentProps<typeof Transcript>['crew']
  // The line one reads stays where it is while earlier ones appear above it.
  const anchor = useRef<{ height: number; top: number }>(undefined)
  useLayoutEffect(() => {
    const box = log.current
    if (!box || !anchor.current) return
    box.scrollTop = anchor.current.top + box.scrollHeight - anchor.current.height
    anchor.current = undefined
  }, [messages[0]?.id])
  const top = useRef<HTMLDivElement>(null)
  const loadMore = useRef(more)
  loadMore.current = more
  useEffect(() => {
    if (!top.current || !more) return
    const watch = new IntersectionObserver(
      ([entry]) => {
        const box = log.current
        if (!entry.isIntersecting || !box || box.scrollHeight < box.clientHeight + 400) return
        anchor.current = { height: box.scrollHeight, top: box.scrollTop }
        void loadMore.current?.().then((came) => {
          if (!came) anchor.current = undefined
        })
      },
      { root: log.current, rootMargin: '300px 0px 0px' }
    )
    watch.observe(top.current)
    return () => watch.disconnect()
  }, [!more])
  const lastSent = messages.findLast((m) => m.role === 'user')?.id
  const sent = useRef(lastSent)
  useEffect(() => {
    if (!lastSent || sent.current === lastSent) return
    sent.current = lastSent
    requestAnimationFrame(toEnd)
  }, [lastSent])
  return (
    <>
      <div className="logBox">
        <div
          className="log"
          ref={log}
          role="log"
          aria-live="polite"
          aria-relevant="additions"
          aria-busy={busy}
        >
          <div className="column">
            <div ref={top} className="historyTop">
              {older.loading && <i className="spinner" />}
            </div>
            {!messages.length && <p className="phoneFirst">{tr('ask')}</p>}
            <Transcript
              {...{ messages, sid, run, busy, crew, open }}
              root={chat.root}
              provider={chat.provider}
              inner
            />
            {busy && !question && (
              <Live
                step={currentStep(held.messages)}
                since={since}
                provider={chat.provider}
                bot={bot}
                stop={() => void run('stop', { sid })}
              />
            )}
          </div>
        </div>
        {away && (
          <button className="toLatest" data-id="toLatest" data-busy={busy} onClick={toEnd}>
            <ArrowDown />
            {tr('latest')}
          </button>
        )}
      </div>
      <div className="phoneDock">
        {question && <Question {...{ question, sid, run }} />}
        <Waits chat={chat} />
        {chat.away && (
          <p className="phoneNote" data-id="away">
            <SquareTerminal />
            {tr('ownAway')}
          </p>
        )}
        {chat.trusted ? (
          <Write chat={chat} on={on} />
        ) : (
          <p className="phoneNote">
            <FolderLock />
            {tr('phoneTrust')}
          </p>
        )}
      </div>
    </>
  )
}
/** What was sent and has not begun. */
function Waits({ chat: { sid, queue } }: { chat: PhoneChat }) {
  const [asked, setAsked] = useState(false)
  return (
    <>
      {queue.some((q) => q.held) && (
        <div className="heldBar" role="status">
          <CirclePause />
          <span className="grow">{tr('heldBack')}</span>
          <button
            data-id="release"
            disabled={asked}
            onClick={() => {
              setAsked(true)
              void ask('resume', { sid })
                .catch((e) => sayWhy(e))
                .finally(() => setAsked(false))
            }}
          >
            {tr('letGo')}
          </button>
        </div>
      )}
      {queue.map((q) => (
        <div className="phoneQueued" key={q.id} data-told={q.told}>
          {q.told ? <i className="spinner" /> : <CornerDownRight />}
          <span className="clip">{q.body}</span>
          <button
            className="iconButton"
            data-id="cancel"
            aria-label={tr('cancelTurn')}
            onClick={() => void run('cancel', { sid, id: q.id })}
          >
            <X />
          </button>
        </div>
      ))}
    </>
  )
}
function Write({ chat: { sid, busy, steers }, on }: { chat: PhoneChat; on: boolean }) {
  const store = 'draft:' + sid
  const [text, setText] = useState(() => sessionStorage.getItem(store) ?? '')
  const [sending, setSending] = useState(false)
  // The same words sent again after a lost answer must not begin twice.
  const key = useRef('')
  const box = useRef<HTMLTextAreaElement>(null)
  function write(value: string) {
    key.current = ''
    setText(value)
    if (value) sessionStorage.setItem(store, value)
    else sessionStorage.removeItem(store)
  }
  async function send(interrupt = false) {
    if (sending || !text.trim() || !on) return
    setSending(true)
    try {
      await ask('send', { sid, body: text, interrupt, key: (key.current ||= crypto.randomUUID()) })
      write('')
    } catch (e) {
      sayWhy(e, true)
    } finally {
      setSending(false)
    }
  }
  const ready = !!text.trim() && on && !sending
  return (
    <form
      className="phoneWrite"
      onSubmit={(e) => {
        e.preventDefault()
        void send()
      }}
    >
      {busy && !!text.trim() && (
        <div className="phoneWays">
          <button type="button" data-id="sendNow" disabled={!ready} onClick={() => void send(true)}>
            <Zap />
            {tr(steers ? 'steer' : 'interrupt')}
          </button>
        </div>
      )}
      <div className="phoneBox">
        <textarea
          ref={box}
          rows={1}
          aria-label={tr('ask')}
          placeholder={tr('ask')}
          value={text}
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            // A phone has a key for the next line, and the button for sending.
            const wanted = near ? !e.shiftKey : e.metaKey || e.ctrlKey
            if (e.key !== 'Enter' || !wanted || e.nativeEvent.isComposing) return
            e.preventDefault()
            void send()
          }}
        />
        <button
          className="primary"
          data-id="send"
          aria-label={tr(busy ? 'queueNow' : 'send')}
          disabled={!ready}
          // The keyboard stays, because one often goes on writing.
          onMouseDown={(e) => e.preventDefault()}
        >
          {sending ? <i className="spinner" /> : busy ? <ListPlus /> : <ArrowUp />}
        </button>
      </div>
    </form>
  )
}
