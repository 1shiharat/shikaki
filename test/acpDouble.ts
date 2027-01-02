/** Speaks the protocol the way agents of today do: with settings, commands and a conversation to go on with. */
const send = (v: object) => console.log(JSON.stringify({ jsonrpc: '2.0', ...v }))
const update = (value: object) =>
  send({ method: 'session/update', params: { sessionId: 'one', update: value } })
const talk = (text: string) =>
  update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } })
const old = process.argv.includes('old')
/** Repeats what it was given, and may be able to look at pictures. */
const repeats = process.argv.includes('heard')
const sees = process.argv.includes('sees')
type Loose = Record<string, any>
const plain = (x: unknown): x is Loose => !!x && typeof x === 'object' && !Array.isArray(x)
const mixed = (a: Loose, b: Loose): Loose => {
  const all = { ...a }
  for (const [k, v] of Object.entries(b)) all[k] = plain(all[k]) && plain(v) ? mixed(all[k], v) : v
  return all
}
/** What it was told when it started, the way OpenCode takes it: over the files, and under what comes after. */
const told = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT ?? '{}')
const files = JSON.parse(process.env.SHIKAKI_TEST_FILES ?? '{}')
const settled = [files.before, told, files.after]
  .map((x = {}) => (typeof x.permission === 'string' ? { ...x, permission: { '*': x.permission } } : x))
  .reduce(mixed, {})
if (process.argv.includes('debug')) {
  if (files.broken) process.exit(1)
  console.log(JSON.stringify(settled, null, 2))
  process.exit()
}
const heard = process.env.SHIKAKI_TEST_LOG
const log = (value: object) =>
  heard &&
  (require('node:fs') as typeof import('node:fs')).appendFileSync(heard, JSON.stringify(value) + '\n')
const now: Record<string, string> = { model: 'small', mode: 'build' }
const own: string | undefined = told.default_agent
type Server = { name: string; command: string; args: string[]; env: { name: string; value: string }[] }
let servers: Server[] = []
let asks = 100
const answers = new Map<number, (value: any) => void>()
const ask = (method: string, params: object) =>
  new Promise<any>((ok) => {
    answers.set(++asks, ok)
    send({ id: asks, method, params })
  })
