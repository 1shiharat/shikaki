import { Fragment, memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  BookPlus,
  BookmarkPlus,
  BookmarkCheck,
  BookmarkX,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  CircleSlash,
  Copy,
  FileDiff,
  FilePen,
  CornerDownRight,
  CornerUpRight,
  FileSearch,
  FoldVertical,
  GitFork,
  Lightbulb,
  Globe,
  ListChecks,
  ListTodo,
  MessageCircleQuestion,
  MousePointerClick,
  Network,
  Pencil,
  Search,
  ShieldCheck,
  Sparkles,
  SquareTerminal,
  UserRoundPen,
  Workflow,
  Wrench,
  AlarmClock,
  Target
} from 'lucide-react'
import type { ChatMessage, Run, SideTask, Snapshot, Turn } from '../../shared/model'
import { locale, providerName, statusLabel, tr } from '../i18n'
import { TurnCard } from '../git/turn'
import { SideLine } from './beside'
import { ProviderMark } from '../shell/providerMark'
import { useNow } from '../shell/useNow'
import { Markdown } from '../sessions/markdown'
import { clock } from '../sidebar/state'
import {
  arrange,
  decode,
  describe,
  isFailed,
  isRunning,
  isReport,
  isStart,
  outputOf,
  troubleOf,
  type Card,
  type StepKind
} from './steps'
import { GoalLine, Lapsed, spoken } from './duty'
import { CauseLine, QuietLine } from '../bots/cause'
import { HandedLine, HandoffCard } from '../bots/handoff'
import { plainly } from '../bots/ai'
import { Findings } from './review'
import { namesIn } from '../../core/text/attached'
import { Written } from './written'
import { reportedFindings, reviewFindings } from '../../core/text/findings'

const icons: Record<StepKind, typeof Wrench> = {
  think: Lightbulb,
  command: SquareTerminal,
  read: FileSearch,
  edit: FilePen,
  search: Search,
  web: Globe,
  ask: MessageCircleQuestion,
  remember: BookmarkPlus,
  forget: BookmarkX,
  tidy: BookmarkCheck,
  role: UserRoundPen,
  routine: CalendarClock,
  item: ListTodo,
  hand: CornerUpRight,
  look: Globe,
  use: MousePointerClick,
  tool: Wrench
}
export const StepIcon = ({ kind }: { kind: StepKind }) => {
  const Icon = icons[kind]
  return <Icon />
}
type Props = {
  messages: ChatMessage[]
  sid: number
  root: string
  run: Run
  provider: string
  busy?: boolean
  showFile?: (path: string) => void
  /** Puts an earlier request back into the input, or a remark on what was found. */
  edit?: (text: string, request?: ChatMessage) => void
  turns?: Turn[]
  showTurn?: (message: number, file?: string) => void
  /** Opens the accounts of the AI that could not answer. */
  showAccounts?: () => void
  /** What the agent ran beside its answers, and how to read one of its subagents. */
  tasks?: SideTask[]
  openAgent?: (tool: string) => void
  /** Puts an answer among the documents of the folder. */
  store?: (message: number) => void
  /** What the bots do that were asked here, and how to open another conversation. */
  crew?: Pick<Snapshot, 'bots' | 'handoffs' | 'waiting'>
  open?: (sid: number) => void
  /** A room, where the bots answer and nothing is there to branch off. */
  room?: boolean
  /** The record of a subagent, which cannot be continued by itself. */
  inner?: boolean
}
const when = (value: number) =>
  new Date(value).toLocaleString(locale, {
    ...(new Date(value).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }),
    month: 'long',
    day: 'numeric',
    weekday: 'short',
    hour: 'numeric',
    minute: '2-digit'
  })
const time = (value: number) => new Date(value).toLocaleTimeString(locale, { timeStyle: 'short' })
const seconds = (ms: number) =>
  ms < 60000
    ? Intl.NumberFormat(locale, {
        style: 'unit',
        unit: 'second',
        unitDisplay: 'narrow',
        maximumFractionDigits: ms < 10000 ? 1 : 0
      }).format(ms / 1000)
    : clock(ms)

