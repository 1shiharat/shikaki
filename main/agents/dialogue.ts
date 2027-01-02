import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { goalOrder, nextTime, type Timer } from '../../core/work/goal'
import { forClaude } from '../../core/agents/servers'
import type { Access } from '../../shared/catalog'
import { release } from '../../shared/identity'
import type { AgentOptions, AgentResult, AgentTools, Attachment, Cause, GoalNews } from '../../shared/model'
import type { ToolSource } from '../../shared/servers'
import { attached, lead } from './attached'
import type { Addition, Reports, Resident } from './residents'
import { launchAgent, stopTree } from '../system/launch'
import {
  claudeEvents,
  flowPlace,
  innerSteps,
  list,
  offered,
  offerOf,
  planner,
  record,
  roomOf,
  sideTasks,
  text,
  type Loose
} from './claude'
import { claudeUsage } from './limits'

const words = {
  unanswered: 'The person closed the question without an answer. Go on without it, or say what you need.',
  plan: 'The person did not approve this plan. Stay in plan mode and ask what should be different.',
  denied: 'The person did not allow this. Do not try another way to do the same; continue without it or stop.'
}
const modes = { read: 'plan', edit: 'acceptEdits', full: 'bypassPermissions' }
const readTools = 'Read,Glob,Grep,AskUserQuestion'
/** The name under which Claude Code knows the tools of Shikaki. */
const server = 'shikaki'

/** An edit in the shape every permission card understands. */
function changes(name: string, input: Loose) {
  const file = text(input.file_path)
  if (!file) return
  if (name === 'Write') return [{ type: 'diff', path: file, oldText: '', newText: text(input.content) }]
  return (name === 'MultiEdit' ? list(input.edits) : name === 'Edit' ? [input] : []).map((x) => ({
    type: 'diff',
    path: file,
    oldText: text(x.old_string),
    newText: text(x.new_string)
  }))
}

/** Everything below a folder outside of the project. Two slashes begin a whole path in such a rule. */
export const readingRule = (folder: string) =>
  `Read(//${folder
    .replaceAll('\\', '/')
    .replace(/^([a-z]):/i, (_, x: string) => x.toLowerCase())
    .replace(/^\/+/, '')}/**)`
/** What a request must share with the last one to be answered by the same process. */
export const keyOf = (options: AgentOptions) => {
  const { thread: t, access, isolated, env } = options
  return JSON.stringify([
    t.root,
    access === 'read',
    !!isolated,
    env?.CLAUDE_CONFIG_DIR ?? '',
    agentOf(options),
    options.tools?.version ?? ''
  ])
}
/** Who answers. One that may only read has no agents to choose from. */
const agentOf = ({ access, chosen }: AgentOptions) => (access === 'read' ? '' : (chosen?.agent ?? ''))
/** The effort in the words of the settings. Ultracode is an effort of its own only on the command line. */
const effortOf = (effort: string) => ({
  effortLevel: effort === 'ultracode' ? 'xhigh' : effort || null,
  ultracode: effort === 'ultracode' || null
})

const unknown = /No conversation found/i
type Turn = {
  options: AgentOptions
  result: AgentResult
  read: (event: unknown) => void
  /** Nobody asked for it: Claude Code went on by itself. */
  own: boolean
  /** Requests Claude Code has not begun yet. They keep the turn open. */
  sent: Set<string>
  /** What the person added meanwhile, until it is read. */
  added: Map<string, () => void>
  /** Whether something was said since the last request was read. */
  said: boolean
  closed: boolean
  trouble: string
  end: (error?: Error) => void
}

/**
 * One Claude Code process. It answers request after request, and keeps what it runs in the background in
 * between. Every question of it reaches the person as a card.
 */
