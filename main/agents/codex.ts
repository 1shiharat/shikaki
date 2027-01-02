import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import { forCodex, type ServerPlan } from '../../core/agents/servers'
import { goalOrder, type Goal } from '../../core/work/goal'
import { release } from '../../shared/identity'
import type {
  AgentCommand,
  AgentOptions,
  AgentResult,
  Attachment,
  Cause,
  GoalNews,
  ToolReply
} from '../../shared/model'
import type { ToolSource } from '../../shared/servers'
import { launchAgent, stopTree } from '../system/launch'
import { attached, lead } from './attached'
import { list, record, text, type Loose } from './claude'
import { codexUsage } from './limits'
import type { Addition, Reports, Resident } from './residents'
import type { Access } from '../../shared/catalog'

/** Reading only and doing everything leave nothing to ask about. */
const modes = {
  read: { approvalPolicy: 'never', sandbox: 'read-only' },
  edit: { approvalPolicy: 'on-request', sandbox: 'workspace-write' },
  full: { approvalPolicy: 'never', sandbox: 'danger-full-access' }
} as const
const own: AgentCommand[] = [
  { name: 'compact', description: 'Summarize the conversation to make space' },
  { name: 'goal', description: 'Keep working, round after round, until the goal is reached', hint: '<goal>' },
  {
    name: 'review',
    description: 'Review changes and list what should be fixed',
    hint: '[branch <name>|commit <sha>]'
  }
]
/** How much of what a running command prints stays readable. */
const longest = 8000
/** What Codex is told once the person approved its plan. */
const goAhead = 'Implement the plan.'

export const codexKey = ({ thread: t, isolated, sealed, env, tools, servers }: AgentOptions) =>
  JSON.stringify([
    'codex',
    t.root,
    !!isolated,
    !!sealed,
    env?.CODEX_HOME ?? '',
    tools?.version ?? '',
    servers?.version ?? ''
  ])

/** Codex does not speak the older way of servers. */
const spoken = ({ plan }: { plan: ServerPlan }) => plan.kind !== 'url' || plan.transport !== 'sse'