/** The last block of every request that changed files. */
function endings(blocks: ReturnType<typeof arrange>, turns: Turn[]) {
  const ends = new Map<number, Turn>()
  const known = new Map(turns.map((x) => [x.message, x]))
  let turn: Turn | undefined,
    end = 0
  const finish = () => turn && ends.set(end, turn)
  blocks.forEach((block, i) => {
    if (block.type === 'message' && isStart(block.message)) {
      finish()
      turn = known.get(block.message.id)
    }
    // What a bot was asked afterwards changed nothing here.
    if (block.type === 'steps' || (block.type === 'message' && block.message.role !== 'handoff')) end = i
  })
  finish()
  return ends
}
/** The message that closes each answer. What an agent says along the way needs no signature. */
function closings(blocks: ReturnType<typeof arrange>) {
  const closing = new Set<number>()
  let last = 0
  for (const block of blocks) {
    if (block.type !== 'message') continue
    if (isStart(block.message)) closing.add(last)
    else if (block.message.role === 'assistant') last = block.message.id
  }
  return closing.add(last)
}
export function Transcript(props: Props) {
  const { messages, sid, root, run, provider, busy, showFile, edit, turns, showTurn, showAccounts } = props
  const { tasks, openAgent, inner, store, crew, open, room } = props
  const apart = useMemo(
    () => new Map(openAgent && tasks?.flatMap((x) => (x.tool ? [[x.tool, x] as const] : []))),
    [tasks, !openAgent]
  )
  const known = [...apart.keys()].join()
  const blocks = useMemo(() => arrange(messages, apart), [messages, known])
  const ends = useMemo(() => endings(blocks, turns ?? []), [blocks, turns])
  const closing = useMemo(() => closings(blocks), [blocks])
  const show = (block: (typeof blocks)[number], i: number) => {
    if (block.type === 'day')
      return (
        <time className="divider" key={locale + block.key}>
          {when(block.time)}
        </time>
      )
    if (block.type === 'steps')
      return (
        <Steps key={block.key} items={block.items} root={root} live={!!busy && i === blocks.length - 1} />
      )
    const m = block.message
    if (m.role === 'handoff')
      return crew && open && <HandoffCard key={block.key} {...{ m, run, open, showFile }} snapshot={crew} />
    if (m.role === 'tool') {
      const card = decode(m)
      const task = apart.get(card.id ?? '')
      if (task && openAgent) return <SideLine key={block.key} {...{ task, sid, root, run, openAgent }} />
      const found = isReport(card) && reportedFindings(card.input)
      if (found) return <Findings key={block.key} list={found} {...{ root, showFile, edit }} />
      return <AgentRun key={block.key} card={card} />
    }
    return (
      <Message
        // Messages render once and rest, so another language needs new ones.
        key={block.key + locale}
        {...{ m, sid, root, run, provider, showFile, edit, showAccounts, inner, store, open, room }}
        live={!!busy && m.role === 'assistant' && i === blocks.length - 1}
        passing={m.role === 'assistant' && !closing.has(m.id)}
      />
    )
  }
  return blocks.map((block, i) => {
    const turn = ends.get(i)
    if (!turn) return show(block, i)
    return (
      <Fragment key={block.key}>
        {show(block, i)}
        <TurnCard {...{ sid, turn, run }} show={showTurn} openFile={showFile} />
      </Fragment>
    )
  })
}
const kinds: Record<StepKind, string> = {
  think: 'didThink',
  search: 'didSearch',
  read: 'didRead',
  edit: 'didEdit',
  command: 'didCommand',
  web: 'didWeb',
  ask: 'didAsk',
  remember: 'didRemember',
  forget: 'didForget',
  tidy: 'tidyName',
  role: 'didWriteRole',
  routine: 'didRoutine',
  item: 'didItem',
  hand: 'didHand',
  look: 'sawPage',
  use: 'usedPage',
  tool: 'tool'
}
/** The text of these is what was kept, so it needs a word before it. */
const isOwn = (kind: StepKind) =>
  ['remember', 'forget', 'tidy', 'role', 'routine', 'item', 'hand', 'look', 'use'].includes(kind)
