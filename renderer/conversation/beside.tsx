import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowDown,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleDashed,
  CircleSlash,
  FileDiff,
  Network,
  Square,
  SquareTerminal,
  Workflow,
  X
} from 'lucide-react'
import type { ChatMessage, Run, SideTask } from '../../shared/model'
import { locale, tr } from '../i18n'
import { useFollow } from '../sessions/follow'
import { verify } from '../shell/controls'
import { useNow } from '../shell/useNow'
import { clock } from '../sidebar/state'
import { Sheet } from './sheet'
import { decode, describe, editedFiles } from './steps'
import { Transcript } from './transcript'

const icons = { command: SquareTerminal, agent: Network, flow: Workflow, other: CircleDashed }
export const alive = (task: SideTask) => task.state === 'running'
export const spent = (task: SideTask, now: number) => clock(Math.max(0, (task.ended ?? now) - task.started))
/** What a subagent is on right now, short enough for one line. */
function latestOf(task: SideTask, root: string) {
  if (task.flow) return [`${task.flow.done}/${task.flow.total}`, task.flow.phase].filter(Boolean).join(' · ')
  if (!task.latest) return ''
  const card = decode({
    id: 0,
    sid: 0,
    role: 'tool',
    body: task.latest,
    provider: null,
    created: 0,
    usage: null
  })
  return describe(card, root).text || card.name || ''
}
export function State({ task }: { task: Pick<SideTask, 'state'> }) {
  if (task.state === 'running') return <i className="spinner" aria-label={tr('running')} />
  if (task.state === 'failed') return <AlertTriangle className="warnText" aria-label={tr('failed')} />
  if (task.state === 'stopped') return <CircleSlash aria-label={tr('interrupted')} />
  return <Check className="okText" aria-label={tr('done')} />
}
/** Ends a command at once. Subagents take their work with them, so that asks first. */
export async function end(task: SideTask, sid: number, run: Run) {
  const question = { agent: 'endAgentAsk', flow: 'endFlowAsk', command: '', other: '' }[task.kind]
  if (question && !(await verify(tr(question), true, tr('endTask')))) return
  await run('sideTask', { sid, id: task.id, action: 'stop' })
}
/** The end of what a command printed, kept current while it runs. */
function Output({ task, sid, run }: { task: SideTask; sid: number; run: Run }) {
  const [text, setText] = useState<string>()
  const box = useRef<HTMLPreElement>(null)
  const now = useNow(5000, alive(task))
  useEffect(() => {
    let live = true
    void run('sideTask', { sid, id: task.id, action: 'output' }).then((value) => {
      if (live && value !== undefined) setText(value)
    })
    return () => {
      live = false
    }
  }, [sid, task.id, task.state, now])
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight
  }, [text])
  return (
    <pre className="stepOutput sideOutput" ref={box} data-empty={text === ''}>
      {text === undefined ? <i className="spinner" /> : text || tr('noOutputYet')}
    </pre>
  )
}
/** Both have a page of their own to read. */
const opens = (task: SideTask) => task.kind === 'agent' || task.kind === 'flow'
type Common = { tasks: SideTask[]; sid: number; root: string; run: Run; openAgent: (tool: string) => void }