/** Codex wraps every command in a login shell. The person only cares about the inner part. */
export function innerCommand(command: string) {
  const inner = /^(?:\/\S+\/)?(?:ba|z|da)?sh -l?c (['"]?)([\s\S]*)\1$/.exec(command.trim())
  return (inner?.[2] || command).trim()
}
/** Splits a patch into what was there and what replaces it. */
export function sides({ kind, diff }: Loose) {
  const type = text(record(kind).type) || text(kind)
  const patch = text(diff)
  if (type === 'add') return { oldText: '', newText: patch }
  if (type === 'delete') return { oldText: patch, newText: '' }
  const lines = patch.split('\n').filter((x) => !/^(@@|---|\+\+\+|\\ )/.test(x))
  const side = (skip: string) =>
    lines
      .filter((x) => !x.startsWith(skip))
      .map((x) => x.slice(1))
      .join('\n')
  return { oldText: side('+'), newText: side('-') }
}
const goalStates: Record<string, Goal['state'] | 'done'> = {
  active: 'active',
  paused: 'paused',
  blocked: 'blocked',
  usageLimited: 'limited',
  budgetLimited: 'limited',
  complete: 'done'
}
/** What to look at, from the words after the command. */
export function reviewTarget(words: string) {
  const [, kind, name, rest] = /^(branch|commit)\s+(\S+)\s*([\s\S]*)$/.exec(words) ?? []
  if (kind === 'branch' && !rest) return { type: 'baseBranch', branch: name }
  if (kind === 'commit') return { type: 'commit', sha: name, title: rest || null }
  return words ? { type: 'custom', instructions: words } : { type: 'uncommittedChanges' }
}
const states: Record<string, string> = { inProgress: 'running', declined: 'failed', interrupted: 'cancelled' }

/** One step of Codex in the shape the conversation keeps. Nothing for what is told in another way. */
export function stepOf(item: Loose): { kind: 'tool' | 'diff'; body: Loose } | undefined {
  const { id } = item
  const status = states[text(item.status)] ?? (text(item.status) || 'completed')
  const tool = (body: Loose) => ({ kind: 'tool' as const, body: { id, status, ...body } })
  switch (item.type) {
    case 'commandExecution':
      return tool({
        type: 'command_execution',
        command: text(item.command),
        output: text(item.aggregatedOutput).slice(-100000),
        exit_code: item.exitCode ?? undefined
      })
    case 'fileChange': {
      const changes = list(item.changes).map((x) => ({
        path: text(x.path),
        kind: text(record(x.kind).type),
        diff: text(x.diff).slice(0, 100000)
      }))
      return { kind: 'diff', body: { id, type: 'file_change', status, changes } }
    }
    case 'mcpToolCall': {
      const parts = list(record(item.result).content).map((x) => text(x.text) || JSON.stringify(x))
      return tool({
        type: 'mcp_tool_call',
        name: `mcp__${text(item.server)}__${text(item.tool)}`,
        input: item.arguments,
        output: text(record(item.error).message) || parts.join('\n').slice(0, 100000)
      })
    }
    case 'dynamicToolCall':
      // Only Shikaki brings tools of this kind.
      return tool({
        type: 'mcp_tool_call',
        name: 'mcp__shikaki__' + text(item.tool),
        input: item.arguments,
        output: list(item.contentItems)
          .map((x) => text(x.text))
          .filter(Boolean)
          .join('\n')
          .slice(0, 100000)
      })
    case 'webSearch': {
      const action = record(item.action)
      const query = text(item.query) || text(action.query) || text(action.url)
      return tool({ type: 'web_search', name: 'web_search', input: { query } })
    }
    case 'imageView':
      return tool({ type: 'tool_call', name: 'read', input: { path: text(item.path) } })
    case 'imageGeneration':
      return tool({ type: 'tool_call', name: 'image', output: text(item.savedPath) })
    case 'reasoning': {
      const thought = [item.summary, item.content]
        .map((x) => (Array.isArray(x) ? x.filter((y) => typeof y === 'string').join('\n\n') : ''))
        .find(Boolean)
      return thought ? tool({ type: 'reasoning', text: thought }) : undefined
    }
    case 'collabAgentToolCall':
      // Waiting for the others is told by their own lines.
      if (['wait', 'listAgents', 'spawnAgent'].includes(text(item.tool))) return
      // Everything else is a word to an agent that has its line already.
      return tool({
        type: 'tool_call',
        name: text(item.tool),
        input: { description: text(item.prompt).slice(0, 2000) }
      })
  }
}

type Turn = {
  options: AgentOptions
  result: AgentResult
  id: string
  added: Map<string, () => void>
  /** Whether something was said that a new message has to follow, not continue. */
  said: boolean
  /** Messages that already arrived piece by piece. */
  streamed: Set<string>
  /** Used before this request, over the whole conversation. */
  base?: Loose
  trouble: string
  end: (error?: Error) => void
}
type Running = { item: Loose; output: string; stopped?: boolean }
type Helper = { tool: string; turn: string; last: string }

/** One Codex process that stays with its conversation and asks before it leaves its sandbox. */
export class CodexDialogue implements Resident {
  readonly key: string
  readonly closed: Promise<number | string>
  readonly tasks = new Set<string>()
  /** Codex has no moments of its own. */
  readonly timers = new Map<string, never>()
  used = Date.now()
  over = false
  stale = false
  forgotten = false
  remote: string | null
  private readonly child
  private readonly ready: Promise<void>
  private readonly replies = new Map<number, (reply: Loose) => void>()
  private readonly asking = new Map<number | string, AbortController>()
  /** Steps that began and did not end, also after the answer that began them. */
  private readonly running = new Map<string, Running>()
  /** Subagents by their own conversation. */
  private readonly helpers = new Map<string, Helper>()
  private readonly skills = new Map<string, string>()
  private folder: Loose = {}
  private standard = ''
  private turn?: Turn
  private count = 0
  private filled = 0
  private filledBefore = 0
  private errors = ''
  /** The access, model and effort that Codex was last told. */
  private told = ''
  /** What Codex works toward, and for how many rounds. */
  private aim?: Goal
  private rounds = 0
  /** Whether Codex was told to plan before it does anything, and what it planned. */
  private planning = false
  private planned = ''
  /** A round that Codex began by itself, until somebody reads it. */
  private early: { method: string; p: Loose; id?: number | string }[] = []
  private stopping?: Promise<void>
  /** The servers of tools it began with, and those of them it could not reach. */
  private readonly given: string[]
  private readonly strange: string[]
  private readonly unreached = new Set<string>()

  constructor(
    options: AgentOptions,
    program: string,
    private readonly listener: Reports
  ) {
    const { thread: t } = options
    this.key = codexKey(options)
    this.given = options.servers?.list.map((x) => x.name) ?? []
    this.strange = options.servers?.list.filter((x) => !spoken(x)).map((x) => x.name) ?? []
    this.remote = t.remote
    this.child = launchAgent(program, ['-c', 'features.fast_mode=false', 'app-server'], {
      cwd: t.root,
      env: options.env ?? process.env
    })
    const ended = new Promise<number | string>((resolve) => {
      this.child.on('error', (e) => resolve(e.message))
      this.child.on('close', (code) => resolve(code ?? 1))
    })
    this.child.stderr.on('data', (part) => (this.errors = (this.errors + part).slice(-1500)))
    this.child.stdin.on('error', () => {})
    this.closed = this.listen().then(async () => {
      const code = await ended
      await this.stopping
      this.over = true
      this.tasks.clear()
      for (const withdrawn of this.asking.values()) withdrawn.abort()
      this.asking.clear()
      for (const reply of this.replies.values()) reply({ error: { message: '' } })
      this.replies.clear()
      this.turn?.end(Error(this.turn.trouble || this.errors || String(code)))
      return code
    })
    this.ready = this.begin(options)
    this.ready.catch(() => undefined)
  }
  async usage() {
    await this.ready
    return codexUsage(await this.call('account/rateLimits/read', null))
  }
  async sources(): Promise<ToolSource[]> {
    await this.ready
    const reply = await this.call('mcpServerStatus/list', {
      threadId: this.remote,
      detail: 'toolsAndAuthOnly'
    })
    const states: Record<string, ToolSource['state']> = {
      connected: 'on',
      notStarted: 'wait',
      starting: 'wait',
      authenticationRequired: 'login',
      disabled: 'off'
    }
    const found = list(reply.data).map((x) => ({
      name: text(x.name),
      state:
        x.authStatus === 'notLoggedIn' ? ('login' as const) : (states[text(x.runtimeStatus)] ?? 'failed'),
      trouble: text(x.toolsError).slice(0, 500) || undefined,
      tools: Object.keys(record(x.tools)),
      own: this.given.includes(text(x.name))
    }))
    return [
      ...found,
      ...this.strange.map((name) => ({
        name,
        state: 'off' as const,
        trouble: 'SSE',
        tools: [],
        own: true
      }))
    ]
  }
  async relink() {
    // Codex only knows how to try all of them again.
    await this.call('config/mcpServer/reload', {})
  }
  get resting() {
    return !this.turn && !this.awake
  }
  get awake(): Cause | false {
    return !this.over && !this.turn && this.early.length > 0 && 'goal'
  }
  get steers() {
    return !!this.turn?.id && !this.over && !this.turn.options.signal.aborted
  }

  private async begin(options: AgentOptions) {
    const { thread: t, access } = options
    await this.call('initialize', {
      clientInfo: { name: 'shikaki', title: 'Shikaki', version: release },
      capabilities: { experimentalApi: true }
    })
    this.write({ method: 'initialized' })
    const known = record((await this.call('config/read', { cwd: t.root }).catch(() => ({}) as Loose)).config)
    const folder = record(known.sandbox_workspace_write)
    this.folder = {
      writableRoots: Array.isArray(folder.writable_roots) ? folder.writable_roots : [],
      networkAccess: folder.network_access === true,
      excludeTmpdirEnvVar: folder.exclude_tmpdir_env_var === true,
      excludeSlashTmp: folder.exclude_slash_tmp === true
    }
    // Rules may keep tools from outside away. Codex has no switch for all of them at once.
    const servers = Object.keys(record(known.mcp_servers)).map((name) => [name, { enabled: false }])
    const given = (options.servers?.list ?? [])
      .filter(spoken)
      .map(({ name, plan }) => [name, forCodex(name, plan)])
    const start = {
      cwd: t.root,
      ...modes[access],
      approvalsReviewer: 'user',
      serviceTier: 'default',
      ...(t.model && { model: t.model }),
      ...((options.isolated || options.sealed) && {
        config: {
          mcp_servers: Object.fromEntries(servers),
          ...(options.sealed && { web_search: 'disabled', 'features.apps': false })
        }
      }),
      // They join those of the person's own settings. This way no file and no list of programs shows a key.
      ...(given.length &&
        !options.isolated &&
        !options.sealed && { config: { mcp_servers: Object.fromEntries(given) } })
    }
    const reply = await (t.remote
      ? this.call(options.fork ? 'thread/fork' : 'thread/resume', {
          ...start,
          threadId: t.remote,
          excludeTurns: true
        }).catch((e) => {
          this.forgotten = /no rollout|not found|no thread|unknown thread/i.test(String(e))
          throw e
        })
      : this.call('thread/start', {
          ...start,
          ...(options.tools && {
            dynamicTools: options.tools.list.map(({ late: _, ...x }) => ({ type: 'function', ...x }))
          })
        }))
    this.remote = text(record(reply.thread).id)
    this.standard = text(reply.model)
    void this.offer(options)
    if (t.remote) await this.recall(options)
  }
  /** Codex goes on with a goal as soon as it opens the conversation. The person decides that here. */
  private async recall({ goal, body }: AgentOptions) {
    const reply = await this.call('thread/goal/get', { threadId: this.remote }).catch(() => ({}) as Loose)
    const found = record(reply.goal)
    if (!text(found.objective)) return
    this.rounds = goal && goal.text === found.objective ? goal.rounds : 0
    if (goal?.state === 'gone') {
      await this.call('thread/goal/clear', { threadId: this.remote })
      this.listener.goal(null)
    } else if (found.status === 'active' && goalOrder(body)?.act !== 'resume')
      await this.call('thread/goal/set', { threadId: this.remote, origin: 'user', status: 'paused' })
  }
  private async offer({ thread: t, commands, offer }: AgentOptions) {
    void this.call('model/list', {})
      .then((reply) => {
        const models = list(reply.data).filter((x) => !x.hidden && text(x.model))
        const efforts = models.map((x) => [
          text(x.model),
          list(x.supportedReasoningEfforts).map((y) => text(y.reasoningEffort))
        ])
        const usual = models.findIndex((x) => x.isDefault)
        if (usual >= 0) efforts.push(['', efforts[usual][1]])
        offer?.({
          models: models.map((x) => text(x.model)),
          efforts: models.length ? Object.fromEntries(efforts) : undefined,
          traits: [{ id: 'mode', options: [{ value: 'plan' }] }]
        })
      })
      .catch(() => undefined)
    const reply = await this.call('skills/list', { cwds: [t.root] }).catch(() => ({}) as Loose)
    const skills = list(reply.data)
      .flatMap((x) => list(x.skills))
      .filter((x) => x.enabled !== false && text(x.name))
    // The commands of Codex itself come first.
    for (const { name } of own) skills.splice(0, skills.length, ...skills.filter((x) => x.name !== name))
    for (const x of skills) this.skills.set(text(x.name), text(x.path))
    commands?.([
      ...own,
      ...skills.map((x) => ({ name: text(x.name), description: text(x.description).slice(0, 240) }))
    ])
  }

  async take(options: AgentOptions, own = false): Promise<AgentResult> {
    const { signal } = options
    const result: AgentResult = {}
    if (own && !this.early.length) return result
    return new Promise((resolve, reject) => {
      const turn: Turn = {
        options,
        result,
        id: '',
        added: new Map(),
        said: false,
        streamed: new Set(),
        trouble: '',
        end: (error) => {
          if (this.turn !== turn) return
          this.turn = undefined
          this.used = Date.now()
          signal.removeEventListener('abort', stop)
          this.keep()
          this.listener.settled(error || signal.aborted ? 'stopped' : 'done')
          if (error) reject(error)
          else resolve(result)
        }
      }
      const stop = () => this.interrupt(turn)
      this.turn = turn
      if (this.over) return turn.end(Error(this.errors || 'Closed'))
      signal.addEventListener('abort', stop, { once: true })
      if (signal.aborted) stop()
      // Rounds toward a goal begin without a request, so that a choice has to reach Codex before them.
      const settle = (access: Access) => void this.settle(options, access).catch(() => undefined)
      options.follow?.((access) => this.aim?.state === 'active' && settle(access))
      const early = this.early
      this.early = []
      if (own) {
        for (const { method, p, id } of early)
          if (id === undefined) this.hear(method, p)
          else this.reply(id, method, p)
        if (this.turn !== turn) return
        settle(options.access)
        options.begun?.()
        return
      }
      this.start(turn).catch((e: unknown) => turn.end(e instanceof Error ? e : Error(String(e))))
    })
  }
  private policy(access: Access) {
    return {
      read: { type: 'readOnly', networkAccess: false },
      edit: { type: 'workspaceWrite', ...this.folder },
      full: { type: 'dangerFullAccess' }
    }[access]
  }
  /** Tells Codex how to work when no request carries that along. */
  private async settle({ thread: t }: AgentOptions, access: Access) {
    const words = JSON.stringify([access, t.model, t.effort])
    if (this.told === words) return
    this.told = words
    await this.call('thread/settings/update', {
      threadId: this.remote,
      approvalPolicy: modes[access].approvalPolicy,
      sandboxPolicy: this.policy(access),
      serviceTier: 'default',
      ...(t.model || this.standard ? { model: t.model || this.standard } : {}),
      ...(t.effort && { effort: t.effort })
    })
  }
  /** Begins, resumes or ends a goal. Codex answers with a round when there is something to do. */
  private async pursue(turn: Turn, order: NonNullable<ReturnType<typeof goalOrder>>) {
    const { options } = turn
    const { goal, access } = options
    const threadId = this.remote
    if (order.act === 'set' || order.act === 'resume') {
      await this.settle(options, access)
      const text = order.act === 'set' ? order.text : undefined
      if (text) {
        this.rounds = 0
        // What the last goal used would otherwise count against this one.
        await this.call('thread/goal/clear', { threadId }).catch(() => undefined)
      }
      const budget = goal && (!text || goal.text === text) ? goal.budget : undefined
      await this.call('thread/goal/set', {
        threadId,
        origin: 'user',
        status: 'active',
        ...(text && { objective: text, tokenBudget: budget ?? null })
      })
      return
    }
    if (order.act !== 'show') await this.goal(order.act)
    this.news(turn, { ...goal, event: order.act === 'clear' ? 'cleared' : 'paused' })
    turn.end()
  }
  private news(turn: Turn, news: GoalNews) {
    turn.options.emit(JSON.stringify(news), 'goal')
  }
  async goal(act: 'pause' | 'clear') {
    if (this.over) return false
    const threadId = this.remote
    try {
      if (act === 'clear') await this.call('thread/goal/clear', { threadId })
      else await this.call('thread/goal/set', { threadId, origin: 'user', status: 'paused' })
      return true
    } catch {
      return false
    }
  }
  private async start(turn: Turn) {
    const { access, body, images, known, chosen, thread: t } = turn.options
    await this.ready
    if (this.turn !== turn || turn.options.signal.aborted) return turn.end()
    turn.result.remote = this.remote!
    known?.({ remote: this.remote! })
    if (body.trim() === '/compact') {
      this.filledBefore = this.filled
      await this.call('thread/compact/start', { threadId: this.remote })
      return
    }
    const order = goalOrder(body)
    if (order) return this.pursue(turn, order)
    const review = /^\/review(?:\s+([\s\S]*))?$/.exec(body.trim())
    if (review) {
      await this.settle(turn.options, access)
      await this.call('review/start', {
        threadId: this.remote,
        target: reviewTarget((review[1] ?? '').trim())
      })
      return
    }
    await this.request(
      turn,
      this.input(lead(turn.options, !t.remote) + body, images),
      chosen?.mode === 'plan'
    )
  }
  private async request(turn: Turn, input: object[], plan: boolean) {
    const { thread: t, access } = turn.options
    this.told = JSON.stringify([access, t.model, t.effort])
    // The mode stays with the conversation, so that leaving it has to be said as well.
    const mode = plan ? 'plan' : this.planning ? 'default' : undefined
    this.planning = plan
    this.planned = ''
    const reply = await this.call('turn/start', {
      threadId: this.remote,
      clientUserMessageId: randomUUID(),
      input,
      approvalPolicy: modes[access].approvalPolicy,
      sandboxPolicy: this.policy(access),
      serviceTier: 'default',
      model: t.model || this.standard || null,
      effort: t.effort || null,
      ...(mode && {
        collaborationMode: {
          mode,
          settings: {
            model: t.model || this.standard,
            reasoning_effort: t.effort || null,
            developer_instructions: null
          }
        }
      })
    })
    turn.id ||= text(record(reply.turn).id)
    if (turn.options.signal.aborted) this.interrupt(turn)
  }
  private input(body: string, images: Attachment[]) {
    const [, name, rest] = /^\/([\w:.-]+)(\s[\s\S]*)?$/.exec(body) ?? []
    const path = this.skills.get(name)
    return [
      ...(path ? [{ type: 'skill', name, path }] : []),
      { type: 'text', text: path ? '$' + name + (rest ?? '') : body, text_elements: [] },
      ...images.map((x) => ({ type: 'image', url: `data:${x.mime};base64,${x.data}` }))
    ]
  }

  steer({ body, files, read }: Addition) {
    const { turn } = this
    if (!turn || !this.steers) return
    const key = randomUUID()
    const whole = attached(body, files)
    turn.added.set(key, read)
    void this.call('turn/steer', {
      threadId: this.remote,
      expectedTurnId: turn.id,
      clientUserMessageId: key,
      input: this.input(whole.body, whole.images)
    }).catch(() => turn.added.delete(key))
    return key
  }
  /** Codex reads an addition as soon as it takes it, so there is nothing to take back. */
  async withdraw(key: string) {
    return !this.turn?.added.has(key)
  }
  async output(task: string) {
    return this.running.get(task)?.output ?? ''
  }
  async endTask(task: string) {
    const helper = this.helpers.get(task)
    const command = this.running.get(task)
    if (command) command.stopped = true
    try {
      if (helper) await this.call('turn/interrupt', { threadId: task, turnId: helper.turn })
      else if (command)
        await this.call('thread/backgroundTerminals/terminate', {
          threadId: this.remote,
          processId: text(command.item.processId)
        })
      return !!(helper || command)
    } catch {
      return false
    }
  }
  close(grace = 700) {
    // Otherwise it would go on by itself as soon as the conversation is opened again.
    if (!this.over && this.aim?.state === 'active') void this.goal('pause')
    this.over = true
    this.stopping ??= stopTree(this.child, grace, () => this.child.stdin.end())
    return this.closed
  }
  private interrupt(turn: Turn) {
    turn.added.clear()
    if (this.aim?.state === 'active') void this.goal('pause')
    if (turn.id)
      void this.call('turn/interrupt', { threadId: this.remote, turnId: turn.id }).catch(() => undefined)
    // What runs in the background stays. Only a process that does not listen has to go.
    setTimeout(() => this.turn === turn && void this.close(0), 2500).unref()
  }
  /** Commands that outlive the answer go on beside it. */
  private keep() {
    for (const [id, { item }] of this.running) {
      if (item.type !== 'commandExecution') this.running.delete(id)
      if (item.type !== 'commandExecution' || this.tasks.has(id) || this.over) continue
      this.tasks.add(id)
      const title = innerCommand(text(item.command)).split('\n')[0]
      this.listener.task({ id, kind: 'command', title, tool: id, aside: true })
    }
  }

  private write(value: object) {
    return this.child.stdin.writable && (this.child.stdin.write(JSON.stringify(value) + '\n'), true)
  }
  private call(method: string, params: object | null) {
    const id = ++this.count
    return new Promise<Loose>((resolve, reject) => {
      this.replies.set(id, (reply) => {
        if (reply.error) reject(Error(text(record(reply.error).message) || this.errors || method))
        else resolve(record(reply.result))
      })
      if (this.write({ id, method, params })) return
      this.replies.delete(id)
      reject(Error(this.errors || 'Closed'))
    })
  }
  private async listen() {
    for await (const line of createInterface({ input: this.child.stdout })) {
      let o: Loose
      try {
        o = record(JSON.parse(line))
      } catch {
        continue
      }
      const id = typeof o.id === 'number' || typeof o.id === 'string' ? o.id : undefined
      if (typeof o.method !== 'string') {
        this.replies.get(Number(id))?.(o)
        this.replies.delete(Number(id))
      } else if (id !== undefined) this.reply(id, o.method, record(o.params))
      else this.hear(o.method, record(o.params))
    }
  }

  private hear(method: string, p: Loose) {
    if (method === 'serverRequest/resolved') {
      this.asking.get(p.requestId as number | string)?.abort()
      return
    }
    if (method === 'account/rateLimits/updated')
      return this.turn?.options.limits?.(codexUsage(p)?.limits ?? [])
    if (method === 'item/commandExecution/outputDelta') {
      const found = this.running.get(text(p.itemId))
      if (found) found.output = (found.output + text(p.delta)).slice(-longest)
      return
    }
    if (method === 'mcpServer/startupStatus/updated') {
      const name = text(p.name)
      if (!this.given.includes(name) || p.status === 'starting') return
      if (p.status === 'failed') this.unreached.add(name)
      else this.unreached.delete(name)
      return this.listener.unlinked([...this.unreached])
    }
    const thread = text(p.threadId)
    if (thread && thread !== this.remote) return this.follow(thread, method, p)
    const item = record(p.item)
    const { turn } = this
    // A command from before may end at any time.
    if (method === 'item/completed' && this.tasks.has(text(item.id))) return this.ended(item)
    if (method === 'thread/goal/updated') return this.toward(record(p.goal))
    if (method === 'thread/goal/cleared') {
      this.aim = undefined
      return this.listener.goal(null)
    }
    if (!turn) {
      if (method !== 'turn/started' && !this.early.length) return
      this.early.push({ method, p })
      if (this.early.length === 1) this.listener.woke()
      return
    }
    if (method === 'turn/started') turn.id = text(record(p.turn).id)
    else if (method === 'item/agentMessage/delta') this.say(turn, text(p.itemId), text(p.delta))
    else if (method === 'item/started') this.began(turn, item)
    else if (method === 'item/completed') this.finished(turn, item)
    else if (method === 'thread/tokenUsage/updated') this.meter(turn, record(p.tokenUsage))
    else if (method === 'turn/plan/updated') {
      const done: Record<string, string> = { inProgress: 'in_progress' }
      const lines = list(p.plan).map((x) => (done[text(x.status)] ?? text(x.status)) + ' · ' + text(x.step))
      if (lines.length) turn.options.emit(lines.join('\n'), 'plan')
    } else if (method === 'error' && !p.willRetry)
      turn.trouble = text(record(p.error).message) || turn.trouble
    else if (method === 'turn/completed') {
      const { status, error } = record(p.turn)
      const failed = status === 'failed' || status === 'interrupted'
      if (this.aim?.state === 'active' && !failed) this.listener.goal({ rounds: ++this.rounds })
      if (!failed && this.planned) return void this.approve(turn)
      turn.end(
        failed ? Error(text(record(error).message) || turn.trouble || text(status) || 'Codex') : undefined
      )
    }
  }
  /** A plan is put to the person. Codex goes on with it as part of the same answer. */
  private async approve(turn: Turn) {
    const { ask, planned, signal } = turn.options
    const card = { toolCallId: 'plan', name: 'ExitPlanMode' }
    const yes = (await ask('permission', card, ['approvePlan'])) === 0
    if (this.turn !== turn) return
    if (!yes || signal.aborted) return turn.end()
    planned?.()
    turn.id = ''
    await this.request(turn, this.input(goAhead, []), false).catch((e: unknown) =>
      turn.end(e instanceof Error ? e : Error(String(e)))
    )
  }
  /** Codex tells how far a goal is after each round. */
  private toward(o: Loose) {
    const state = goalStates[text(o.status)] ?? 'active'
    const number = (value: unknown) => (typeof value === 'number' ? value : undefined)
    const same = this.aim?.text === o.objective ? this.aim : undefined
    const goal: Goal = {
      text: text(o.objective),
      state: state === 'done' ? 'active' : state,
      rounds: this.rounds,
      tokens: number(o.tokensUsed),
      budget: number(o.tokenBudget),
      seconds: number(o.timeUsedSeconds)
    }
    const before = same?.state
    this.aim = goal
    if (state !== 'done') this.listener.goal(goal)
    if (state === before || !this.turn) return
    if (state === 'done') {
      this.aim = undefined
      this.listener.goal(null)
      this.news(this.turn, { ...goal, rounds: this.rounds + 1, event: 'done' })
    } else if (state === 'blocked' || state === 'limited') this.news(this.turn, { ...goal, event: state })
  }
  private say(turn: Turn, id: string, part: string) {
    if (!part) return
    if (turn.said && !turn.streamed.has(id)) turn.options.emit('', 'next')
    turn.streamed.add(id)
    turn.said = true
    turn.options.emit(part)
  }
  private began(turn: Turn, item: Loose) {
    const id = text(item.id)
    if (item.type === 'userMessage') {
      const read = turn.added.get(text(item.clientId))
      turn.added.delete(text(item.clientId))
      return read?.()
    }
    if (item.type === 'contextCompaction') {
      this.filledBefore ||= this.filled
      return turn.options.emit('{"state":"running"}', 'compacted')
    }
    if (item.type === 'subAgentActivity') return this.helped(turn, item)
    if (['commandExecution', 'fileChange'].includes(text(item.type)))
      this.running.set(id, { item, output: '' })
    const step = stepOf(item)
    if (!step || step.kind === 'diff' || item.type === 'reasoning') return
    turn.options.emit(JSON.stringify(step.body), 'tool')
  }
  private finished(turn: Turn, item: Loose) {
    const id = text(item.id)
    this.running.delete(id)
    if (item.type === 'agentMessage') {
      if (!turn.streamed.has(id)) this.say(turn, id, text(item.text))
      return
    }
    if (item.type === 'plan') {
      this.planned = text(item.text).trim()
      if (this.planned) this.say(turn, id, this.planned)
      return
    }
    if (item.type === 'contextCompaction') {
      const [before, after] = [this.filledBefore || undefined, this.filled || undefined]
      this.filledBefore = 0
      return turn.options.emit(JSON.stringify({ state: 'done', before, after }), 'compacted')
    }
    if (item.type === 'subAgentActivity') return
    const step = stepOf(item)
    if (step) turn.options.emit(JSON.stringify(step.body), step.kind)
  }
  private meter(turn: Turn, usage: Loose) {
    const total = record(usage.total)
    const last = record(usage.last)
    const n = (value: unknown) => (typeof value === 'number' ? value : 0)
    turn.base ??= {
      input: n(total.inputTokens) - n(last.inputTokens),
      output: n(total.outputTokens) - n(last.outputTokens)
    }
    turn.result.usage = {
      input_tokens: n(total.inputTokens) - n(turn.base.input),
      output_tokens: n(total.outputTokens) - n(turn.base.output)
    }
    this.filled = n(last.totalTokens)
    const max = n(usage.modelContextWindow)
    if (this.filled && max) this.listener.room({ used: this.filled, max })
  }
  /** A command that went on beside the answers is over. */
  private ended(item: Loose) {
    const id = text(item.id)
    const found = this.running.get(id)
    this.tasks.delete(id)
    this.running.delete(id)
    this.used = Date.now()
    this.listener.task({
      id,
      state: found?.stopped ? 'stopped' : item.exitCode === 0 ? 'done' : 'failed',
      output: text(item.aggregatedOutput).slice(-longest) || found?.output || undefined
    })
  }

  private helped(turn: Turn, item: Loose) {
    const thread = text(item.agentThreadId)
    if (item.kind !== 'started' || !thread || this.helpers.has(thread)) return
    const tool = text(item.id)
    const title = text(item.agentPath).split('/').pop() || text(item.agentPath)
    this.helpers.set(thread, { tool, turn: '', last: '' })
    turn.options.emit(
      JSON.stringify({ id: tool, type: 'collab_tool_call', name: 'Agent', title, status: 'running' }),
      'tool'
    )
    this.listener.task({ id: thread, kind: 'agent', title, tool, aside: false })
  }
  /** What a subagent does goes into its own record. */
  private follow(thread: string, method: string, p: Loose) {
    const helper = this.helpers.get(thread)
    if (!helper) return
    const { tool } = helper
    const item = record(p.item)
    if (method === 'turn/started') helper.turn = text(record(p.turn).id)
    else if (method === 'thread/tokenUsage/updated') {
      const { totalTokens } = record(record(p.tokenUsage).total)
      if (typeof totalTokens === 'number') this.listener.task({ id: thread, tokens: totalTokens })
    } else if (method === 'item/started' || method === 'item/completed') {
      const over = method === 'item/completed'
      if (item.type === 'agentMessage' && over) {
        helper.last = text(item.text)
        return this.listener.step({ tool, role: 'assistant', body: helper.last })
      }
      const step = stepOf(item)
      if (!step || (!over && step.kind === 'diff')) return
      this.listener.step({ tool, role: 'tool', body: JSON.stringify(step.body), key: text(item.id) })
    } else if (method === 'turn/completed') {
      const { status } = record(p.turn)
      const state = status === 'completed' ? 'done' : status === 'interrupted' ? 'stopped' : 'failed'
      this.listener.task({ id: thread, state, summary: helper.last || undefined })
      this.turn?.options.emit(
        JSON.stringify({ id: tool, status: state === 'done' ? 'completed' : 'failed', output: helper.last }),
        'tool'
      )
    }
  }

  private reply(id: number | string, method: string, p: Loose) {
    const { turn } = this
    if (!turn && this.early.length) return void this.early.push({ id, method, p })
    const withdrawn = new AbortController()
    this.asking.set(id, withdrawn)
    void (turn ? this.verdict(turn.options, method, p, withdrawn.signal) : Promise.resolve(undefined))
      .catch(() => undefined)
      .then((result) => {
        this.asking.delete(id)
        if (withdrawn.signal.aborted) return
        this.write(
          result
            ? { id, result }
            : { id, error: { code: -32601, message: turn ? 'Unsupported' : 'Nobody is there to answer' } }
        )
      })
  }
  private async verdict(
    { ask, approve, approved = [], access, tools }: AgentOptions,
    method: string,
    p: Loose,
    withdrawn: AbortSignal
  ): Promise<Loose | undefined> {
    const reason = text(p.reason) || undefined
    const card = { toolCallId: text(p.itemId) }
    if (method === 'item/tool/call') {
      const said = (reply: ToolReply, success: boolean) => {
        const { text: words, image } = typeof reply === 'string' ? { text: reply, image: undefined } : reply
        return {
          contentItems: [
            { type: 'inputText', text: words },
            ...(image ? [{ type: 'inputImage', imageUrl: `data:${image.mime};base64,${image.data}` }] : [])
          ],
          success
        }
      }
      // The conversation keeps the tools it began with, also where they may not be used.
      if (!tools) return said('That is not possible in this answer.', false)
      return tools.call(text(p.tool), p.arguments, text(p.callId) || undefined).then(
        (reply) => said(reply, true),
        (e: unknown) => said(e instanceof Error ? e.message : String(e), false)
      )
    }
    if (method === 'item/commandExecution/requestApproval') {
      const command = innerCommand(text(p.command))
      const host = text(record(p.networkApprovalContext).host)
      const rule = `Bash(${command})`
      if (command && access === 'edit' && approved.includes(rule)) return { decision: 'accept' }
      const rules = command && !host ? [rule] : undefined
      const answer = await ask(
        'permission',
        {
          ...card,
          name: 'Bash',
          rawInput: command ? { command, description: reason } : { host, description: reason },
          rules
        },
        rules ? ['allow', 'allowInChat'] : ['allow'],
        withdrawn
      )
      if (answer === 1 && rules) {
        approve?.(rules)
        approved.push(...rules)
      }
      return { decision: answer === 0 || answer === 1 ? 'accept' : 'decline' }
    }
    if (method === 'item/fileChange/requestApproval') {
      const changes = list(this.running.get(text(p.itemId))?.item.changes)
      const content = changes.map((x) => ({ type: 'diff', path: text(x.path), ...sides(x) }))
      const path = text(p.grantRoot) || text(changes[0]?.path)
      const answer = await ask(
        'permission',
        { ...card, name: 'Edit', rawInput: { file_path: path, description: reason }, content },
        ['allow'],
        withdrawn
      )
      return { decision: answer === 0 ? 'accept' : 'decline' }
    }
    if (method === 'item/permissions/requestApproval') {
      const answer = await ask(
        'permission',
        { ...card, name: 'permissions', rawInput: { ...record(p.permissions), description: reason } },
        ['allow'],
        withdrawn
      )
      return { permissions: answer === 0 ? record(p.permissions) : {}, scope: 'turn' }
    }
    if (method === 'item/tool/requestUserInput') {
      const questions = list(p.questions).map((x) => ({ ...x, allowFreeText: x.isOther !== false }))
      const answer = await ask('question', { questions }, undefined, withdrawn)
      const values = typeof answer === 'string' ? record(JSON.parse(answer)) : {}
      return {
        answers: Object.fromEntries(
          Object.entries(values).map(([key, value]) => [
            key,
            { answers: (Array.isArray(value) ? value : [value]).map(String) }
          ])
        )
      }
    }
    if (method === 'mcpServer/elicitation/request') {
      const no = { action: 'decline', content: null, _meta: null }
      if (p.mode === 'url') return no
      // Without anything to fill in, a connected server only wants to be allowed to go on.
      if (!Object.keys(record(record(p.requestedSchema).properties)).length) {
        const answer = await ask(
          'permission',
          { name: text(p.serverName), reason: text(p.message), rawInput: {} },
          ['allow'],
          withdrawn
        )
        return answer === 0 ? { action: 'accept', content: {}, _meta: null } : no
      }
      const answer = await ask('question', p, [], withdrawn)
      return typeof answer === 'string' && answer
        ? { action: 'accept', content: JSON.parse(answer), _meta: null }
        : no
    }
  }
}