function Steps({ items, root, live }: { items: ChatMessage[]; root: string; live: boolean }) {
  const cards = items.map(decode)
  const steps = cards.map((card) => describe(card, root))
  const running = cards.findLastIndex(isRunning)
  const active = live && running >= 0
  const now = useNow(1000, active)
  const failed = cards.filter(isFailed).length
  const spent =
    cards.reduce((sum, x) => sum + (x.duration || 0), 0) +
    (active ? Math.max(0, now - items[running].created) : 0)
  // The work stays in view while it happens and folds away once the answer begins.
  const [chosen, choose] = useState<boolean>()
  // One step alone says everything in its line. Only its output is worth opening.
  const alone = items.length === 1
  const output = alone ? outputOf(cards[0], items[0].body) : ''
  const open = chosen ?? (live && !alone)
  const list = useRef<HTMLOListElement>(null)
  useLayoutEffect(() => {
    if (live && list.current) list.current.scrollTop = list.current.scrollHeight
  }, [live, items.length])
  const counts = (Object.keys(kinds) as StepKind[]).flatMap((kind) => {
    const count = steps.filter((x) => x.kind === kind).length
    return count ? [{ kind, count }] : []
  })
  return (
    <details className="steps" data-active={active} data-live={live} open={open}>
      <summary
        onClick={(e) => {
          e.preventDefault()
          if (!alone || output) choose(!open)
        }}
      >
        {alone ? (
          <>
            {isOwn(steps[0].kind) && <b>{tr(kinds[steps[0].kind])}</b>}
            <span className="clip" title={steps[0].text}>
              {steps[0].text || (!isOwn(steps[0].kind) && (cards[0].name || tr('tool')))}
            </span>
            <Verdict of={cards[0].permission} />
          </>
        ) : (
          <span className="stepCounts">
            {counts.map(({ kind, count }) => (
              <span key={kind}>
                {tr(kinds[kind])}
                <b key={count}>{count}</b>
              </span>
            ))}
          </span>
        )}
        {failed > 0 && (
          <small className="warnText">
            {tr('failed')} {failed}
          </small>
        )}
        {spent > 400 && <small className="tabular">{seconds(spent)}</small>}
        {(!alone || output) && <ChevronRight className="chevron" />}
      </summary>
      {alone ? (
        open && <Output text={output} />
      ) : (
        <ol ref={list}>
          {items.map((m, i) => (
            <Step key={m.id} card={cards[i]} body={m.body} {...steps[i]} />
          ))}
        </ol>
      )}
    </details>
  )
}
const Output = ({ text }: { text: string }) => (
  <pre className="stepOutput">{text.length > 40000 ? text.slice(-40000) : text}</pre>
)
const Verdict = ({ of }: { of?: Card['permission'] }) =>
  of ? (
    <span className="stepVerdict" title={tr('permission') + ' · ' + tr(of)}>
      {of === 'deny' ? <CircleSlash /> : <ShieldCheck />}
    </span>
  ) : null