export class Dialogue implements Resident {
  readonly key: string
  readonly closed: Promise<number | string>
  /** The commands and subagents that go on beside the answers. */
  readonly tasks = new Set<string>()
  readonly timers = new Map<string, Timer>()
  used = Date.now()
  /** Cannot take another request. */
  over = false
  /** Should not take another one, because it remembers something it no longer should. */
  stale = false
  remote: string | null
  private readonly child
  private readonly plan = planner()
  private readonly waiting = new Map<string, { id: string; request: Loose; withdrawn: AbortController }>()
  private readonly replies = new Map<string, (reply: Loose) => void>()
  /** Commands and subagents the answer waits for, with the step each belongs to. */
  private readonly holding = new Map<string, string>()
  /** Subagents by their number, to say which one has a question. */
  private readonly names = new Map<string, string>()
  private turn?: Turn
  private readonly tools?: AgentTools
  private access: Access
  private model: string
  private effort: string
  private style = ''
  /** Whether it plans before it does anything. */
  private planning = false
  private spent?: number
  private count = 0
  private errors = ''
  private answered = false
  /** It was told to go on with a conversation it does not have. */
  private lost = false
  private opened = false
  private busy = false
  /** Requests that were stopped before it read them. It may still begin one of them. */
  private readonly dropped = new Set<string>()
  /** The one of them it began after all. Nothing it says belongs anywhere. */
  private ghost = ''
  /** Whether this version tells when it begins with a request. */
  private confirms = false
  /** What was said while nobody was reading: Claude Code went on by itself. */
  private early: Loose[] = []
  /** Whether it goes on because a moment came, and what for. */
  private due?: Cause
  /** Calls about moments that have no answer yet. */
  private readonly timing = new Map<string, Loose>()
  /** The goal this process works toward. */
  private aim = ''
  private rounds = 0
  /** Commands of Shikaki itself. The person never sees them or their answer. */
  private readonly asides: { uuid: string; begun?: boolean; said: string; end: (said: string) => void }[] = []
  private stopping?: Promise<void>
  /** The servers of tools it was told about. */
  private given: AgentOptions['servers']
  /** Requests that wait until those servers were reached. */
  private held?: object[]

  constructor(
    options: AgentOptions,
    program: string,
    /** Without it the process serves one request. */
    private readonly listener?: Reports
  ) {
    const { thread: t, access, tools } = options
    // The approved ones are also given to one that may do everything, because the person can narrow it later.
    const allowed = [
      ...(access === 'read' ? [] : (options.approved ?? [])),
      ...(tools?.list ?? []).map((x) => `mcp__${server}__${x.name}`),
      ...(options.given ? [readingRule(options.given)] : [])
    ]
    this.tools = tools
    this.key = keyOf(options)
    this.remote = t.remote
    this.access = access
    this.model = t.model
    this.effort = t.effort
    const agent = agentOf(options)
    this.spent = options.spent
    this.child = launchAgent(
      program,
      [
        '-p',
        '--input-format',
        'stream-json',
        '--output-format',
        'stream-json',
        '--verbose',
        '--include-partial-messages',
        '--permission-prompt-tool',
        'stdio',
        '--permission-mode',
        this.modeOf(access),
        ...(access === 'read' || options.only
          ? [
              '--restricted',
              '--strict-mcp-config',
              '--disable-slash-commands',
              '--tools',
              options.only ? '' : readTools
            ]
          : options.isolated
            ? ['--strict-mcp-config']
            : []),
        ...(options.only ? ['--no-session-persistence', '--system-prompt', options.only] : []),
        ...(allowed.length ? ['--allowedTools', ...allowed] : []),
        ...(tools
          ? ['--mcp-config', JSON.stringify({ mcpServers: { [server]: { type: 'sdk', name: server } } })]
          : []),
        ...(t.effort ? ['--effort', t.effort] : []),
        ...(t.model ? ['--model', t.model] : []),
        ...(agent ? ['--agent', agent] : []),
        ...(t.remote ? ['--resume', t.remote, ...(options.fork ? ['--fork-session'] : [])] : [])
      ],
      { cwd: t.root, env: { ...(options.env ?? process.env), CLAUDE_CODE_ENABLE_TODO_TOOLS: '1' } }
    )
    const ended = new Promise<number | string>((resolve) => {
      this.child.on('error', (e) => resolve(e.message))
      this.child.on('close', (code) => resolve(code ?? 1))
    })
    this.child.stderr.on('data', (part) => (this.errors = (this.errors + part).slice(-1500)))
    this.child.stdin.on('error', () => {})
    void this.control({ subtype: 'initialize', ...(tools && { sdkMcpServers: [server] }) }).then((reply) => {
      if (reply.subtype !== 'success') return
      const what = offerOf(record(reply.response))
      // One that may only read knows less than the folder has to offer.
      options.offer?.(access === 'read' ? { ...what, traits: undefined } : what)
      if (access !== 'read') options.commands?.(offered(record(reply.response)))
    })
    this.closed = this.listen().then(async () => {
      const code = await ended
      await this.stopping
      this.over = true
      this.tasks.clear()
      this.early = []
      for (const { withdrawn } of this.waiting.values()) withdrawn.abort()
      this.waiting.clear()
      for (const reply of this.replies.values()) reply({ subtype: 'error' })
      this.replies.clear()
      this.turn?.end(code === 0 ? undefined : Error(this.turn.trouble || this.errors || String(code)))
      return code
    })
  }

