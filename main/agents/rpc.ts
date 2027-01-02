import { release } from '../../shared/identity'
import { z } from 'zod'
const choice = z.object({
  value: z.string(),
  name: z.string().nullish(),
  description: z.string().nullish()
})
const sessionReply = z.object({
  sessionId: z.string().optional(),
  agentInfo: z.object({ version: z.string() }).nullish().catch(undefined),
  usage: z.record(z.string(), z.unknown()).optional(),
  models: z
    .object({ availableModels: z.array(z.object({ modelId: z.string(), name: z.string().nullish() })) })
    .nullish(),
  modes: z
    .object({
      currentModeId: z.string().nullish(),
      availableModes: z.array(
        z.object({ id: z.string(), name: z.string().nullish(), description: z.string().nullish() })
      )
    })
    .nullish(),
  configOptions: z
    .array(
      z.object({
        id: z.string(),
        name: z.string().nullish(),
        category: z.string().nullish(),
        type: z.string().nullish(),
        currentValue: z.unknown(),
        // Longer lists come in groups.
        options: z.array(z.union([choice, z.object({ options: z.array(choice) })])).optional()
      })
    )
    .nullish(),
  agentCapabilities: z
    .object({
      loadSession: z.boolean().optional(),
      promptCapabilities: z.object({ image: z.boolean().optional() }).optional().catch(undefined),
      sessionCapabilities: z.object({ resume: z.unknown() }).nullish(),
      mcpCapabilities: z
        .object({ http: z.boolean().optional(), sse: z.boolean().optional() })
        .optional()
        .catch(undefined)
    })
    .optional()
})
type SessionReply = z.infer<typeof sessionReply>
const commandList = z.array(
  z.object({
    name: z.string().min(1),
    description: z.string().nullish(),
    input: z.object({ hint: z.string().nullish() }).nullish()
  })
)
/** The settings of an agent, sorted by what they are for in the app. */
export function settingsOf(start: SessionReply) {
  const all = (start.configOptions ?? []).map((x) => ({
    ...x,
    options: (x.options ?? []).flatMap((y) => ('options' in y ? y.options : [y]))
  }))
  const effort = all.find((x) => x.category === 'thought_level' || /effort|thought.level/.test(x.id))
  const model = all.find((x) => x.category === 'model')
  const mode = all.find((x) => x.category === 'mode')
  const traits: Trait[] = all
    .filter((x) => x !== effort && x !== model && x.options.length > 1 && (x.type ?? 'select') === 'select')
    .map((x) => ({
      id: x === mode ? 'mode' : x.id,
      name: x === mode ? undefined : (x.name ?? x.id),
      options: x.options.map((y) => ({
        value: y.value,
        name: y.name ?? undefined,
        help: y.description?.slice(0, 240)
      })),
      standard: typeof x.currentValue === 'string' ? x.currentValue : undefined
    }))
  if (!mode && start.modes && start.modes.availableModes.length > 1)
    traits.push({
      id: 'mode',
      options: start.modes.availableModes.map((x) => ({
        value: x.id,
        name: x.name ?? undefined,
        help: x.description?.slice(0, 240)
      })),
      standard: start.modes.currentModeId ?? undefined
    })
  return { effort, model, mode, traits }
}
import type { AgentOptions, Trait } from '../../shared/model'
import { endAtOnce, launchAgent, stopAgent, stopTree } from '../system/launch'
import { modeFor } from '../../shared/modes'
import { lead, leavePictures, unlisted } from './attached'
import { bridge } from './bridge'
/** How a program is started so that it keeps to what it may do. */
export type Start = {
  env?: NodeJS.ProcessEnv
  /** The mode it has to work in. Anything else ends the answer before it begins. */
  mode?: string
  /** Older versions may not know what they are told. */
  since?: number[]
}
const modeOf = (x: SessionReply) => settingsOf(x).mode?.currentValue ?? x.modes?.currentModeId
const newer = (version: string, since: number[]) => {
  const parts = version.replace(/^\D+/, '').split(/\D+/).map(Number)
  const at = since.findIndex((x, i) => (parts[i] || 0) !== x)
  return at < 0 || (parts[at] || 0) > since[at]
}
/** Every agent of this kind can start a program. Servers with an address are for those that say so. */
function serversFor({ servers }: AgentOptions, able?: { http?: boolean; sse?: boolean }) {
  const pairs = (map: Record<string, string>) => Object.entries(map).map(([name, value]) => ({ name, value }))
  return (servers?.list ?? []).flatMap<object>(({ name, plan }) =>
    plan.kind === 'program'
      ? [{ name, command: plan.command, args: plan.args, env: pairs(plan.env) }]
      : able?.[plan.transport]
        ? [{ type: plan.transport, name, url: plan.url, headers: pairs(plan.headers) }]
        : []
  )
}
/** What changes something, whatever it is called. None of it is a tool of Shikaki. */
const heavy = ['execute', 'edit', 'delete', 'move']
/** Where a program itself, and not the AI in it, says whose tool it asks for. */
const origin = z.object({
  'gemini-cli': z.object({ mcp: z.object({ server_name: z.string(), tool_name: z.string() }) })
})
const wish = z.looseObject({
  toolCallId: z.string(),
  kind: z.string().nullish(),
  content: z.array(z.looseObject({ type: z.string() })).nullish(),
  locations: z.array(z.unknown()).nullish(),
  rawInput: z.record(z.string(), z.unknown()).nullish(),
  _meta: origin
})
async function rpc(cmd: string, args: string[], options: AgentOptions, start: Start = {}) {
  const { thread: t, body, images, emit, signal, ask, mcp, access } = options
  // Whoever only reads, or works while nobody watches, is refused whatever it asks for.
  const refuses = access === 'read' || !!options.scheduled
  // What came from outside gets none of the tools, however it was put.
  const tools = options.sealed ? undefined : options.tools
  const door = tools && !mcp ? await bridge(tools) : undefined
  let child: ReturnType<typeof launchAgent>
  try {
    child = launchAgent(cmd, args, { cwd: t.root, signal, env: start.env, lead: !!start.mode })
  } catch (e) {
    door?.close()
    throw e
  }
  child.stderr.resume()
  const pending = new Map(),
    usage = {}
  let n = 0,
    closed = false,
    // Taking a conversation up again repeats all of it first.
    begun = false,
    sessionId: string | null | undefined,
    left = false
  const gone = new AbortController()
  const send = (obj: object) =>
    void (closed || child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\n'))
  function fail() {
    closed = true
    // Nobody is there any more to hear what the person says to it.
    gone.abort()
    for (const item of pending.values()) item.reject(Error('RPC disconnected'))
    pending.clear()
  }
  /** It broke its word. Nothing it says or asks for counts from here on, and it gets no time to go on. */
  function leave() {
    left = true
    door?.close()
    fail()
    void endAtOnce(child)
  }
  child.on('error', fail)
  child.on('close', fail)
  child.stdin.on('error', fail)
  const call = (method: string, params: object) =>
    new Promise<unknown>((resolve, reject) => {
      if (closed) return reject(Error('RPC disconnected'))
      pending.set(++n, { resolve, reject })
      send({ id: n, method, params })
    })
  /** Whether a change leaves it in the mode it has to work in. It may tell of one in two ways. */
  function holds(u: { sessionUpdate: string; currentModeId?: unknown; configOptions?: unknown }) {
    if (u.sessionUpdate === 'current_mode_update') return u.currentModeId === start.mode
    if (u.sessionUpdate !== 'config_option_update') return true
    const told = sessionReply.safeParse({ configOptions: u.configOptions })
    return told.success && modeOf(told.data) === start.mode
  }
  /** What each step was when it began. What is said of it later does not make it another one. */
  const began = new Map<string, { kind?: string; word?: string }>()
  /** Steps with the tools of Shikaki look the same, whichever way an agent writes their names. */
  function named({ toolCallId: id, title, kind }: { toolCallId: string; title?: unknown; kind?: string }) {
    const first = began.get(id)
    const [, after, before] =
      /^(?:mcp[\W_]+)?shikaki[\W_]+([a-z_]+)$|^([a-z_]+)\W+shikaki\b/i.exec(String(title ?? '')) ?? []
    const word = tools?.list.find((x) => x.name === (after ?? before))?.name
    const harmless = ![kind, first?.kind].some((x) => x && heavy.includes(x))
    if (!first) began.set(id, { kind, word: harmless ? word : undefined })
    if (harmless && word && (!first || first.word === word)) return { name: 'mcp__shikaki__' + word }
    if (!first?.word || (harmless && typeof title !== 'string')) return {}
    // It was shown as one of ours, and is not.
    first.word = undefined
    return { name: typeof title === 'string' ? title : kind }
  }
  /**
   * Whether it asks for a tool it got from Shikaki, which Claude Code uses without a card as well. A title is
   * no proof, because the AI can write it. Where a program says nothing better, the person is asked.
   */
  function ours(call: unknown) {
    const found = wish.safeParse(call)
    if (!found.success || !door?.reached()) return false
    const { toolCallId, kind, content, locations, rawInput, _meta } = found.data
    const { server_name: server, tool_name: tool } = _meta['gemini-cli'].mcp
    const first = began.get(toolCallId)
    return (
      server === door.server.name &&
      tools!.list.some((x) => x.name === tool) &&
      !options.servers?.list.some((x) => x.name === door.server.name) &&
      ![kind, first?.kind].some((x) => x && heavy.includes(x)) &&
      !locations?.length &&
      !content?.some((x) => x.type !== 'content') &&
      !('command' in (rawInput ?? {}))
    )
  }
  async function receive(line: string) {
    if (left) return
    const { id, method, params: p, result, error } = JSON.parse(line)
    if (!method) {
      const item = pending.get(id)
      pending.delete(id)
      if (error) item?.reject(Error(error.message))
      else item?.resolve(result)
    } else if (method === 'session/update') {
      const u = p.update
      if (start.mode && begun && !holds(u)) {
        leave()
      } else if (u.sessionUpdate === 'available_commands_update') {
        const found = commandList.safeParse(u.availableCommands)
        if (found.success)
          options.commands?.(
            found.data.slice(0, 400).map((x) => ({
              name: x.name,
              description: (x.description ?? '').slice(0, 240),
              hint: x.input?.hint?.slice(0, 80)
            }))
          )
      } else if (!begun) return
      else if (u.sessionUpdate === 'agent_message_chunk') emit(u.content.text || '')
      else if (u.sessionUpdate === 'plan')
        emit(
          u.entries.map((x: { status: string; content: string }) => x.status + ' · ' + x.content).join('\n'),
          'plan'
        )
      else if (u.sessionUpdate.startsWith('tool_call')) {
        const parts = Array.isArray(u.content) ? u.content : []
        const diffs = parts.filter((c: { type: string }) => c.type === 'diff')
        const output = parts
          .map((c: { content?: { text?: string } }) => c.content?.text)
          .filter(Boolean)
          .join('\n')
        emit(
          JSON.stringify({
            ...u,
            ...named(u),
            id: u.toolCallId,
            input: u.rawInput,
            output: output || u.rawOutput,
            status: ['pending', 'in_progress'].includes(u.status) ? 'running' : u.status
          }),
          'tool'
        )
        for (const diff of diffs)
          emit(
            JSON.stringify({
              path: diff.path,
              diff: [
                ...(diff.oldText ?? '').split('\n').map((x: string) => '- ' + x),
                ...(diff.newText ?? '').split('\n').map((x: string) => '+ ' + x)
              ].join('\n')
            }),
            'diff'
          )
      } else if (u.sessionUpdate === 'usage_update') Object.assign(usage, u)
    } else if (method === 'session/request_permission') {
      const options: { name: string; kind?: string; optionId: string }[] = p.options
      // The card has its own way to say no, which answers with the agent's plain refusal.
      const refusal = options.find((o) => o.kind === 'reject_once')
      const offered = options.filter((o) => o !== refusal)
      const free =
        options.find((o) => o.kind === 'allow_once') ?? options.find((o) => o.kind === 'allow_always')
      if (refuses)
        return send({
          id,
          result: {
            outcome: refusal ? { outcome: 'selected', optionId: refusal.optionId } : { outcome: 'cancelled' }
          }
        })
      const once = options.find((o) => o.kind === 'allow_once')
      if (once && ours(p.toolCall))
        return send({ id, result: { outcome: { outcome: 'selected', optionId: once.optionId } } })
      if (access === 'full' && free)
        return send({ id, result: { outcome: { outcome: 'selected', optionId: free.optionId } } })
      const index = await ask(
        'permission',
        p.toolCall,
        offered.map((o) =>
          o.kind === 'allow_once' ? 'allow' : o.kind === 'allow_always' ? 'allowAlways' : o.name
        ),
        gone.signal
      )
      const chosen = typeof index === 'number' ? offered[index] : signal.aborted ? undefined : refusal
      send({
        id,
        result: {
          outcome: chosen ? { outcome: 'selected', optionId: chosen.optionId } : { outcome: 'cancelled' }
        }
      })
    } else if (method === 'elicitation/create') {
      const answer = refuses ? undefined : await ask('question', p, [], gone.signal)
      send({
        id,
        result:
          typeof answer === 'string' && answer
            ? { action: 'accept', content: JSON.parse(answer) }
            : { action: 'decline' }
      })
    } else if (id !== undefined) send({ id, error: { code: -32601, message: 'Unsupported' } })
  }
  require('node:readline')
    .createInterface({ input: child.stdout })
    .on('line', (l: string) => receive(l).catch(fail))
  try {
    if (mcp) {
      await call('initialize', {
        protocolVersion: '2025-06-18',
        clientInfo: { name: 'shikaki', version: release },
        capabilities: { elicitation: {} }
      })
      send({ method: 'notifications/initialized' })
      const { tools } = z
        .object({ tools: z.array(z.looseObject({ name: z.string() })) })
        .parse(await call('tools/list', {}))
      if (!body.trim() || body === '*') {
        emit(JSON.stringify(tools, null, 2))
        return {}
      }
      const { name, arguments: input } = JSON.parse(body)
      if (!tools.some((x) => x.name === name)) throw Error('Tool')
      if (access !== 'full' && (await ask('permission', { name, input }, ['allow'])) !== 0)
        throw Error('Denied')
      emit(JSON.stringify({ name, input }), 'tool')
      const out = z
        .object({
          content: z.array(z.looseObject({ text: z.string().optional() })),
          isError: z.boolean().optional()
        })
        .parse(await call('tools/call', { name, arguments: input }))
      emit(out.content.map((x) => x.text || JSON.stringify(x)).join('\n'))
      if (out.isError) throw Error('MCP')
      return {}
    }
    const init = sessionReply.parse(await call('initialize', { protocolVersion: 1, clientCapabilities: {} }))
    const { loadSession, sessionCapabilities, promptCapabilities } = init.agentCapabilities ?? {}
    if (start.since && !newer(init.agentInfo?.version ?? '', start.since)) throw Error('Agent too old')
    const sees = !!promptCapabilities?.image
    if (!sees) await leavePictures(ask, images)
    const load = t.remote && (loadSession || !!sessionCapabilities?.resume)
    const opened = sessionReply.parse(
      await call(!load ? 'session/new' : sessionCapabilities?.resume ? 'session/resume' : 'session/load', {
        cwd: t.root,
        mcpServers: [
          // They are programs of their own, so they do not come along where it has to be held.
          ...(start.mode ? [] : serversFor(options, init.agentCapabilities?.mcpCapabilities)),
          ...(door ? [door.server] : [])
        ],
        ...(load ? { sessionId: t.remote } : {})
      })
    )
    sessionId = opened.sessionId || t.remote
    const { effort, model, mode, traits } = settingsOf(opened)
    const models =
      model?.options ?? opened.models?.availableModels.map((x) => ({ value: x.modelId, name: x.name })) ?? []
    options.offer?.({
      // Its modes are not those the person could choose from.
      ...(!start.mode && { traits }),
      models: models.map((x) => x.value),
      names: Object.fromEntries(models.flatMap((x) => (x.name ? [[x.value, x.name.slice(0, 120)]] : []))),
      efforts: effort && { '': effort.options.map((x) => x.value) }
    })
    const set = (configId: string, value: string) =>
      call('session/set_config_option', { sessionId, configId, value })
    if (t.model)
      if (model) await set(model.id, t.model)
      else await call('session/set_model', { sessionId, modelId: t.model })
    if (t.effort) await set(effort?.id || 'thought_level', t.effort)
    if (start.mode && modeOf(opened) !== start.mode) {
      const now = mode ? await set(mode.id, start.mode) : undefined
      if (modeOf(sessionReply.parse(now ?? {})) !== start.mode) throw Error('Not held to reading')
    }
    for (const { id, options: all, standard } of start.mode ? [] : traits) {
      const value =
        id === 'mode'
          ? modeFor(all, { now: standard, wanted: options.chosen?.mode, access })
          : options.chosen?.[id]
      // What was chosen may be gone after an update of the agent.
      if (!value || value === standard || !all.some((x) => x.value === value)) continue
      if (id === 'mode' && !mode) await call('session/set_mode', { sessionId, modeId: value })
      else await set(id === 'mode' ? mode!.id : id, value)
    }
    /** A word with a slash runs a command, which may bring a mode and programs of its own. */
    const unslashed = (text: string) =>
      start.mode && text.trimStart().startsWith('/') ? '\u200b' + text : text
    begun = true
    const answer = sessionReply.parse(
      await call('session/prompt', {
        sessionId,
        prompt: [
          { type: 'text', text: unslashed(lead(options, !load) + (sees ? body : unlisted(body, images))) },
          ...(sees ? images : []).map((i) => ({ type: 'image', mimeType: i.mime, data: i.data }))
        ]
      })
    )
    if (left) throw Error('Not held to reading')
    if (door && !door.reached()) options.unreached?.()
    return { remote: sessionId, usage: answer.usage || usage }
  } catch (e) {
    throw left ? Error('Not held to reading') : e
  } finally {
    door?.close()
    // One that is held, or that the person stopped, does not stay behind with what it started.
    if (!left && (start.mode || signal.aborted)) void stopTree(child, 500, () => stopAgent(child))
    else if (!left) stopAgent(child)
  }
}
export { rpc }