function Step({ card, body, kind, text }: { card: Card; body: string; kind: StepKind; text: string }) {
  const [open, setOpen] = useState(false)
  const output = outputOf(card, body)
  return (
    <li>
      <button className="stepRow" disabled={!output} aria-expanded={open} onClick={() => setOpen(!open)}>
        <StepIcon kind={kind} />
        {isOwn(kind) && <b>{tr(kinds[kind])}</b>}
        <span className={'clip' + (kind === 'command' ? ' mono' : '')} title={text}>
          {text || (!isOwn(kind) && (card.name || tr('tool')))}
        </span>
        <Verdict of={card.permission} />
        {!!card.duration && card.duration > 400 && (
          <small className="tabular">{seconds(card.duration)}</small>
        )}
        {isRunning(card) ? (
          <i className="spinner" />
        ) : isFailed(card) ? (
          <AlertTriangle className="warnText" aria-label={tr('failed')} />
        ) : (
          <Check className="okText" aria-label={tr('done')} />
        )}
      </button>
      {open && <Output text={output} />}
    </li>
  )
}
function AgentRun({ card }: { card: Card }) {
  const input = (card.input || {}) as { description?: unknown; prompt?: unknown }
  const title = typeof input.description === 'string' ? input.description : card.title || card.name
  const task = typeof input.prompt === 'string' ? input.prompt : card.prompt
  return (
    <details className="steps agentRun" data-active={isRunning(card)}>
      <summary>
        <ChevronRight className="chevron" />
        {isRunning(card) ? <i className="spinner" /> : <Network />}
        <span className="clip">
          {tr('subagent')} · {title}
        </span>
        <small>{statusLabel(card.status || 'unknown')}</small>
        {!!card.duration && <small className="tabular">{seconds(card.duration)}</small>}
      </summary>
      <div className="agentBody">
        {task && <p>{task}</p>}
        {card.agents?.map((agent) => (
          <Fragment key={agent.id}>
            <b>
              {agent.id} · {statusLabel(agent.state)}
            </b>
            <Markdown text={agent.message} />
          </Fragment>
        ))}
        {card.output && <Markdown text={card.output} />}
      </div>
    </details>
  )
}
function CopyButton({ text }: { text: string }) {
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
const reasons = {
  login: { title: 'troubleLogin', help: 'troubleLoginHelp' },
  limit: { title: 'troubleLimit', help: 'troubleLimitHelp' },
  network: { title: 'troubleNetwork', help: 'troubleNetworkHelp' },
  missing: { title: 'troubleMissing', help: 'troubleMissingHelp' }
}
// Only extreme answers are cut, because laying them out would block the window.
const longest = 120000
const Message = memo(
  function Message({
    m,
    sid,
    root,
    run,
    provider,
    showFile,
    edit,
    showAccounts,
    inner,
    store,
    open: openTalk,
    room,
    live,
    passing
  }: Omit<Props, 'messages'> & { m: ChatMessage; live: boolean; passing: boolean }) {
    const [open, setOpen] = useState(false)
    // Only what arrives while one looks on moves. History is simply there.
    const [fresh] = useState(() => Date.now() - m.created < 1500)
    if (m.role === 'plan') return <Plan m={m} />
    if (m.role === 'diff') return <Change m={m} showFile={showFile} />
    if (m.role === 'permission')
      return (
        <p className="eventLine" data-event={m.body}>
          {m.body === 'deny' ? <CircleSlash /> : <ShieldCheck />}
          {tr('permission')} · {tr(m.body)}
        </p>
      )
    if (m.role === 'interrupted' || m.role === 'empty')
      return (
        <p className="eventLine" data-event={m.role}>
          <CircleSlash />
          {tr(m.role)}
        </p>
      )
    if (m.role === 'compacted') return <Compacted m={m} />
    // A question in the background speaks for itself.
    if (m.role === 'woke' && m.body === 'question') return null
    if (m.role === 'woke')
      return (
        <p className="eventLine" data-event="woke">
          {m.body === 'goal' ? <Target /> : m.body.startsWith('time') ? <AlarmClock /> : <Workflow />}
          {tr(m.body === 'goal' ? 'wokeGoal' : m.body.startsWith('time') ? 'wokeTime' : 'woke')}
          {m.body.startsWith('time') && <span className="clip">{m.body.slice(5)}</span>}
        </p>
      )
    if (m.role === 'cause') return <CauseLine m={m} />
    if (m.role === 'handed') return <HandedLine m={m} open={openTalk} />
    if (m.role === 'quiet') return <QuietLine m={m} />
    if (m.role === 'goal') return <GoalLine m={m} />
    if (m.role === 'lapsed') return <Lapsed m={m} />
    if (m.role === 'own')
      return (
        <p className="eventLine" data-event="own">
          <SquareTerminal />
          {tr(m.body === 'in' ? 'ownIn' : m.body === 'cleared' ? 'ownCleared' : 'ownOut')}
        </p>
      )
    const trouble = m.role === 'failed' ? troubleOf(m.body) : undefined
    if (m.role === 'failed')
      return (
        <article className="failed entry" role="alert">
          <AlertTriangle />
          <div className="entryBody">
            {trouble ? (
              <>
                <b>{tr(reasons[trouble].title)}</b>
                <p>{tr(reasons[trouble].help)}</p>
                <small>{m.body}</small>
              </>
            ) : ['policyError', 'skillTooLong'].includes(m.body) ? (
              tr(m.body)
            ) : (
              (plainly(m.body) ?? m.body)
            )}
          </div>
          {trouble && trouble !== 'network' && showAccounts && (
            <button data-id="fixAccount" onClick={showAccounts}>
              {tr('aiAccounts')}
              <ArrowRight />
            </button>
          )}
          <CopyButton text={m.body} />
        </article>
      )
    const added = m.role === 'added'
    const user = m.role === 'user' || added
    const cut = m.body.length > longest && !open
    const text = cut ? m.body.slice(0, longest / 2) + '\n\n…\n\n' + m.body.slice(-longest / 2) : m.body
    const review = !user && !live ? reviewFindings(m.body) : undefined
    const usage = m.usage ? (JSON.parse(m.usage) as { input?: number; output?: number }) : undefined
    const count = (n?: number) => n?.toLocaleString(locale) ?? tr('unknown')
    const actions = (
      <div className="entryActions">
        {!user && !passing && (
          <span className="author">
            <ProviderMark name={m.provider || provider} />
            {providerName(m.provider || provider)}
          </span>
        )}
        <time
          title={
            new Date(m.created).toLocaleString(locale) +
            (usage ? ` · ${tr('tokens')} ↑ ${count(usage.input)} ↓ ${count(usage.output)}` : '')
          }
        >
          {time(m.created)}
        </time>
        <span className="entryButtons">
          <CopyButton text={m.body} />
          {user && edit && (
            <button
              className="iconButton"
              data-id="editAgain"
              title={tr('editAgain')}
              onClick={() => edit(m.body, m)}
            >
              <Pencil />
            </button>
          )}
          {!user && store && !passing && (
            <button
              className="iconButton"
              data-id="storeAnswer"
              title={tr('sourceStore')}
              onClick={() => store(m.id)}
            >
              <BookPlus />
            </button>
          )}
          {!inner && !room && (
            <button
              className="iconButton fork"
              title={tr('fork')}
              onClick={() => run('fork', { sid, until: m.id })}
            >
              <GitFork />
            </button>
          )}
        </span>
      </div>
    )
    return (
      <article
        className={(user ? 'user' : 'assistant') + ' entry'}
        data-message={m.id}
        data-fresh={fresh}
        data-live={live}
        data-passing={passing}
      >
        {added && (
          <small className="addedMark">
            <CornerDownRight />
            {tr('addedMidway')}
          </small>
        )}
        <div className="entryBody">
          {user ? (
            <UserText text={text} />
          ) : review ? (
            <>
              {review.words && <Markdown text={review.words} showFile={showFile} />}
              <Findings list={review.list} {...{ root, showFile, edit }} />
            </>
          ) : (
            <Markdown text={text} showFile={showFile} />
          )}
          {m.body.length > longest && (
            <button className="quietButton" onClick={() => setOpen(!open)}>
              {tr(open ? 'close' : 'expand')}
            </button>
          )}
        </div>
        {!live && actions}
      </article>
    )
  },
  (a, b) =>
    a.sid === b.sid &&
    a.live === b.live &&
    a.passing === b.passing &&
    a.m.id === b.m.id &&
    a.m.body === b.m.body &&
    a.m.usage === b.m.usage &&
    a.provider === b.provider
)
/** The place where the agent replaced what came before with a summary. */
function Compacted({ m }: { m: ChatMessage }) {
  const { state, before, after } = JSON.parse(m.body) as { state: string; before?: number; after?: number }
  const count = (value: number) => Intl.NumberFormat(locale, { notation: 'compact' }).format(value)
  if (state === 'running') return null
  return (
    <p className="divider" data-event="compacted">
      <FoldVertical />
      {tr(state === 'done' ? 'compacted' : 'compactFailed')}
      {before && after ? (
        <small className="tabular">
          {count(before)} → {count(after)}
        </small>
      ) : null}
    </p>
  )
}
function UserText({ text }: { text: string }) {
  const { body, files, skills } = namesIn(text)
  const along = files.length + skills.length > 0
  const long = body.length > 1400 || body.split('\n').length > 16
  const [open, setOpen] = useState(false)
  const order = !along && spoken(body)
  if (order)
    return (
      <>
        <small className="orderMark">
          <order.Icon />
          {tr(order.mark)}
        </small>
        {order.text && (
          <div className="userText">
            <Written text={order.text} />
          </div>
        )}
      </>
    )
  return (
    <>
      <div className={'userText' + (long && !open ? ' folded' : '')}>
        <Written text={body} />
      </div>
      {long && (
        <button className="quietButton" aria-expanded={open} onClick={() => setOpen(!open)}>
          {tr(open ? 'showLess' : 'expand')}
        </button>
      )}
      {along && (
        <div className="fileChips">
          {skills.map((name, i) => (
            <span key={'s' + i} data-skill aria-label={tr('skill') + ': ' + name}>
              <Sparkles />
              {name}
            </span>
          ))}
          {files.map((name, i) => (
            <span key={i}>{name}</span>
          ))}
        </div>
      )}
    </>
  )
}
function Plan({ m }: { m: ChatMessage }) {
  const card = decode(m)
  const items = card.items?.length
    ? card.items.map((x) => ({ done: !!x.completed, now: false, text: String(x.text || x.step || '') }))
    : m.body.split('\n').map((line) => {
        const [state, ...rest] = line.split(' · ')
        return { done: state === 'completed', now: state === 'in_progress', text: rest.join(' · ') || line }
      })
  const done = items.filter((x) => x.done).length
  return (
    <details className="plan" open>
      <summary>
        <ChevronRight className="chevron" />
        <ListChecks />
        <b>{tr('plan')}</b>
        <small className="tabular">
          {done}/{items.length}
        </small>
        <span className="planBar" aria-hidden="true">
          <span style={{ width: (done / Math.max(1, items.length)) * 100 + '%' }} />
        </span>
      </summary>
      <ul>
        {items.map((x, i) => (
          <li key={i} data-done={x.done}>
            {x.done ? <CheckCircle2 /> : x.now ? <i className="spinner" /> : <Circle />}
            <span>{x.text}</span>
          </li>
        ))}
      </ul>
    </details>
  )
}
function Change({ m, showFile }: { m: ChatMessage; showFile?: (path: string) => void }) {
  const card = decode(m)
  const files = [...new Set([card.path, ...(card.changes || []).map((x) => x.path)])].filter(
    (x): x is string => typeof x === 'string' && !!x
  )
  const text = card.diff || card.patch || ''
  const lines = text ? text.split('\n') : []
  const added = lines.filter((x) => /^\+(?!\+\+)/.test(x)).length
  const removed = lines.filter((x) => /^-(?!--)/.test(x)).length
  return (
    <details className="steps diffCard">
      <summary>
        <ChevronRight className="chevron" />
        <FileDiff />
        <span className="clip">{files.map((x) => x.split(/[\\/]/).pop()).join(', ') || tr('diff')}</span>
        {added > 0 && <small className="added">+{added}</small>}
        {removed > 0 && <small className="removed">−{removed}</small>}
      </summary>
      {showFile && files.length > 0 && (
        <div className="fileChips">
          {files.map((path) => (
            <button key={path} data-id="openChange" title={path} onClick={() => showFile(path)}>
              <FileDiff />
              {path}
            </button>
          ))}
        </div>
      )}
      {lines.length > 0 && (
        <pre className="stepOutput">
          {lines.slice(0, 2000).map((x, i) => (
            <div key={i} className={x.startsWith('+') ? 'plus' : x.startsWith('-') ? 'minus' : ''}>
              {x || ' '}
            </div>
          ))}
        </pre>
      )}
    </details>
  )
}
