import { claudeLimit } from './limits'
import type {
  AgentCommand,
  AgentOptions,
  AgentResult,
  InnerStep,
  Offer,
  Room,
  SideNote,
  SideTask
} from '../../shared/model'
import type { FlowAgent, FlowChange } from '../../core/work/flow'

export type Loose = Record<string, unknown>
export const record = (value: unknown): Loose =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Loose) : {}
export const list = (value: unknown) => (Array.isArray(value) ? value.map(record) : [])
export const text = (value: unknown) => (typeof value === 'string' ? value : '')

const outputOf = ({ content }: Loose) =>
  typeof content === 'string'
    ? content
    : list(content)
        .map((part) => text(part.text))
        .join('\n')
/** Steps of the plan, which Claude Code keeps through small tools instead of reporting them. */
export function planner() {
  const steps = new Map<string, { text: string; state: string }>()
  const open = new Map<string, string>()
  const show = (emit: AgentOptions['emit']) =>
    steps.size &&
    emit(
      JSON.stringify({
        items: [...steps.values()].map((x) => ({
          text: x.text,
          completed: x.state === 'completed',
          active: x.state === 'in_progress'
        }))
      }),
      'plan'
    )
  return {
    /** Whether the tool only keeps the plan, so that it needs no line of its own. */
    use(emit: AgentOptions['emit'], id: string, name: string, input: Loose) {
      if (name === 'TodoWrite') {
        steps.clear()
        list(input.todos).forEach((x, i) =>
          steps.set(String(i), { text: text(x.content), state: text(x.status) })
        )
        show(emit)
      } else if (name === 'TaskCreate') open.set(id, text(input.subject))
      else if (name === 'TaskUpdate') {
        const key = text(input.taskId)
        const step = steps.get(key)
        if (step) {
          if (input.status === 'deleted') steps.delete(key)
          else
            steps.set(key, {
              text: text(input.subject) || step.text,
              state: text(input.status) || step.state
            })
          show(emit)
        }
      } else return ['TaskList', 'TaskGet'].includes(name)
      return true
    },
    result(emit: AgentOptions['emit'], id: string, output: string) {
      const subject = open.get(id)
      if (subject === undefined) return
      open.delete(id)
      const key = /#(\w+)/.exec(output)?.[1]
      if (!key) return
      steps.set(key, { text: subject, state: 'pending' })
      show(emit)
    }
  }
}

/** Claude Code shortens what it remembers when the space runs out, or when it is asked to. */
function compaction(o: Loose, emit: AgentOptions['emit']) {
  const tell = (value: object) => emit(JSON.stringify(value), 'compacted')
  if (o.subtype === 'status' && o.status === 'compacting') tell({ state: 'running' })
  if (o.subtype === 'status' && o.compact_result === 'failed') tell({ state: 'failed' })
  if (o.subtype !== 'compact_boundary') return
  const { pre_tokens: before, post_tokens: after } = record(o.compact_metadata)
  tell({ state: 'done', before, after })
}
/** How full the memory of the conversation is. */
export function roomOf(o: Loose): Room | undefined {
  const { totalTokens: used, maxTokens: max } = o
  if (typeof used !== 'number' || typeof max !== 'number' || max <= 0) return
  const talk = list(o.categories).find((x) => x.id === 'messages')?.tokens
  return { used, max, talk: typeof talk === 'number' ? talk : used }
}
/**
 * Commands that manage the program itself. Shikaki has its own place for each of them. One of them sends the
 * code to a paid service, which nobody should start from a list by accident.
 */
const inward = new Set(
  'agents clear color config effort extra-usage fast focus heapdump import mcp model output-style rename ultrareview usage-credits'.split(
    ' '
  )
)
export const offered = (reply: Loose): AgentCommand[] =>
  list(reply.commands)
    .map((x) => ({
      name: text(x.name),
      description: text(x.description).slice(0, 240),
      hint: text(x.argumentHint).slice(0, 80) || undefined
    }))
    .filter((x) => x.name && !x.name.startsWith('__') && !inward.has(x.name))
    .slice(0, 400)
