import { release } from '../../shared/identity'
import { z } from 'zod'
const choice = z.object({
  value: z.string(),
  name: z.string().nullish(),
  description: z.string().nullish()
})
const sessionReply = z.object({
  sessionId: z.string().optional(),
  usage: z.record(z.string(), z.unknown()).optional(),
  models: z.object({ availableModels: z.array(z.object({ modelId: z.string() })) }).nullish(),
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
import { launchAgent, stopAgent } from '../system/launch'
import { lead } from './attached'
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
async function rpc(cmd: string, args: string[], options: AgentOptions) {
  const { thread: t, body, images, emit, signal, ask, mcp, access } = options
  const child = launchAgent(cmd, args, { cwd: t.root, signal })
  child.stderr.resume()
  const pending = new Map(),
    usage = {}
  let n = 0,
    closed = false,
    // Taking a conversation up again repeats all of it first.
    begun = false,
    sessionId: string | null | undefined
  const send = (obj: object) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...obj }) + '\n')
  function fail() {
    closed = true
    for (const item of pending.values()) item.reject(Error('RPC disconnected'))
    pending.clear()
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
  async function receive(line: string) {
    const { id, method, params: p, result, error } = JSON.parse(line)
    if (!method) {
      const item = pending.get(id)
      pending.delete(id)
      if (error) item?.reject(Error(error.message))
      else item?.resolve(result)
    } else if (method === 'session/update') {
      const u = p.update
      if (u.sessionUpdate === 'available_commands_update') {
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
      if (access === 'full' && free)
        return send({ id, result: { outcome: { outcome: 'selected', optionId: free.optionId } } })
      const index = await ask(
        'permission',
        p.toolCall,
        offered.map((o) =>
          o.kind === 'allow_once' ? 'allow' : o.kind === 'allow_always' ? 'allowAlways' : o.name
        )
      )
      const chosen = typeof index === 'number' ? offered[index] : signal.aborted ? undefined : refusal
      send({
        id,
        result: {
          outcome: chosen ? { outcome: 'selected', optionId: chosen.optionId } : { outcome: 'cancelled' }
        }
      })
    } else if (method === 'elicitation/create') {
      const answer = await ask('question', p, [])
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
    const { loadSession, sessionCapabilities } = init.agentCapabilities ?? {}
    const load = t.remote && (loadSession || !!sessionCapabilities?.resume)
    const start = sessionReply.parse(
      await call(!load ? 'session/new' : sessionCapabilities?.resume ? 'session/resume' : 'session/load', {
        cwd: t.root,
        mcpServers: serversFor(options, init.agentCapabilities?.mcpCapabilities),
        ...(load ? { sessionId: t.remote } : {})
      })
    )
    sessionId = start.sessionId || t.remote
    const { effort, model, mode, traits } = settingsOf(start)
    const models =
      model?.options.map((x) => x.value) ?? start.models?.availableModels.map((x) => x.modelId) ?? []
    options.offer?.({
      traits,
      models,
      efforts: effort && { '': effort.options.map((x) => x.value) }
    })
    const set = (configId: string, value: string) =>
      call('session/set_config_option', { sessionId, configId, value })
    if (t.model)
      if (model) await set(model.id, t.model)
      else await call('session/set_model', { sessionId, modelId: t.model })
    if (t.effort) await set(effort?.id || 'thought_level', t.effort)
    for (const { id, options: all, standard } of traits) {
      const value = options.chosen?.[id]
      // What was chosen may be gone after an update of the agent.
      if (!value || value === standard || !all.some((x) => x.value === value)) continue
      if (id === 'mode' && !mode) await call('session/set_mode', { sessionId, modeId: value })
      else await set(id === 'mode' ? mode!.id : id, value)
    }
    begun = true
    const answer = sessionReply.parse(
      await call('session/prompt', {
        sessionId,
        prompt: [
          { type: 'text', text: lead(options, !load) + body },
          ...images.map((i) => ({ type: 'image', mimeType: i.mime, data: i.data }))
        ]
      })
    )
    return { remote: sessionId, usage: answer.usage || usage }
  } finally {
    stopAgent(child)
  }
}
export { rpc }
