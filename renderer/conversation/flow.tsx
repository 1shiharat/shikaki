import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronRight, CircleDashed, Code, FolderDown, RotateCw, Square, X } from 'lucide-react'
import type { Flow, FlowAgent } from '../../core/work/flow'
import type { ChatMessage, Run, SideTask } from '../../shared/model'
import { locale, tr } from '../i18n'
import { useFollow } from '../sessions/follow'
import { toast } from '../shell/toast'
import { useNow } from '../shell/useNow'
import { clock } from '../sidebar/state'
import { alive, end, spent, State } from './beside'
import { Sheet } from './sheet'
import { Transcript } from './transcript'

const compact = (value: number) => Intl.NumberFormat(locale, { notation: 'compact' }).format(value)
/** How many finished agents of a phase stay in sight. A run can have a thousand. */
const few = 6

/** A workflow while it runs and afterwards: its phases, everyone at work, and what each of them did. */
export function FlowSheet({
  task,
  sid,
  root,
  run,
  close,
  showFile,
  provider,
  busy
}: {
  task: SideTask
  sid: number
  root: string
  run: Run
  close: () => void
  showFile: (path: string) => void
  provider: string
  /** The conversation is at work, so it cannot pick the run up right now. */
  busy: boolean
}) {
  const [flow, setFlow] = useState<Flow>()
  const [reading, read] = useState<number>()
  const [script, showScript] = useState(false)
  const now = useNow(1000, alive(task))
  useEffect(() => {
    let live = true
    void run('sideFlow', { sid, id: task.id }).then((next) => live && next && setFlow(next))
    return () => {
      live = false
    }
  }, [sid, task])
  const agent = flow?.agents.find((x) => x.index === reading)
  const { done, failed, total } = task.flow ?? { done: 0, failed: 0, total: 0 }
  const name = flow?.name || task.flow?.name || task.title
  async function keep() {
    const kept = await run('keepFlow', { sid, id: task.id })
    if (kept) toast(tr(kept.fresh ? 'flowKept' : 'flowKnown').replace('{file}', kept.file), { kind: 'done' })
  }
  async function resume() {
    const body = tr('flowResumeAsk').replace('{name}', name).replace('{run}', task.flow!.run!)
    if (await run('send', { sid, body, interrupt: false, files: [] })) close()
  }
  return (
    <Sheet label={tr('workflow') + ' · ' + name} id="flowSheet" close={close}>
      <header>
        {agent ? (
          <button
            className="iconButton"
            data-id="flowBack"
            title={tr('back')}
            onClick={() => read(undefined)}
          >
            <ArrowLeft />
          </button>
        ) : (
          <State task={task} />
        )}
        <div className="grow">
          <h2 className="clip">{agent ? agent.label : name}</h2>
          <p className="tabular clip">
            {agent
              ? [name, phaseOf(flow, agent), agent.model, lasted(agent, now)].filter(Boolean).join(' · ')
              : [
                  tr('subagent') + ` ${done}/${total}`,
                  failed > 0 && tr('failed') + ' ' + failed,
                  task.tokens && tr('tokens') + ' ' + compact(task.tokens),
                  spent(task, now)
                ]
                  .filter(Boolean)
                  .join(' · ')}
          </p>
        </div>
        {alive(task) ? (
          <button data-id="endAgent" onClick={() => void end(task, sid, run)}>
            <Square />
            {tr('endTask')}
          </button>
        ) : (
          task.state !== 'done' &&
          task.flow?.run && (
            <button data-id="flowResume" disabled={busy} onClick={() => void resume()}>
              <RotateCw />
              {tr('flowResume')}
            </button>
          )
        )}
        <button className="iconButton" data-id="closeSheet" title={tr('close') + ' · esc'} onClick={close}>
          <X />
        </button>
      </header>
      <i className="flowBar" data-live={alive(task)} aria-hidden="true">
        <b style={{ width: (done / Math.max(1, total)) * 100 + '%' }} />
      </i>
      {agent ? (
        <Record key={agent.index} {...{ agent, task, sid, root, run, showFile, provider, close }} />
      ) : (
        <div className="flowBody">
          {task.title !== name && <p className="flowAbout">{task.title}</p>}
          {flow &&
            sections(flow).map(({ index, title, agents }) => (
              <Phase key={index} {...{ title, agents, now, read }} />
            ))}
          {flow?.script && (
            <section className="flowScript">
              <div className="row">
                <button className="quietButton" aria-expanded={script} onClick={() => showScript(!script)}>
                  <Code />
                  {tr('flowScript')}
                </button>
                <button className="quietButton" data-id="flowKeep" title={tr('flowKeepHelp')} onClick={keep}>
                  <FolderDown />
                  {tr('flowKeep')}
                </button>
              </div>
              {script && <pre className="stepOutput">{flow.script}</pre>}
            </section>
          )}
        </div>
      )}
    </Sheet>
  )
}
const phaseOf = (flow: Flow | undefined, agent: FlowAgent) =>
  flow?.phases.find((x) => x.index === agent.phase)?.title