  get resting() {
    return !this.turn && !this.awake
  }
  /** Claude Code has something to say or to ask that belongs to no request. */
  get awake(): Cause | false {
    if (this.over || this.turn) return false
    return this.early.length ? (this.due ?? 'result') : this.waiting.size > 0 && 'question'
  }
  /** The conversation is not known to this Claude Code, so it has to begin a new one. */
  get forgotten() {
    return this.lost || (!this.answered && unknown.test(this.errors))
  }

  /** Answers one request. Without a body it only reads what Claude Code says by itself. */
  take(options: AgentOptions, own = false): Promise<AgentResult> {
    const { thread: t, signal } = options
    const result: AgentResult = {}
    const { chosen = {} } = options
    const planning = options.access !== 'read' && chosen.mode === 'plan'
    this.link(options.servers)
    if (options.access !== this.access || planning !== this.planning) {
      this.planning = planning
      this.allow(options.access)
    }
    if ((chosen.style ?? '') !== this.style) {
      this.style = chosen.style ?? ''
      void this.control({ subtype: 'apply_flag_settings', settings: { outputStyle: this.style || null } })
    }
    if (t.model !== this.model) {
      this.model = t.model
      void this.control({ subtype: 'set_model', ...(t.model && { model: t.model }) })
    }
    if (t.effort !== this.effort) {
      this.effort = t.effort
      void this.control({ subtype: 'apply_flag_settings', settings: effortOf(t.effort) })
    }
    options.follow?.((access) => {
      // One that started with its tools taken away cannot get them back before the next request.
      if (this.access !== 'read' && access !== 'read') this.allow(access)
    })
    return new Promise((resolve, reject) => {
      const turn: Turn = {
        options,
        result,
        read: claudeEvents({ ...options, spent: this.spent }, result, this.plan),
        own,
        sent: new Set(),
        added: new Map(),
        said: false,
        closed: false,
        trouble: '',
        end: (error) => {
          if (this.turn !== turn) return
          this.turn = undefined
          this.used = Date.now()
          this.holding.clear()
          for (const uuid of turn.added.keys()) void this.withdraw(uuid)
          // Stopping the answer does not end the goal. It would drive every later answer as well.
          if (this.aim && (error || result.failed || signal.aborted)) void this.goal('pause')
          signal.removeEventListener('abort', stop)
          this.listener?.settled(error || result.failed || signal.aborted ? 'stopped' : 'done')
          if (error) reject(error)
          else if (result.failed) reject(Error(turn.trouble || this.errors || 'Claude Code'))
          else resolve(result)
          if (this.awake) this.listener?.woke()
        }
      }
      const stop = () => this.interrupt(turn)
      this.turn = turn
      if (this.over) return turn.end(Error(this.errors || 'Closed'))
      const early = this.early
      this.early = []
      this.due = undefined
      if (!own) {
        const { goal, body } = options
        const order = goalOrder(body)
        // Another process may have left with a goal that the conversation still knows.
        if (!this.opened && t.remote && goal) void this.aside('/goal clear')
        if (goal?.state === 'gone') this.listener?.goal(null)
        // A slash command only counts at the very start of a request.
        const fresh = !this.remote && !/^\/\S/.test(body)
        this.say(
          turn,
          order?.act === 'resume' && goal
            ? '/goal ' + goal.text
            : order?.act === 'pause'
              ? '/goal clear'
              : lead(options, fresh) + body,
          options.images
        )
      }
      this.opened = true
      for (const event of early) this.hear(event)
      for (const { id, request, withdrawn } of this.waiting.values()) this.reply(id, request, withdrawn)
      if (signal.aborted) stop()
      else signal.addEventListener('abort', stop, { once: true })
    })
  }