/** Agents that serve Claude Code itself, or that are what it is without a choice. */
const inner = new Set(['claude', 'statusline-setup', 'claude-code-guide', 'web-fetch'])
/** What can be chosen: the models with their efforts, how it answers and who answers. */
export function offerOf(reply: Loose): Offer {
  const names = (value: unknown) => (Array.isArray(value) ? value : []).map(text).filter(Boolean)
  const efforts: Record<string, string[]> = {}
  const models = new Set<string>()
  for (const x of list(reply.models)) {
    const levels = names(x.supportedEffortLevels)
    // It plans the whole piece of work and has many agents do it. That needs the highest usual effort.
    if (levels.includes('xhigh')) levels.push('ultracode')
    const full = text(x.resolvedModel)
    if (full) models.add(full)
    for (const id of [text(x.value), full]) if (id) efforts[id === 'default' ? '' : id] = levels
  }
  const styles = names(reply.available_output_styles)
  const agents = list(reply.agents).filter((x) => text(x.name) && !inner.has(text(x.name)))
  return {
    models: [...models],
    efforts: models.size ? efforts : undefined,
    traits: [
      { id: 'mode', options: [{ value: 'plan' }] },
      ...(styles.length > 1
        ? [
            {
              id: 'style',
              options: styles.filter((x) => x !== 'default').map((value) => ({ value })),
              standard: text(reply.output_style) || undefined
            }
          ]
        : []),
      ...(agents.length
        ? [
            {
              id: 'agent',
              options: agents.map((x) => ({
                value: text(x.name),
                help: text(x.description).slice(0, 240) || undefined
              }))
            }
          ]
        : [])
    ]
  }
}
const sum = (a: Loose | undefined, b: Loose) =>
  a
    ? Object.fromEntries(
        Object.entries(b).map(([k, v]) => [k, typeof v === 'number' ? v + (Number(a[k]) || 0) : v])
      )
    : b
/** Turns what Claude Code prints into messages. Used for a dialogue and for a single printed answer. */
export function claudeEvents(options: AgentOptions, result: AgentResult, plan = planner()) {
  const { emit } = options
  const quiet = new Set<string>()
  let partial = false
  let used: Loose | undefined
  return (event: unknown) => {
    const o = record(event)
    // A subagent speaks to the agent that sent it, not to the person.
    if (o.parent_tool_use_id) return
    if (text(o.session_id) && result.remote !== o.session_id) {
      result.remote = text(o.session_id)
      options.known?.({ remote: result.remote })
    }
    if (o.type === 'system') compaction(o, emit)
    if (o.type === 'rate_limit_event') options.limits?.(claudeLimit(o.rate_limit_info))
    if (o.type === 'result') {
      const total = o.total_cost_usd
      if (typeof total === 'number' && Number.isFinite(total) && total >= 0) {
        // The number covers the whole conversation, also after it was picked up again.
        const before = options.spent ?? 0
        result.cost = total >= before ? total - before : total
        options.known?.({ total })
      }
      // One turn may close several requests, each with its own count.
      if (o.usage) result.usage = used = sum(used, record(o.usage))
      if (o.is_error) result.failed = true
      else delete result.failed
    }
    if (o.type === 'stream_event') {
      const delta = record(record(o.event).delta)
      if (delta.type === 'text_delta') {
        partial = true
        emit(text(delta.text))
      }
    }
    const message = record(o.message)
    if (o.type === 'user')
      for (const block of list(message.content)) {
        const id = text(block.tool_use_id)
        if (block.type !== 'tool_result' || !id) continue
        const output = outputOf(block)
        plan.result(emit, id, output)
        if (!quiet.delete(id))
          emit(JSON.stringify({ id, output, status: block.is_error ? 'failed' : 'completed' }), 'tool')
      }
    if (o.type !== 'assistant') return
    if (message.usage) result.usage = record(message.usage)
    for (const block of list(message.content)) {
      if (block.type === 'tool_use') {
        const id = text(block.id)
        const input = record(block.input)
        if (plan.use(emit, id, text(block.name), input)) {
          quiet.add(id)
          continue
        }
        // The plan itself is what the person reads and decides on.
        if (block.name === 'ExitPlanMode' && options.access !== 'read' && text(input.plan)) {
          quiet.add(id)
          emit(text(input.plan))
          continue
        }
        emit(JSON.stringify({ ...block, status: 'running' }), 'tool')
      } else if (block.type === 'text') {
        if (!partial) emit(text(block.text))
      } else if (text(block.thinking).trim())
        // The rest of a thought is sealed and only means something to Claude Code.
        emit(JSON.stringify({ type: block.type, thinking: block.thinking }), 'tool')
    }
  }
}

