import { useEffect, useState } from 'react'
import {
  AlarmClock,
  AlertTriangle,
  ChevronDown,
  CircleSlash,
  CornerDownRight,
  Flag,
  Gauge,
  Pause,
  Play,
  Repeat,
  Target,
  X
} from 'lucide-react'
import { goalOrder, type Goal, type Timer } from '../../core/work/goal'
import type { ChatMessage, GoalNews, Run } from '../../shared/model'
import { locale, tr } from '../i18n'
import { verify } from '../shell/controls'
import { clock } from '../sidebar/state'

const compact = (value: number) => Intl.NumberFormat(locale, { notation: 'compact' }).format(value)
/** How far a goal is, as far as the agent tells. */
function measures(goal: Partial<Goal>) {
  return [
    goal.rounds ? tr('goalRounds').replace('{n}', String(goal.rounds)) : '',
    goal.tokens
      ? tr('tokens') + ' ' + compact(goal.tokens) + (goal.budget ? ' / ' + compact(goal.budget) : '')
      : '',
    goal.seconds ? clock(goal.seconds * 1000) : ''
  ].filter(Boolean)
}
const states = {
  active: '',
  paused: 'goalPaused',
  blocked: 'goalBlocked',
  limited: 'goalLimited',
  done: '',
  gone: ''
}

type Common = { sid: number; run: Run }
/** What keeps the agent going on its own: a goal, and the moments it waits for. Sits on top of the input. */
export function Duty({
  goal,
  timers,
  sid,
  run,
  busy
}: Common & { goal?: Goal; timers: Timer[]; busy: boolean }) {
  const [all, showAll] = useState(false)
  if (!goal && !timers.length) return null
  const sorted = [...timers].sort((a, b) => a.at - b.at)
  const few = all || sorted.length <= 2 ? sorted : sorted.slice(0, 1)
  return (
    <div className="duty">
      {goal && <GoalRow key={goal.text} {...{ goal, sid, run, busy }} />}
      {few.map((timer) => (
        <TimerRow key={timer.id} {...{ timer, sid, run }} />
      ))}
      {few.length < sorted.length && (
        <button className="quietButton" onClick={() => showAll(true)}>
          {tr('timersMore').replace('{n}', String(sorted.length - few.length))}
        </button>
      )}
    </div>
  )
}
function GoalRow({ goal, sid, run, busy }: Common & { goal: Goal; busy: boolean }) {
  const [open, setOpen] = useState(false)
  const [waiting, wait] = useState(false)
  // Whatever was asked for has happened once the state changes.
  useEffect(() => wait(false), [goal.state])
  const active = goal.state === 'active'
  const act = async (what: 'pause' | 'resume' | 'clear') => {
    if (what === 'clear' && active && !(await verify(tr('goalClearAsk'), true, tr('goalClear')))) return
    wait(what !== 'clear')
    if (!(await run('goal', { sid, act: what }))) wait(false)
  }
  const state = states[goal.state]
  const share = goal.budget ? Math.min(1, (goal.tokens ?? 0) / goal.budget) : 0
  return (
    <section className="goalRow" data-id="goal" data-state={goal.state}>
      {share > 0 && <i className="goalSpent" style={{ width: share * 100 + '%' }} />}
      <div className="dutyRow">
        <button
          className="dutyName"
          data-id="goalOpen"
          aria-expanded={open}
          title={goal.text}
          onClick={() => setOpen(!open)}
        >
          <Target />
          <b>{tr('goal')}</b>
          <span className="clip">{goal.text}</span>
          <ChevronDown className="chevron" />
        </button>
        {state && <em>{tr(state)}</em>}
        <small className="tabular">{measures(goal).join(' · ')}</small>
        {active ? (
          <button
            className="iconButton"
            data-id="goalPause"
            title={tr('goalPause')}
            disabled={waiting}
            onClick={() => void act('pause')}
          >
            {waiting ? <i className="spinner" /> : <Pause />}
          </button>
        ) : (
          <button data-id="goalResume" disabled={waiting || busy} onClick={() => void act('resume')}>
            {waiting ? <i className="spinner" /> : <Play />}
            {tr('goalResume')}
          </button>
        )}
        <button
          className="iconButton"
          data-id="goalClear"
          title={tr('goalClear')}
          onClick={() => void act('clear')}
        >
          <X />
        </button>
      </div>
      {open && (
        <div className="goalMore">
          <p>{goal.text}</p>
          {goal.note && (
            <p className="goalNote">
              <CornerDownRight />
              {goal.note}
            </p>
          )}
        </div>
      )}
    </section>
  )
}
/** A time of day is enough for today. Anything later needs its date. */
function when(at: number) {
  const date = new Date(at)
  const today = date.toDateString() === new Date().toDateString()
  return date.toLocaleString(locale, {
    ...(!today && { month: 'numeric', day: 'numeric' }),
    hour: '2-digit',
    minute: '2-digit'
  })
}
function rhythm(cron: string) {
  const [, minutes] = /^\*(?:\/(\d+))? \* \* \* \*$/.exec(cron) ?? []
  return /^\*(\/\d+)? \* \* \* \*$/.test(cron)
    ? tr('everyMinutes').replace('{n}', minutes ?? '1')
    : tr('repeats')
}
function TimerRow({ timer, sid, run }: Common & { timer: Timer }) {
  const [ending, end] = useState(false)
  return (
    <div className="dutyRow" data-timer={timer.id} title={timer.text}>
      <span className="dutyName">
        <AlarmClock />
        <b className="tabular">{when(timer.at)}</b>
        <span className="clip">{timer.text}</span>
      </span>
      {timer.cron && (
        <small>
          <Repeat />
          {rhythm(timer.cron)}
        </small>
      )}
      <button
        className="iconButton"
        data-id="endTimer"
        title={tr('timerEnd')}
        disabled={ending}
        onClick={() => {
          end(true)
          const body = tr('timerEndAsk')
            .replace('{text}', timer.text.replace(/\s+/g, ' ').slice(0, 120))
            .replace('{id}', timer.id)
          void run('endTimer', { sid, id: timer.id, body }).finally(() => end(false))
        }}
      >
        {ending ? <i className="spinner" /> : <X />}
      </button>
    </div>
  )
}