  /**
   * Tells it which servers of tools the person gives it. That goes over the line both speak on, so that no key
   * stands in the list of programs of the computer. The first request waits, but not for ever.
   */
  private link(servers: AgentOptions['servers']) {
    if (servers?.version === this.given?.version) return
    this.given = servers
    const held = (this.held ??= [])
    const free = () => {
      if (this.held !== held) return
      this.held = undefined
      for (const value of held) this.write(value)
    }
    const all = (servers?.list ?? []).map(({ name, plan }) => [name, forClaude(name, plan)])
    void this.control({
      subtype: 'mcp_set_servers',
      // What is not named here is taken away, also the tools of Shikaki.
      servers: { ...(this.tools && { [server]: { type: 'sdk', name: server } }), ...Object.fromEntries(all) }
    }).then((reply) => {
      free()
      const names = this.given === servers ? (servers?.list ?? []).map((x) => x.name) : []
      const errors = record(record(reply.response).errors)
      this.listener?.unlinked(reply.subtype === 'success' ? names.filter((x) => errors[x]) : names)
    })
    setTimeout(free, 10000).unref()
  }
  async usage() {
    const reply = await this.control({ subtype: 'get_usage', skip_behaviors: true })
    return claudeUsage(reply.response)
  }
  async sources(): Promise<ToolSource[]> {
    const reply = await this.control({ subtype: 'mcp_status' })
    if (reply.subtype !== 'success') throw Error('Unsupported')
    const states: Record<string, ToolSource['state']> = {
      connected: 'on',
      pending: 'wait',
      'needs-auth': 'login',
      disabled: 'off'
    }
    return list(record(reply.response).mcpServers)
      .filter((x) => x.name !== server)
      .map((x) => ({
        name: text(x.name),
        state: states[text(x.status)] ?? 'failed',
        trouble: text(x.error).slice(0, 500) || undefined,
        tools: list(x.tools).map((y) => text(y.name)),
        own: !!this.given?.list.some((y) => y.name === x.name)
      }))
  }
  async relink(name: string) {
    const reply = await this.control({ subtype: 'mcp_reconnect', serverName: name })
    if (reply.subtype !== 'success') throw Error(text(reply.error).slice(0, 500) || 'Unsupported')
    const left = (await this.sources()).filter((x) => x.own && x.state === 'failed')
    this.listener?.unlinked(left.map((x) => x.name))
  }

  /** Ends the process and everything it started. */
  close(grace = 700) {
    this.over = true
    this.stopping ??= stopTree(this.child, grace, () => this.child.stdin.end())
    return this.closed
  }
  /** Lets the process finish by itself. A connected tool may keep it open, so that has an end. */
  async finish() {
    this.over = true
    this.child.stdin.end()
    const late = new Promise((resolve) => setTimeout(resolve, 3000, null).unref())
    if ((await Promise.race([this.closed, late])) === null) await this.close(0)
  }

  /** The end of what a command in the background printed. */
  async output(task: string) {
    const reply = await this.control({ subtype: 'get_task_output', task_id: task })
    return text(record(reply.response).output)
  }
  async endTask(task: string) {
    return (await this.control({ subtype: 'stop_task', task_id: task })).subtype === 'success'
  }