const lasted = (x: FlowAgent, now: number) =>
  x.started ? clock(Math.max(0, (x.ended ?? (x.state === 'running' ? now : x.started)) - x.started)) : ''
/** Phases that did not begin are listed as well, so that it shows what is still to come. */
function sections({ phases, agents }: Flow) {
  const known = phases.map((x) => ({ ...x, agents: agents.filter((y) => y.phase === x.index) }))
  const loose = agents.filter((x) => !phases.some((y) => y.index === x.phase))
  return loose.length ? [...known, { index: -1, title: '', agents: loose }] : known
}
const order = { running: 0, failed: 1, waiting: 2, stopped: 3, done: 4 }
function Phase({
  title,
  agents,
  now,
  read
}: {
  title: string
  agents: FlowAgent[]
  now: number
  read: (index: number) => void
}) {
  const [all, showAll] = useState(false)
  const done = agents.filter((x) => x.state === 'done')
  const long = agents.length > 12 && done.length > few
  // A short phase keeps its order. In a long one, what needs a look comes first.
  const sorted = long
    ? [...agents].sort((a, b) => order[a.state] - order[b.state] || a.index - b.index)
    : agents
  const shown = long && !all ? sorted.slice(0, sorted.length - done.length + few) : sorted
  return (
    <section className="flowPhase" data-begun={agents.length > 0}>
      <h3>
        <span className="clip">{title || tr('workflow')}</span>
        {agents.length > 0 && (
          <small className="tabular">
            {done.length}/{agents.length}
          </small>
        )}
      </h3>
      {shown.length > 0 && (
        <ul>
          {shown.map((x) => (
            <li key={x.index}>
              <button
                data-agent={x.index}
                data-state={x.state}
                disabled={!x.id}
                onClick={() => read(x.index)}
              >
                {x.state === 'waiting' ? (
                  <CircleDashed aria-label={tr('flowWaiting')} />
                ) : (
                  <State task={{ state: x.state }} />
                )}
                <span className="grow">
                  <span className="clip">{x.label}</span>
                  <small className="clip">
                    {x.result || (x.state === 'running' && x.doing) || x.prompt || tr('flowWaiting')}
                  </small>
                </span>
                {!!x.uses && (
                  <small className="tabular">
                    {tr('tool')} {x.uses}
                  </small>
                )}
                {!!x.tokens && <small className="tabular">{compact(x.tokens)}</small>}
                <small className="tabular">{lasted(x, now)}</small>
                <ChevronRight className="chevron" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {long && (
        <button className="quietButton" aria-expanded={all} onClick={() => showAll(!all)}>
          {all ? tr('showLess') : tr('flowMore').replace('{n}', String(done.length - few))}
        </button>
      )}
    </section>
  )
}
/** Everything one agent of the workflow did, read from the record Claude Code keeps. */
function Record({
  agent,
  task,
  sid,
  root,
  run,
  showFile,
  provider,
  close
}: {
  agent: FlowAgent
  task: SideTask
  sid: number
  root: string
  run: Run
  showFile: (path: string) => void
  provider: string
  close: () => void
}) {
  const [messages, set] = useState<ChatMessage[]>()
  const log = useRef<HTMLDivElement>(null)
  const working = agent.state === 'running'
  const now = useNow(3000, working)
  useFollow(log, agent.index)
  useEffect(() => {
    let live = true
    void run('flowAgent', { sid, id: task.id, index: agent.index }).then((next) => live && next && set(next))
    return () => {
      live = false
    }
  }, [sid, task.id, agent.index, agent.state, agent.uses, now])
  return (
    <div className="logBox">
      <div className="log" ref={log} role="log" aria-busy={working}>
        <div className="column">
          {messages === undefined ? (
            <i className="spinner" />
          ) : messages.length ? (
            <Transcript
              {...{ messages, sid, root, run, provider }}
              busy={working}
              showFile={(file) => {
                close()
                showFile(file)
              }}
              inner
            />
          ) : (
            <p className="eventLine">{agent.result || tr('flowNoRecord')}</p>
          )}
        </div>
      </div>
    </div>
  )
}