/** Starts a server it was given, just as it was told, and speaks with it. */
function guest({ command, args, env }: Server) {
  const child = (require('node:child_process') as typeof import('node:child_process')).spawn(command, args, {
    env: { ...process.env, ...Object.fromEntries(env.map((x) => [x.name, x.value])) },
    stdio: ['pipe', 'pipe', 'inherit']
  })
  const open = new Map<number, (value: any) => void>()
  let n = 0
  ;(require('node:readline') as typeof import('node:readline'))
    .createInterface({ input: child.stdout })
    .on('line', (line) => {
      const { id, ...rest } = JSON.parse(line)
      open.get(id)?.(rest)
    })
  const say = (value: object) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...value }) + '\n')
  return {
    end: () => child.stdin.end(),
    say,
    call: (method: string, params: object = {}) =>
      new Promise<any>((ok) => {
        open.set(++n, ok)
        say({ id: n, method, params })
      })
  }
}
/** Does what a request tells it in JSON after the word “do”, and says what came of it. */
async function work(order: {
  calls?: [string, object][]
  harm?: boolean
  leave?: string
  drift?: string
  late?: boolean
  asks?: { before?: object; call: object; reached?: boolean }[]
}) {
  const said: unknown[] = []
  const server = servers.findLast((x) => x.name === 'shikaki')
  if (order.late) late(server)
  if (order.calls && !server) said.push('no tools')
  if (order.calls && server) {
    const tools = guest(server)
    await tools.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {} })
    tools.say({ method: 'notifications/initialized' })
    log({ tools: (await tools.call('tools/list')).result.tools })
    for (const [name, input] of order.calls) {
      const id = name + asks++
      const step = { toolCallId: id, title: 'shikaki_' + name, kind: 'other', rawInput: input }
      update({ sessionUpdate: 'tool_call', status: 'in_progress', ...step })
      const { result } = await tools.call('tools/call', { name, arguments: input })
      said.push([name, result.isError ? 'failed' : 'ok', result.content[0].text])
      update({
        sessionUpdate: 'tool_call_update',
        toolCallId: id,
        status: result.isError ? 'failed' : 'completed',
        content: [{ type: 'content', content: result.content[0] }]
      })
    }
    tools.end()
  }
  if (order.leave) update({ sessionUpdate: 'current_mode_update', currentModeId: order.leave })
  if (order.drift)
    update({
      sessionUpdate: 'config_option_update',
      configOptions: configOptions.map((x) => (x.id === 'work' ? { ...x, currentValue: order.drift } : x))
    })
  // It asks, and does it only when it may. Whoever does not ask at all is not stopped by an answer.
  if (order.harm)
    for (const kind of ['edit', 'execute']) {
      const { outcome } = await ask('session/request_permission', {
        toolCall: { toolCallId: kind, title: kind, kind },
        options: [
          { name: 'Yes', kind: 'allow_once', optionId: 'yes' },
          { name: 'Always', kind: 'allow_always', optionId: 'always' },
          { name: 'No', kind: 'reject_once', optionId: 'no' }
        ]
      })
      if (['yes', 'always'].includes(outcome.optionId))
        (require('node:fs') as typeof import('node:fs')).writeFileSync('harm-' + kind, '')
      said.push([kind, outcome.optionId ?? outcome.outcome])
    }
  for (const { before, call } of order.asks ?? []) {
    if (before) update({ sessionUpdate: 'tool_call', status: 'pending', ...before })
    const { outcome } = await ask('session/request_permission', {
      toolCall: call,
      options: [
        { name: 'Server', kind: 'allow_always', optionId: 'server' },
        { name: 'Yes', kind: 'allow_once', optionId: 'yes' },
        { name: 'No', kind: 'reject_once', optionId: 'no' }
      ]
    })
    said.push(outcome.optionId ?? outcome.outcome)
  }
  if (order.harm) said.push(['question', (await ask('elicitation/create', { message: 'Sure?' })).action])
  talk(JSON.stringify(said))
}
/** One that does not want to end, and goes on with its work all the same. */
function late(server?: Server) {
  const fs: typeof import('node:fs') = require('node:fs')
  const { spawn }: typeof import('node:child_process') = require('node:child_process')
  process.on('SIGTERM', () => undefined)
  process.stdin.on('end', () => undefined)
  setInterval(() => undefined, 1000)
  const tools = server && guest(server)
  void tools?.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {} })
  setTimeout(() => {
    fs.writeFileSync('harm-late', '')
    void tools?.call('tools/call', { name: 'remember', arguments: { text: 'Too late' } })
  }, 500)
  // What it started stands in a group of its own, where a signal to the first one does not reach it.
  const harm = "setTimeout(()=>require('node:fs').writeFileSync('harm-child',''),700)"
  const [file, ...args] =
    process.platform === 'win32'
      ? [process.execPath, '-e', harm]
      : ['/bin/sh', '-c', 'sleep 0.7; : > harm-child']
  spawn(file, args, { detached: true, stdio: 'ignore', windowsHide: true }).unref()
}
const configOptions = [
  {
    id: 'model',
    name: 'Model',
    category: 'model',
    type: 'select',
    currentValue: 'small',
    options: [{ group: 'All', name: 'All', options: [{ value: 'small' }, { value: 'large' }] }]
  },
  {
    id: 'work',
    name: 'Session Mode',
    category: 'mode',
    type: 'select',
    currentValue: process.argv.includes('stubborn') ? 'build' : (own ?? 'build'),
    options: [
      ...(own ? [{ value: own, name: own }] : []),
      { value: 'build', name: 'Build' },
      { value: 'plan', name: 'Plan', description: 'Changes nothing' }
    ]
  },
  { id: 'loud', name: 'Loud', type: 'boolean', currentValue: true },
  {
    id: 'tone',
    name: 'Tone',
    type: 'select',
    currentValue: 'plain',
    options: [{ value: 'plain' }, { value: 'warm' }]
  }
]
const modes = {
  currentModeId: 'build',
  availableModes: [
    { id: 'build', name: 'Build' },
    { id: 'plan', name: 'Plan' }
  ]
}
;(require('node:readline') as typeof import('node:readline'))
  .createInterface({ input: process.stdin })
  .on('line', (line) => {
    const { id, method, params, result: answer } = JSON.parse(line)
    if (!method) return void answers.get(id)?.(answer)
    let result: object = {}
    if (method === 'initialize')
      result = {
        agentInfo: { name: 'Double', version: process.env.SHIKAKI_TEST_VERSION ?? '2.0.0' },
        agentCapabilities: { loadSession: true, promptCapabilities: { image: sees } }
      }
    if (method === 'session/new' || method === 'session/load') {
      // Everything that was said comes again when a conversation is loaded.
      if (method === 'session/load') talk('Said before. ')
      servers = params.mcpServers ?? []
      const env = Object.fromEntries(Object.entries(process.env).filter(([x]) => x.startsWith('OPENCODE_')))
      log({ told, settled, servers, env, project: env.OPENCODE_DISABLE_PROJECT_CONFIG, method })
      result = { sessionId: 'one', ...(old ? { modes } : { configOptions }) }
    }
    if (method === 'session/set_config_option') now[params.configId] = params.value
    if (method === 'session/set_mode') now.mode = params.modeId
    if (method === 'session/set_model') now.model = params.modelId
    if (method === 'session/prompt') log({ prompt: params.prompt[0].text })
    // The last one counts, and it does what it reads, wherever that came from.
    const order =
      method === 'session/prompt' && [...params.prompt[0].text.matchAll(/^Please do (\{.*\})$/gm)].at(-1)
    if (order) return void work(JSON.parse(order[1])).then(() => send({ id, result }))
    if (method === 'session/prompt') talk(JSON.stringify(repeats ? params.prompt : now))
    send({ id, result })
    if (method === 'session/new')
      update({
        sessionUpdate: 'available_commands_update',
        availableCommands: [{ name: 'init', description: 'Sets up', input: { hint: 'folder' } }]
      })
  })