  async goal(act: 'pause' | 'clear') {
    const { aim } = this
    if (!aim) return act === 'clear' && !this.over
    this.aim = ''
    this.listener?.goal(act === 'pause' ? { state: 'paused' } : null)
    await this.aside('/goal clear')
    return true
  }
  /** Says something for Shikaki alone. Commands that answer by themselves cost nothing. */
  private aside(body: string) {
    return new Promise<string>((resolve) => {
      if (this.over) return resolve('')
      const uuid = randomUUID()
      const end = (said: string) => {
        const at = this.asides.findIndex((x) => x.uuid === uuid)
        if (at >= 0) this.asides.splice(at, 1)
        resolve(said)
      }
      this.asides.push({ uuid, said: '', end })
      this.message(uuid, [{ type: 'text', text: body }])
      setTimeout(end, 3000, '').unref()
    })
  }
  /** Whether an event belongs to such a command. */
  private apart(o: Loose) {
    const now = this.asides.find((x) => x.begun) ?? this.asides.find((x) => x.uuid === o.command_uuid)
    if (!now) return false
    if (o.type === 'command_lifecycle') {
      if (o.command_uuid !== now.uuid) return false
      if (o.state === 'started') now.begun = true
      else if (o.state !== 'queued') now.end(now.said)
      return true
    }
    if (!now.begun || !['assistant', 'user', 'stream_event', 'result'].includes(text(o.type))) return false
    if (o.type === 'assistant')
      now.said += list(record(o.message).content)
        .map((x) => text(x.text))
        .join('')
    return true
  }
  /** Follows a goal through the words of Claude Code, which has no other sign for it. */
  private toward(turn: Turn, o: Loose) {
    const message = record(o.message)
    const said = list(message.content)
      .map((x) => text(x.text))
      .join('')
    if (o.type === 'assistant' && message.model === '<synthetic>' && said.startsWith('Goal set')) {
      const order = goalOrder(turn.options.body)
      this.aim = (order?.act === 'set' ? order.text : turn.options.goal?.text) ?? said.slice(10)
      const known = turn.options.goal?.text === this.aim ? turn.options.goal : undefined
      this.rounds = known?.rounds ?? 0
      this.listener?.goal({ text: this.aim, state: 'active', note: '' })
      return true
    }
    // A hook of the person looks the same, but does not name the goal.
    const found = o.type === 'user' && /^Stop hook feedback:\n\[([\s\S]*?)\]: ([\s\S]*)$/.exec(said)
    if (!found || !this.aim || !found[1].trim() || !this.aim.startsWith(found[1].slice(0, 60))) return false
    this.listener?.goal({ state: 'active', rounds: ++this.rounds, note: found[2].slice(0, 2000) })
    this.news(turn, { event: 'round', note: found[2].slice(0, 2000), rounds: this.rounds })
    return true
  }
  private news(turn: Turn, news: GoalNews) {
    turn.options.emit(JSON.stringify(news), 'goal')
  }
  /** The answer is over. Whether the goal is reached only Claude Code can tell. */
  private async judge(turn: Turn) {
    const { aim } = this
    const said = await this.aside('/goal')
    if (this.turn !== turn || !aim || this.aim !== aim) return
    const order = goalOrder(turn.options.body)
    if (!/^No goal/.test(said) && said) {
      // It waits for something in the background and goes on after that.
      if (this.tasks.size || this.timers.size) return
      this.aim = ''
      void this.aside('/goal clear')
      this.listener?.goal({ state: 'blocked' })
      return this.news(turn, { event: 'blocked', text: aim })
    }
    this.aim = ''
    this.listener?.goal(null)
    if (order?.act !== 'clear' && order?.act !== 'pause')
      this.news(turn, { event: 'done', text: aim, rounds: this.rounds + 1 })
  }
  /** Keeps the moments that Claude Code sets for itself. */
  private clock(o: Loose) {
    const { content } = record(o.message)
    if (o.type === 'assistant')
      for (const x of list(content))
        if (/^(Cron(Create|Delete|List)|ScheduleWakeup)$/.test(text(x.name)))
          this.timing.set(text(x.id), { ...record(x.input), name: x.name })
    if (o.type !== 'user') return
    for (const block of list(content)) {
      const call = this.timing.get(text(block.tool_use_id))
      if (!call) continue
      this.timing.delete(text(block.tool_use_id))
      if (block.is_error) continue
      const found = record(o.tool_use_result)
      const moment = (x: Loose, at: unknown) => {
        if (typeof at !== 'number') return
        const cron = x.recurring !== false ? text(x.cron) : ''
        const words = text(x.prompt).startsWith('<<') ? text(x.reason) : text(x.prompt)
        const id = text(x.id) || 'wakeup'
        const timer: Timer = { id, text: words.slice(0, 1000), at }
        this.timers.set(id, { ...timer, ...(cron && { cron }), ...(x.durable === true && { lasting: true }) })
      }
      if (call.name === 'CronCreate') moment({ ...call, ...found }, found.nextFireAt)
      if (call.name === 'CronDelete') this.timers.delete(text(call.id))
      if (call.name === 'ScheduleWakeup') {
        this.timers.delete('wakeup')
        moment({ ...call, id: 'wakeup', cron: '' }, found.scheduledFor)
      }
      if (call.name === 'CronList' && Array.isArray(found.jobs)) {
        for (const id of [...this.timers.keys()]) if (id !== 'wakeup') this.timers.delete(id)
        for (const job of list(found.jobs)) moment(job, job.nextFireAt)
      }
      this.listener?.timers([...this.timers.values()])
    }
  }
  /** Finds the moment that made Claude Code speak, and moves it on or drops it. */
  private strike() {
    const now = Date.now()
    const found = [...this.timers.values()].filter((x) => x.at <= now + 1500).sort((a, b) => a.at - b.at)[0]
    if (!found) return
    const at = found.cron && nextTime(found.cron, now)
    if (at) this.timers.set(found.id, { ...found, at })
    else this.timers.delete(found.id)
    this.listener?.timers([...this.timers.values()])
    return ('time\n' + found.text) as Cause
  }