const news = {
  round: { Icon: CornerDownRight, words: 'goalRound' },
  done: { Icon: Flag, words: 'goalDone' },
  blocked: { Icon: AlertTriangle, words: 'goalBlockedLong' },
  limited: { Icon: Gauge, words: 'goalLimitedLong' },
  paused: { Icon: Pause, words: 'goalPaused' },
  cleared: { Icon: CircleSlash, words: 'goalCleared' }
}
/** What happened to a goal, between the answers. */
export function GoalLine({ m }: { m: ChatMessage }) {
  const [open, setOpen] = useState(false)
  const { event, text, note, ...rest } = JSON.parse(m.body) as GoalNews
  const { Icon, words } = news[event]
  if (event === 'done' || event === 'blocked' || event === 'limited')
    return (
      <section className="goalCard" data-event={event}>
        <Icon />
        <div>
          <b>{tr(words)}</b>
          <p>{text}</p>
          <small className="tabular">{measures(rest).join(' · ')}</small>
        </div>
      </section>
    )
  return (
    <p className="eventLine goalLine" data-event={event}>
      <Icon />
      <span>{tr(words)}</span>
      {note && (
        <button className={open ? '' : 'clip'} aria-expanded={open} onClick={() => setOpen(!open)}>
          {note}
        </button>
      )}
    </p>
  )
}
/** Moments that were lost because the agent ended before they came. */
export function Lapsed({ m }: { m: ChatMessage }) {
  const list = m.body.split('\n')
  return (
    <p className="eventLine" data-event="lapsed" title={m.body}>
      <AlarmClock />
      {tr('timersLost').replace('{n}', String(list.length))}
      <span className="clip">{list.join(' · ')}</span>
    </p>
  )
}

/** A command that the app offers as a choice reads as that choice, not as what is typed for it. */
export function spoken(body: string) {
  const goal = goalOrder(body)
  if (goal?.act === 'set') return { Icon: Target, mark: 'goal', text: goal.text }
  if (goal?.act === 'resume') return { Icon: Target, mark: 'goalResume', text: '' }
  const [, words] = /^\/(?:code-)?review(?:\s+([\s\S]*))?$/.exec(body.trim()) ?? []
  if (!/^\/(?:code-)?review(\s|$)/.test(body.trim())) return
  return { Icon: Flag, mark: 'reviewing', text: words?.trim() || tr('reviewOpen') }
}