const states: Record<string, SideTask['state']> = {
  completed: 'done',
  failed: 'failed',
  killed: 'stopped',
  stopped: 'stopped'
}
const kinds: Record<string, SideTask['kind']> = {
  local_bash: 'command',
  local_agent: 'agent',
  local_workflow: 'flow'
}
const count = (value: unknown) => (typeof value === 'number' ? value : undefined)
function flowAgent(x: Loose): Partial<FlowAgent> & { index: number } {
  const said = text(x.state)
  const started = count(x.startedAt)
  const state =
    said === 'done'
      ? 'done'
      : /err|fail/.test(said)
        ? 'failed'
        : /skip|stop|kill|cancel|abort/.test(said)
          ? 'stopped'
          : started
            ? 'running'
            : 'waiting'
  const lasted = count(x.durationMs)
  return {
    index: Number(x.index) || 0,
    label: text(x.label).slice(0, 200) || text(x.promptPreview).slice(0, 80) || '#' + x.index,
    phase: Number(x.phaseIndex) || 0,
    state,
    id: text(x.agentId) || undefined,
    model: text(x.model) || undefined,
    started,
    ended: started !== undefined && lasted !== undefined ? started + lasted : undefined,
    tokens: count(x.tokens),
    uses: count(x.toolCalls),
    doing:
      [text(x.lastToolName), text(x.lastToolSummary)].filter(Boolean).join(' · ').slice(0, 300) || undefined,
    prompt: text(x.promptPreview).slice(0, 600) || undefined,
    result: (text(x.error) || text(x.resultPreview)).slice(0, 600) || undefined
  }
}
/** Progress arrives either whole or as the bare number of steps of one agent. */
function flowOf(o: Loose): FlowChange | undefined {
  const progress = list(o.workflow_progress)
  const calls = list(o.workflow_agent_tool_calls)
  if (o.subtype !== 'task_started' && !progress.length && !calls.length) return
  return {
    name: text(o.workflow_name) || undefined,
    script: (o.subtype === 'task_started' && text(o.prompt)) || undefined,
    phases: progress
      .filter((x) => x.type === 'workflow_phase')
      .map((x) => ({ index: Number(x.index) || 0, title: text(x.title) })),
    agents: [
      ...progress.filter((x) => x.type === 'workflow_agent').map(flowAgent),
      ...calls.map((x) => ({ index: Number(x.index) || 0, uses: count(x.toolCalls) }))
    ]
  }
}
/** The answer to the step that began a workflow says how to find it again. */
export function flowPlace(o: Loose): SideNote | undefined {
  const { taskId, taskType, runId, transcriptDir } = record(o.tool_use_result)
  if (taskType !== 'local_workflow' || !text(taskId)) return
  return {
    id: text(taskId),
    flow: { run: text(runId) || undefined, place: text(transcriptDir) || undefined }
  }
}
/** What a note of Claude Code says about work beside the answer. */
export function sideTasks(o: Loose): SideNote[] {
  const id = text(o.task_id)
  if (o.subtype === 'background_tasks_changed')
    return list(o.tasks).map((x) => ({
      id: text(x.task_id),
      kind: kinds[text(x.task_type)] ?? 'other',
      title: text(x.description),
      aside: true
    }))
  if (!id) return []
  if (o.subtype === 'task_started') {
    // A command the agent waits for is a step like any other.
    const flow = o.task_type === 'local_workflow'
    if (o.task_type !== 'local_agent' && !flow && !o.is_backgrounded) return []
    return [
      {
        id,
        kind: kinds[text(o.task_type)] ?? 'other',
        title: text(o.description),
        tool: text(o.tool_use_id) || null,
        // Nobody waits for a workflow. It reports when it is over.
        aside: flow || !!o.is_backgrounded,
        ...(flow && { flow: flowOf(o) })
      }
    ]
  }
  const usage = record(o.usage)
  const patch = record(o.patch)
  const state = states[text(o.status) || text(patch.status)]
  return [
    {
      id,
      ...(state && { state }),
      ...(patch.is_backgrounded === true && { aside: true }),
      ...(o.subtype === 'task_notification' && { summary: text(o.summary) || undefined }),
      tokens: count(usage.total_tokens),
      uses: count(usage.tool_uses),
      flow: flowOf(o)
    }
  ]
}
/** What a subagent said or did, one entry for each part. */
export function innerSteps(o: Loose): InnerStep[] {
  const tool = text(o.parent_tool_use_id)
  const { content } = record(o.message)
  if (!tool || !['assistant', 'user'].includes(text(o.type))) return []
  if (typeof content === 'string')
    return [{ tool, role: o.type === 'user' ? 'user' : 'assistant', body: content }]
  return list(content).flatMap((block): InnerStep[] => {
    if (block.type === 'text' && text(block.text).trim())
      return [{ tool, role: o.type === 'user' ? 'user' : 'assistant', body: text(block.text) }]
    if (block.type === 'tool_use')
      return [
        { tool, role: 'tool', key: text(block.id), body: JSON.stringify({ ...block, status: 'running' }) }
      ]
    if (block.type !== 'tool_result') return []
    const output = outputOf(block)
    const status = block.is_error ? 'failed' : 'completed'
    return [{ tool, role: 'tool', key: text(block.tool_use_id), body: JSON.stringify({ output, status }) }]
  })
}