  private write(value: object) {
    return this.child.stdin.writable && (this.child.stdin.write(JSON.stringify(value) + '\n'), true)
  }
  private control(request: object) {
    const id = 'shikaki-' + ++this.count
    return new Promise<Loose>((resolve) => {
      this.replies.set(id, resolve)
      if (this.write({ type: 'control_request', request_id: id, request })) return
      this.replies.delete(id)
      resolve({ subtype: 'error' })
    })
  }
  private allow(access: Access) {
    this.access = access
    // One that began with less refuses to stop asking. The questions are then answered for the person.
    void this.control({ subtype: 'set_permission_mode', mode: this.planning ? 'plan' : this.modeOf(access) })
  }
  /** Planning means to change nothing at all. One with tools of Shikaki has to use them, and has no others to write with. */
  private modeOf(access: Access) {
    return access === 'read' && this.tools ? 'default' : modes[access]
  }
  /** Answers Claude Code, which speaks to the tools of Shikaki like to any other server of tools. */
  private async serve(message: Loose): Promise<object> {
    const { id, method } = message
    const p = record(message.params)
    const reply = (result: object) => ({ jsonrpc: '2.0', id: id ?? 0, result })
    if (method === 'initialize')
      return reply({
        protocolVersion: text(p.protocolVersion),
        capabilities: { tools: {} },
        serverInfo: { name: server, version: release }
      })
    if (method === 'tools/list')
      // They belong to who the agent is, so they are there from the start.
      return reply({
        tools: (this.tools?.list ?? []).map(({ late, ...x }) => ({
          ...x,
          ...(!late && { _meta: { 'anthropic/alwaysLoad': true } })
        }))
      })
    if (method !== 'tools/call') return reply({})
    try {
      const now = this.turn?.options.tools
      if (!now) throw Error('Nobody is there to hear this')
      const step = text(record(p._meta)['claudecode/toolUseId']) || undefined
      const said = await now.call(text(p.name), p.arguments, step)
      const { text: words, image } = typeof said === 'string' ? { text: said, image: undefined } : said
      return reply({
        content: [
          { type: 'text', text: words },
          ...(image ? [{ type: 'image', mimeType: image.mime, data: image.data }] : [])
        ]
      })
    } catch (e) {
      const said = e instanceof Error ? e.message : String(e)
      return reply({ content: [{ type: 'text', text: said }], isError: true })
    }
  }
  /** Whether something said now would still reach the answer at work. */
  get steers() {
    return !!this.turn && this.confirms && !this.over && !this.turn.options.signal.aborted
  }
  /** Adds to the request at work without stopping it. */
  steer({ body, files, read }: Addition) {
    const { turn } = this
    if (!turn || !this.steers) return
    const whole = attached(body, files)
    const uuid = this.say(turn, whole.body, whole.images, 'next')
    turn.added.set(uuid, read)
    this.release()
    return uuid
  }
  /** Takes an addition back, unless it was read already. */
  async withdraw(uuid: string) {
    const reply = await this.control({ subtype: 'cancel_async_message', message_uuid: uuid })
    if (record(reply.response).cancelled === false) return false
    this.turn?.sent.delete(uuid)
    this.turn?.added.delete(uuid)
    return true
  }
  /** Lets long steps go on beside the answer, so that what the person added is read now. */
  private release() {
    if (!this.turn?.added.size) return
    for (const [task, tool] of this.holding) {
      this.holding.delete(task)
      void this.control({ subtype: 'background_tasks', tool_use_id: tool }).then(
        (reply) => record(reply.response).backgrounded && this.listener?.task({ id: task, tool })
      )
    }
  }
  private say(turn: Turn, body: string, images: Attachment[], priority?: 'next') {
    const uuid = randomUUID()
    turn.sent.add(uuid)
    const pictures = images.map((x) => ({
      type: 'image',
      source: { type: 'base64', media_type: x.mime, data: x.data }
    }))
    this.message(uuid, [{ type: 'text', text: body }, ...pictures], priority)
    return uuid
  }
  private message(uuid: string, content: object[], priority?: 'next') {
    const value = {
      type: 'user',
      uuid,
      message: { role: 'user', content },
      parent_tool_use_id: null,
      session_id: '',
      priority
    }
    if (this.held) this.held.push(value)
    else this.write(value)
  }
  private interrupt(turn: Turn) {
    if (!this.listener) {
      this.over = true
      this.stopping ??= stopTree(this.child, 700, () => {
        void this.control({ subtype: 'interrupt' })
        this.child.stdin.end()
      })
      return
    }
    if (this.held) this.held.length = 0
    for (const uuid of turn.sent) {
      this.dropped.add(uuid)
      void this.control({ subtype: 'cancel_async_message', message_uuid: uuid })
    }
    turn.sent.clear()
    turn.added.clear()
    void this.control({ subtype: 'interrupt' }).then(() => !this.busy && turn.end())
    // What runs in the background stays. Only a process that does not listen has to go.
    setTimeout(() => this.turn === turn && void this.close(0), 2500).unref()
  }

  /** The stop came before it had begun, so it has to be told again. */
  private still(uuid: string) {
    void this.control({ subtype: 'interrupt' })
    // The stopped answer is still open and ends with it.
    if (this.turn?.options.signal.aborted) return
    this.ghost = uuid
    setTimeout(() => this.ghost === uuid && !this.turn && void this.close(0), 2500).unref()
  }

