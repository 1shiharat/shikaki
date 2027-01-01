import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, FileDiff, PencilLine, RotateCcw, SquarePen } from 'lucide-react'
import type { Run, Snapshot, Thread } from '../../shared/model'
import type { Checkout } from '../../shared/worktree'
import { tr } from '../i18n'
import { toast } from '../shell/toast'
import { ArtifactContext } from '../sessions/markdown'
import { PendingTurns } from '../sessions/compose'
import { Preparing } from '../work/preparing'
import { useFollow } from '../sessions/follow'
import { Question } from '../sessions/question'
import { Mark } from '../shell/welcome'
import { everyTalk } from '../sidebar/rows'
import type { Bot, Room } from '../../shared/bots'
import { BotEmpty } from '../bots/empty'
import { membersOf, RoomEmpty } from '../bots/room'
import { useHistory } from './useHistory'
import { AgentSheet, SideWork } from './beside'
import { Duty } from './duty'
import { FlowSheet } from './flow'
import { Live } from './live'
import { below, dragOut } from '../shell/dragOut'
import { Pick } from './pick'
import { Rail } from './rail'
import { currentStep, editedFiles, isStart, wasHeldBack } from './steps'
import { Transcript } from './transcript'

type Props = {
  snapshot: Snapshot
  thread: Thread
  run: Run
  checkout?: Checkout
  /** Whose conversation it is, when it belongs to a bot. */
  bot?: Bot
  /** When it is one with several bots. */
  room?: Room
  checklist: ReactNode
  composer: ReactNode
  /** Takes the place of all this while the conversation goes on in the screen of its agent. */
  own?: ReactNode
  jumpTo?: { id: number; at: number }
  showFile: (path: string) => void
  showTurn: (message: number, file?: string) => void
  showChanges: () => void
  showSetup: () => void
  makeArtifact: (language: string, body: string) => void
  setDraft: (text: string | ((old: string) => string)) => void
  /** Goes to a message of this conversation. */
  jump: (message: number) => void
  showAccounts: () => void
  /** Goes to another conversation. */
  open: (sid: number) => void
}
export function Conversation(props: Props) {
  const { snapshot, thread, run, checkout, setDraft } = props
  const sid = thread.id
  const log = useRef<HTMLDivElement>(null)
  const busy = snapshot.running.includes(sid)
  const summary = everyTalk(snapshot).find((t) => t.id === sid)
  const history = useHistory(sid, snapshot.messages, run)
  const { messages } = history
  const { away, toEnd, hold } = useFollow(log, sid)
  const last = snapshot.messages.at(-1)
  const stopped = !busy && ['interrupted', 'failed'].includes(last?.role ?? '')
  const lastRequest = snapshot.messages.findLast((m) => m.role === 'user')
  const lastStart = snapshot.messages.findLast(isStart)
  const edited = useMemo(
    () => (busy ? [] : editedFiles(snapshot.messages, thread.root)),
    [snapshot.messages, busy, thread.root]
  )
  const held =
    !busy &&
    snapshot.access === 'read' &&
    !snapshot.question &&
    ['claude', 'codex'].includes(thread.provider) &&
    wasHeldBack(snapshot.messages)
  const step = currentStep(snapshot.messages)
  const helping = snapshot.beside.some((x) => x.kind === 'agent' && !x.aside && x.state === 'running')
  const [agent, openAgent] = useState<string>()
  const opened = snapshot.beside.find((x) => x.tool === agent)
  const suggest = (text: string) => {
    setDraft(text)
    document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()
  }
  const [starting, setStarting] = useState(false)
  async function goAhead() {
    setStarting(true)
    try {
      if (await run('access', { sid, access: 'edit' }))
        await run('send', { sid, body: tr('goAheadText'), interrupt: false, files: [] })
    } finally {
      setStarting(false)
    }
  }
  // Keep the line the person is reading in place while older messages appear above it.
  const anchor = useRef<{ height: number; top: number }>(undefined)
  useLayoutEffect(() => {
    const box = log.current
    if (!box || !anchor.current) return
    box.scrollTop = anchor.current.top + box.scrollHeight - anchor.current.height
    anchor.current = undefined
  }, [messages[0]?.id])
  async function more() {
    const box = log.current
    if (!box || !history.more) return
    anchor.current = { height: box.scrollHeight, top: box.scrollTop }
    if (!(await history.more())) anchor.current = undefined
  }
  const top = useRef<HTMLDivElement>(null)
  const loadMore = useRef(more)
  loadMore.current = more
  useEffect(() => {
    if (!top.current || !history.more) return
    const watch = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && log.current && log.current.scrollHeight > log.current.clientHeight + 400)
          void loadMore.current()
      },
      { root: log.current, rootMargin: '300px 0px 0px' }
    )
    watch.observe(top.current)
    return () => watch.disconnect()
  }, [!history.more, sid])
  const [target, setTarget] = useState<{ id: number }>()
  useEffect(() => {
    if (!props.jumpTo) return
    const { id } = props.jumpTo
    void history.jump(id).then(() => setTarget({ id }))
  }, [props.jumpTo])
  // Runs after the message is on the page. A distant one arrives with its own part of the history.
  useLayoutEffect(() => {
    const found = target && log.current?.querySelector(`[data-message="${target.id}"]`)
    if (!found) return
    found.scrollIntoView({ block: 'start' })
    hold()
    found.classList.add('found')
    const timer = setTimeout(() => found.classList.remove('found'), 1800)
    return () => {
      clearTimeout(timer)
      found.classList.remove('found')
    }
  }, [target])
  const lastSent = snapshot.messages.findLast((m) => m.role === 'user' || m.role === 'handoff')?.id
  const sent = useRef(lastSent)
  useEffect(() => {
    // Sending always returns to the end, even from far above.
    if (lastSent && sent.current !== lastSent) {
      sent.current = lastSent
      if (history.detached) history.back()
      requestAnimationFrame(toEnd)
    }
  }, [lastSent])
  if (props.own) return props.own
  return (
    <>
      {props.checklist}
      <div className="logBox">
        <div
          className="log"
          ref={log}
          role="log"
          aria-live="polite"
          aria-relevant="additions"
          aria-busy={busy}
          aria-label={thread.title || tr('new')}
        >
          <div
            className="column"
            onDragStart={(e) => {
              const link = (e.target as Element).closest?.<HTMLElement>('.fileLink')
              if (!link) return
              const file = below(thread.root, link.title)
              if (file) dragOut(e, { sid, files: [file] })
              else e.preventDefault()
            }}
          >
            <div ref={top} className="historyTop">
              {history.loading && <i className="spinner" />}
            </div>
            {!messages.length &&
              !snapshot.preparing &&
              (props.room ? (
                <RoomEmpty bots={membersOf(props.room, snapshot)} pick={suggest} />
              ) : props.bot ? (
                <BotEmpty bot={props.bot} pick={suggest} />
              ) : (
                <Empty {...{ thread, checkout }} pick={suggest} />
              ))}
            <ArtifactContext.Provider value={props.makeArtifact}>
              <Transcript
                {...{ messages, sid, run, busy }}
                root={thread.root}
                provider={thread.provider}
                showFile={props.showFile}
                turns={snapshot.turns}
                tasks={snapshot.beside}
                crew={snapshot}
                open={props.open}
                room={!!props.room}
                openAgent={openAgent}
                showTurn={props.showTurn}
                showAccounts={props.showAccounts}
                store={(message) =>
                  void run('place', { project: thread.project, command: { do: 'answer', message } }).then(
                    (view) => view && toast(tr(view.added ? 'sourceStored' : 'sourceKnown'), { kind: 'done' })
                  )
                }
                edit={(text) => {
                  setDraft(text.replace(/\n📎 [^\n]*$/, ''))
                  document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()
                }}
              />
            </ArtifactContext.Provider>
            {!busy && snapshot.org?.latest && last?.role === 'assistant' && (
              <Outcome org={snapshot.org} {...{ sid, run }} />
            )}
            {busy && !snapshot.question && (
              <Live
                step={step?.kind === 'tool' && helping ? { kind: 'agents', text: '' } : step}
                since={summary?.since}
                provider={thread.provider}
                bot={props.bot}
                stop={() => run('stop', { sid })}
              />
            )}
          </div>
        </div>
        <Pick {...{ sid, log, run }} write={setDraft} runs={!props.room && !props.bot?.paused} />
        <Rail {...{ sid, log, busy }} last={lastRequest?.id} go={props.jump} />
        {(history.detached || away) && (
          <button
            className="toLatest"
            data-id="toLatest"
            data-busy={busy}
            onClick={() => {
              if (history.detached) history.back()
              requestAnimationFrame(toEnd)
            }}
          >
            <ArrowDown />
            {tr('latest')}
          </button>
        )}
      </div>
      {agent && opened?.kind === 'flow' && (
        <FlowSheet
          task={opened}
          root={thread.root}
          provider={thread.provider}
          close={() => openAgent(undefined)}
          showFile={props.showFile}
          {...{ sid, run, busy }}
        />
      )}
      {agent && opened?.kind !== 'flow' && (
        <AgentSheet
          tool={agent}
          tasks={snapshot.beside}
          root={thread.root}
          provider={thread.provider}
          close={() => openAgent(undefined)}
          showFile={props.showFile}
          {...{ sid, run, openAgent }}
        />
      )}
      <div className="dock">
        <SideWork tasks={snapshot.beside} root={thread.root} {...{ sid, run, openAgent }} />
        {stopped && lastRequest && lastStart === lastRequest && (
          <button
            className="retryBar"
            data-id="retry"
            onClick={() => setDraft(lastRequest.body.replace(/\n📎 [^\n]*$/, ''))}
          >
            <RotateCcw />
            {tr('retry')}
          </button>
        )}
        {held && (
          <button className="retryBar" data-id="goAhead" disabled={starting} onClick={goAhead}>
            {starting ? <i className="spinner" /> : <PencilLine />}
            {tr('goAhead')}
          </button>
        )}
        {edited.length > 0 && !snapshot.turns.some((x) => x.message === lastStart?.id) && (
          <div className="editedBar" key={last?.id}>
            <button data-id="showEdited" onClick={props.showChanges}>
              <FileDiff />
              <b>{tr('editedFiles')}</b>
              <small>{edited.length}</small>
            </button>
            <div className="fileChips">
              {edited.slice(-6).map((file) => (
                <button
                  key={file}
                  title={file}
                  draggable
                  onDragStart={(e) => dragOut(e, { sid, files: [file] })}
                  onClick={() => props.showFile(file)}
                >
                  {file.split('/').pop()}
                </button>
              ))}
            </div>
          </div>
        )}
        {snapshot.question && <Question question={snapshot.question} {...{ sid, run }} />}
        <PendingTurns
          queue={snapshot.queue.filter((q) => q.sid === sid)}
          run={run}
          steers={snapshot.steers}
          ready={
            snapshot.preparing && (
              <Preparing
                state={snapshot.preparing}
                waits={snapshot.queue.some((q) => q.sid === sid && !q.scheduled)}
                show={props.showSetup}
                {...{ sid, run }}
              />
            )
          }
        />
        <Duty goal={snapshot.goal} timers={snapshot.timers} {...{ sid, run, busy }} />
        {props.composer}
      </div>
    </>
  )
}
const uses = { coding: 'coding', testing: 'testing', reviewing: 'reviewing', learning: 'learning' } as const
/** Tells the organization what the result was for. Only the choice is sent, never the text. */
function Outcome({ org, sid, run }: { org: NonNullable<Snapshot['org']>; sid: number; run: Run }) {
  const { id, value } = org.latest!
  return (
    <div className="outcome" role="group" aria-label={tr('outcome')} title={tr('metadata')}>
      <span>{tr('outcome')}</span>
      {(Object.keys(uses) as (keyof typeof uses)[]).map((key) => (
        <button
          key={key}
          data-outcome={key}
          aria-pressed={value === key}
          disabled={org.pending > 0}
          onClick={() => void run('outcome', { sid, id, value: value === key ? 'none' : key })}
        >
          {tr(uses[key])}
        </button>
      ))}
    </div>
  )
}
function Empty({
  thread,
  checkout,
  pick
}: {
  thread: Thread
  checkout?: Checkout
  pick: (text: string) => void
}) {
  const local = thread.provider === 'local'
  const samples = local
    ? ['README']
    : [tr('sampleExplain'), checkout?.changes ? tr('sampleCheck') : tr('sampleNext'), tr('sampleFix')]
  return (
    <div className="intro">
      <span className="introMark">
        <Mark size={26} />
      </span>
      <h2>{tr('ask')}</h2>
      <p>
        {thread.root.split(/[\\/]/).pop()}
        {checkout?.branch ? ' · ' + checkout.branch : ''}
      </p>
      <div className="introSamples">
        {samples.map((text) => (
          <button key={text} onClick={() => pick(text)}>
            <SquarePen />
            <span>{text}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