/** What still runs beside the conversation, as a small sign above the input that opens into a list. */
export function SideWork({ tasks, sid, root, run, openAgent }: Common) {
  const active = tasks.filter(alive)
  const [open, setOpen] = useState(false)
  const [shown, show] = useState<string>()
  const box = useRef<HTMLDivElement>(null)
  const now = useNow(1000, open && active.length > 0)
  useEffect(() => {
    if (!active.length) setOpen(false)
  }, [!active.length])
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => {
      if (e.target instanceof Node && !box.current?.contains(e.target)) setOpen(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      setOpen(false)
      box.current?.querySelector<HTMLElement>('.sidePill')?.focus()
    }
    addEventListener('pointerdown', outside, true)
    addEventListener('keydown', escape, true)
    return () => {
      removeEventListener('pointerdown', outside, true)
      removeEventListener('keydown', escape, true)
    }
  }, [open])
  if (!active.length) return null
  const agents = active.filter((x) => x.kind === 'agent').length
  const flows = active.filter((x) => x.kind === 'flow').length
  const rest = active.length - agents - flows
  return (
    <div className="sideWork" ref={box}>
      {open && (
        <ul className="workList" aria-label={tr('beside')}>
          {active.map((task) => {
            const Icon = icons[task.kind]
            const latest = latestOf(task, root)
            return (
              <li key={task.id}>
                <div className="sideTask" data-kind={task.kind}>
                  <button
                    className="sideName"
                    aria-expanded={opens(task) ? undefined : shown === task.id}
                    onClick={() => {
                      if (!opens(task)) return show(shown === task.id ? undefined : task.id)
                      setOpen(false)
                      if (task.tool) openAgent(task.tool)
                    }}
                  >
                    <Icon />
                    <span className="clip">{task.title}</span>
                    {latest && <small className="clip">{latest}</small>}
                  </button>
                  <time className="tabular">{spent(task, now)}</time>
                  <button
                    className="iconButton"
                    data-id="endTask"
                    title={tr('endTask')}
                    onClick={() => void end(task, sid, run)}
                  >
                    <Square />
                  </button>
                </div>
                {shown === task.id && <Output {...{ task, sid, run }} />}
              </li>
            )
          })}
        </ul>
      )}
      <button
        className="sidePill"
        data-id="sideWork"
        aria-expanded={open}
        title={tr('beside')}
        onClick={() => setOpen(!open)}
      >
        <span className="wave" aria-hidden="true">
          {Array.from({ length: 9 }, (_, i) => (
            <i key={i} />
          ))}
        </span>
        {flows > 0 && (
          <span>
            {tr('workflow')} <b>{flows}</b>
          </span>
        )}
        {flows > 0 && agents > 0 && ' · '}
        {agents > 0 && (
          <span>
            {tr('subagent')} <b>{agents}</b>
          </span>
        )}
        {agents + flows > 0 && rest > 0 && ' · '}
        {rest > 0 && (
          <span>
            {tr('didCommand')} <b>{rest}</b>
          </span>
        )}
        {open ? <ChevronDown /> : <ChevronUp />}
      </button>
    </div>
  )
}

/** One subagent or background command, at the place of the conversation where it began. */
export function SideLine({ task, sid, root, run, openAgent }: Omit<Common, 'tasks'> & { task: SideTask }) {
  const [open, setOpen] = useState(false)
  const agent = opens(task)
  const now = useNow(1000, alive(task))
  const Icon = icons[task.kind]
  const latest = alive(task) || task.flow ? latestOf(task, root) : ''
  return (
    <div className="sideLine" data-state={task.state} data-tool={task.tool}>
      <div className="sideTask">
        <button
          className="sideName"
          data-id={agent ? 'openAgent' : 'openOutput'}
          aria-expanded={agent ? undefined : open}
          onClick={() => (agent ? task.tool && openAgent(task.tool) : setOpen(!open))}
        >
          <Icon />
          <span className="clip">{task.flow?.name || task.title}</span>
          {latest && (
            <small className="clip" key={latest}>
              {latest}
            </small>
          )}
        </button>
        {task.uses > 0 && (
          <small className="tabular">
            {tr('tool')} {task.uses}
          </small>
        )}
        <small className="tabular">{spent(task, now)}</small>
        {alive(task) && (
          <button
            className="iconButton"
            data-id="endTask"
            title={tr('endTask')}
            onClick={() => void end(task, sid, run)}
          >
            <Square />
          </button>
        )}
        <State task={task} />
        <ChevronRight className="chevron" data-open={open} />
      </div>
      {open && <Output {...{ task, sid, run }} />}
    </div>
  )
}