  private async listen() {
    for await (const line of createInterface({ input: this.child.stdout })) {
      let o: Loose
      try {
        o = record(JSON.parse(line))
      } catch {
        continue
      }
      this.hear(o)
    }
  }
  private hear(o: Loose) {
    const { turn } = this
    const inner = !!o.parent_tool_use_id
    if (o.type === 'control_request') {
      const id = text(o.request_id)
      const request = record(o.request)
      if (request.subtype === 'mcp_message' && request.server_name === server && this.tools)
        return void this.serve(record(request.message)).then((answer) =>
          this.write({
            type: 'control_response',
            response: { subtype: 'success', request_id: id, response: { mcp_response: answer } }
          })
        )
      if (request.subtype !== 'can_use_tool')
        return void this.write({
          type: 'control_response',
          response: { subtype: 'error', request_id: id, error: 'Unsupported' }
        })
      const withdrawn = new AbortController()
      this.waiting.set(id, { id, request, withdrawn })
      if (turn) this.reply(id, request, withdrawn)
      else if (!this.ghost) this.listener?.woke()
      return
    }
    if (o.type === 'control_cancel_request') {
      const id = text(o.request_id)
      this.waiting.get(id)?.withdrawn.abort()
      this.waiting.delete(id)
      return
    }
    if (o.type === 'control_response') {
      const reply = record(o.response)
      const id = text(reply.request_id)
      this.replies.get(id)?.(reply)
      this.replies.delete(id)
      return
    }
    if (this.apart(o)) return
    if (o.type === 'command_lifecycle') {
      const id = text(o.command_uuid)
      this.confirms = true
      if (o.state !== 'queued') this.ghost = ''
      if (o.state !== 'queued' && this.dropped.delete(id) && o.state === 'started') return this.still(id)
      if (o.state === 'queued' || !turn?.sent.delete(id)) return
      const read = turn.added.get(id)
      turn.added.delete(id)
      if (o.state === 'cancelled') return
      // What was said until now belongs above the request that begins here.
      if (turn.said) turn.options.emit('', 'next')
      turn.said = false
      read?.()
      return
    }
    if (text(o.session_id) && !inner) this.remote = text(o.session_id)
    if (o.type === 'system') this.note(o)
    const found = o.type === 'user' && this.listener && flowPlace(o)
    if (found) this.listener!.task(found)
    if (inner) {
      if (this.listener) innerSteps(o).forEach(this.listener.step)
      return
    }
    const speech = ['assistant', 'user', 'stream_event'].includes(text(o.type))
    if (this.ghost && (speech || o.type === 'result')) {
      if (o.type === 'result') this.ghost = ''
      return
    }
    if (this.listener) this.clock(o)
    if (!turn) {
      // Without a reader only words and steps count.
      if (speech || (o.type === 'result' && this.early.length)) {
        this.early.push(o)
        if (this.early.length > 1) return
        this.due = this.strike()
        this.listener?.woke()
      }
      return
    }
    if (speech && this.toward(turn, o)) return
    if (speech) turn.said = true
    turn.read(o)
    if (o.type === 'error' || o.is_error) turn.trouble = text(o.message) || text(o.result) || turn.trouble
    if (o.type !== 'result') return
    if (o.is_error && !this.answered) {
      const errors = Array.isArray(o.errors) ? o.errors.map(text).join('\n') : ''
      this.lost = unknown.test(errors)
      turn.trouble ||= errors
    }
    if (typeof o.total_cost_usd === 'number') this.spent = o.total_cost_usd
    turn.closed = true
    // Claude Code may first finish what was open before this request, with a result of its own.
    if (this.confirms && turn.sent.size) return
    this.answered = true
    if (this.listener)
      void this.control({ subtype: 'get_context_usage', detail: 'summary' }).then((reply) => {
        const room = roomOf(record(reply.response))
        if (room) this.listener!.room(room)
      })
    if (goalOrder(turn.options.body)?.act === 'clear' && !this.aim) this.listener?.goal(null)
    if (this.aim && !o.is_error && this.listener && !turn.options.signal.aborted)
      return void this.judge(turn).then(() => turn.end())
    turn.end()
  }
  private note(o: Loose) {
    if (o.subtype === 'session_state_changed') {
      this.busy = o.state !== 'idle'
      const { turn } = this
      // Stopped before it had begun, it says nothing more than that it is idle again.
      if (!this.busy && turn?.options.signal.aborted) return turn.end()
      // It finished, but never said that it read the request.
      if (!this.busy && turn?.closed)
        setTimeout(() => !this.busy && this.turn === turn && turn.end(), 1500).unref()
    }
    if (o.subtype === 'background_tasks_changed') {
      this.tasks.clear()
      for (const task of list(o.tasks)) this.tasks.add(text(task.task_id))
    }
    const waited = o.task_type !== 'local_workflow' && !o.owned_by_subagent && !o.is_backgrounded
    if (o.subtype === 'task_started' && waited && o.tool_use_id) {
      this.holding.set(text(o.task_id), text(o.tool_use_id))
      this.release()
    }
    if (o.subtype === 'task_notification') this.holding.delete(text(o.task_id))
    for (const change of this.listener ? sideTasks(o) : []) {
      if (change.kind === 'agent') this.names.set(change.id, change.title ?? '')
      for (const x of change.flow?.agents ?? []) if (x.id) this.names.set(x.id, x.label ?? '')
      this.listener!.task(change)
      if (change.state === 'done' || change.state === 'failed' || change.state === 'stopped')
        void this.output(change.id).then((output) => output && this.listener!.task({ id: change.id, output }))
    }
  }

  private reply(id: string, request: Loose, withdrawn: AbortController) {
    const respond = (response: object) => this.write({ type: 'control_response', response })
    const turn = this.turn!
    void this.verdict(turn.options, request, withdrawn.signal)
      .then(
        (response) => withdrawn.signal.aborted || respond({ subtype: 'success', request_id: id, response }),
        (e: unknown) =>
          respond({ subtype: 'error', request_id: id, error: e instanceof Error ? e.message : String(e) })
      )
      .then(() => {
        this.waiting.delete(id)
        // Something in the background only had a question. There is no answer to wait for.
        if (turn.own && !turn.said && !this.busy && !this.waiting.size) turn.end()
      })
  }
  private async verdict(
    { ask, env, approve, planned, only }: AgentOptions,
    request: Loose,
    withdrawn: AbortSignal
  ) {
    const input = record(request.input)
    const name = text(request.tool_name)
    const refuse = (message: string) => ({ behavior: 'deny', message })
    if (name === 'AskUserQuestion') {
      const questions = list(input.questions)
      const answer = await ask(
        'question',
        { questions: questions.map((x, i) => ({ ...x, id: String(i), allowFreeText: true })) },
        undefined,
        withdrawn
      )
      if (typeof answer !== 'string') return refuse(words.unanswered)
      const values = record(JSON.parse(answer))
      const answers = Object.fromEntries(questions.map((x, i) => [text(x.question), values[i]]))
      return { behavior: 'allow', updatedInput: { ...input, answers } }
    }
    const card = {
      toolCallId: text(request.tool_use_id),
      name,
      from: this.names.get(text(request.agent_id)) || undefined
    }
    if (only) {
      // Its tools need no question, so this is something it was never given.
      await ask('permission', card, [], withdrawn)
      return refuse(words.denied)
    }
    if (name === 'ExitPlanMode') {
      if ((await ask('permission', card, ['approvePlan'], withdrawn)) !== 0) return refuse(words.plan)
      // Approving a plan would fall back to asking about every edit. Return to the chosen access first.
      this.planning = false
      planned?.()
      this.allow(this.access)
      return { behavior: 'allow', updatedInput: input }
    }
    // Claude Code writes its plan into its own folder before it shows it.
    const home = env?.CLAUDE_CONFIG_DIR || process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), '.claude')
    if (name === 'Write' || name === 'Edit') {
      const place = path.relative(path.join(home, 'plans'), text(input.file_path))
      if (/^[^\\/]+\.md$/.test(place)) return { behavior: 'allow', updatedInput: input }
    }
    const rules =
      this.access === 'edit'
        ? list(request.permission_suggestions)
            .filter((x) => x.type === 'addRules' && x.behavior === 'allow')
            .flatMap((x) => list(x.rules))
            .filter((x) => text(x.toolName))
        : []
    const lines = rules.map((x) => text(x.toolName) + (text(x.ruleContent) ? `(${text(x.ruleContent)})` : ''))
    const answer = await ask(
      'permission',
      {
        ...card,
        rawInput: input,
        content: changes(name, input),
        reason: text(request.decision_reason) || undefined,
        rules: lines.length ? lines : undefined
      },
      lines.length ? ['allow', 'allowInChat'] : ['allow'],
      withdrawn
    )
    if (answer !== 0 && answer !== 1) return refuse(words.denied)
    if (answer === 0) return { behavior: 'allow', updatedInput: input }
    approve?.(lines)
    return {
      behavior: 'allow',
      updatedInput: input,
      updatedPermissions: [{ type: 'addRules', rules, behavior: 'allow', destination: 'session' }]
    }
  }
}

/** Runs a request with a process of its own. */
export async function claude(options: AgentOptions, program: string): Promise<AgentResult> {
  const dialogue = new Dialogue(options, program)
  try {
    return await dialogue.take(options)
  } finally {
    await dialogue.finish()
  }
}