/** The whole exchange with one subagent, over the right part of the window. */
export function AgentSheet({
  tool,
  tasks,
  sid,
  root,
  run,
  openAgent,
  close,
  showFile,
  provider
}: Common & {
  tool: string
  close: () => void
  showFile: (path: string) => void
  provider: string
}) {
  const log = useRef<HTMLDivElement>(null)
  const [loaded, setLoaded] = useState<{ tool: string; messages: ChatMessage[] }>()
  const agents = tasks.filter((x) => x.kind === 'agent' && x.tool)
  const at = agents.findIndex((x) => x.tool === tool)
  const task = agents[at]
  const busy = !!task && alive(task)
  const now = useNow(1000, busy)
  const { away, toEnd } = useFollow(log, at)
  useEffect(() => {
    let live = true
    void run('innerSteps', { sid, tool }).then((messages) => {
      if (live && messages) setLoaded({ tool, messages })
    })
    return () => {
      live = false
    }
  }, [sid, tool, tasks])
  const messages = useMemo(() => {
    if (loaded?.tool !== tool) return undefined
    const list = loaded.messages
    // The report arrives as the result of the step, not always as something the subagent said.
    const report = !busy && task?.summary
    if (!report || list.some((m) => m.role === 'assistant' && m.body.trim() === report.trim())) return list
    const last = { id: (list.at(-1)?.id ?? 0) + 1, created: task.ended ?? task.started }
    return [...list, { ...last, sid, role: 'assistant', body: report, provider: null, usage: null }]
  }, [loaded, tool, busy, task?.summary])
  const files = useMemo(() => editedFiles(messages ?? [], root), [messages, root])
  if (!task) return null
  const step = (by: number) => openAgent(agents[(at + by + agents.length) % agents.length].tool!)
  return (
    <Sheet
      id="agentSheet"
      label={tr('subagent') + ' · ' + task.title}
      close={close}
      onKeyDown={(e) => {
        if (agents.length < 2 || !e.altKey || !/^Arrow(Up|Down)$/.test(e.key)) return
        e.preventDefault()
        step(e.key === 'ArrowUp' ? -1 : 1)
      }}
    >
      <header>
        <State task={task} />
        <div className="grow">
          <h2 className="clip">{task.title}</h2>
          <p className="tabular">
            {[
              tr('subagent'),
              task.uses > 0 && tr('tool') + ' ' + task.uses,
              task.tokens && tr('tokens') + ' ' + task.tokens.toLocaleString(locale),
              spent(task, now)
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        {agents.length > 1 && (
          <span className="sheetSteps">
            <button className="iconButton" title={tr('previousOne') + ' ⌥↑'} onClick={() => step(-1)}>
              <ChevronLeft />
            </button>
            <small className="tabular">
              {at + 1}/{agents.length}
            </small>
            <button className="iconButton" title={tr('nextOne') + ' ⌥↓'} onClick={() => step(1)}>
              <ChevronRight />
            </button>
          </span>
        )}
        {busy && (
          <button data-id="endAgent" onClick={() => void end(task, sid, run)}>
            <Square />
            {tr('endTask')}
          </button>
        )}
        <button className="iconButton" data-id="closeSheet" title={tr('close') + ' · esc'} onClick={close}>
          <X />
        </button>
      </header>
      {files.length > 0 && (
        <div className="sheetFiles fileChips">
          <small>{tr('editedFiles')}</small>
          {files.slice(-8).map((file) => (
            <button
              key={file}
              title={file}
              onClick={() => {
                close()
                showFile(file)
              }}
            >
              <FileDiff />
              {file.split('/').pop()}
            </button>
          ))}
        </div>
      )}
      <div className="logBox">
        <div className="log" ref={log} role="log" aria-busy={busy}>
          <div className="column">
            {messages === undefined ? (
              <i className="spinner" />
            ) : messages.length ? (
              <Transcript
                {...{ messages, sid, root, run, busy, tasks, openAgent, provider }}
                showFile={(file) => {
                  close()
                  showFile(file)
                }}
                inner
              />
            ) : (
              <p className="eventLine">{tr(busy ? 'doThinking' : 'empty')}</p>
            )}
          </div>
        </div>
        {away && (
          <button className="toLatest" data-busy={busy} onClick={toEnd}>
            <ArrowDown />
            {tr('latest')}
          </button>
        )}
      </div>
    </Sheet>
  )
}
