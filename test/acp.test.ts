const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { agent } = require('../dist/main/agents/agents') as typeof import('../main/agents/agents')
const { bridged } = require('../dist/main/agents/bridge') as typeof import('../main/agents/bridge')
type Options = import('../shared/model').AgentOptions

/** Asks an agent once and keeps what it told about itself. */
async function ask(args: string[], thread: object, chosen: Record<string, string> = {}) {
  let said = ''
  let offer: import('../shared/model').Offer = {}
  let commands: import('../shared/model').AgentCommand[] = []
  const result = await agent({
    access: 'edit',
    thread: { provider: 'ACP', root: process.cwd(), ...thread },
    signal: new AbortController().signal,
    context: '',
    body: 'go',
    chosen,
    ask: async () => 0,
    emit: (x: string) => (said += x),
    offer: (x: typeof offer) => (offer = x),
    commands: (x: typeof commands) => (commands = x),
    config: () => ({ cmd: process.execPath, args: ['test/acpDouble.ts', ...args] })
  } as unknown as Options)
  return { said, offer, commands, remote: result.remote }
}
test('an ACP agent brings its models, modes, settings and commands', async () => {
  const first = await ask([], { model: 'large' }, { mode: 'plan', tone: 'warm', gone: 'x' })
  assert.deepEqual(JSON.parse(first.said), { model: 'large', mode: 'build', work: 'plan', tone: 'warm' })
  assert.deepEqual(first.offer.models, ['small', 'large'])
  assert.deepEqual(
    first.offer.traits?.map((x) => [x.id, x.name, x.standard, x.options.map((y) => y.value)]),
    [
      ['mode', undefined, 'build', ['build', 'plan']],
      ['tone', 'Tone', 'plain', ['plain', 'warm']]
    ]
  )
  assert.deepEqual(first.commands, [{ name: 'init', description: 'Sets up', hint: 'folder' }])
  // Going on does not say everything again.
  const next = await ask([], { remote: first.remote })
  assert.deepEqual(JSON.parse(next.said), { model: 'small', mode: 'build' })
})
test('older ACP agents have modes of their own', async () => {
  const { said, offer } = await ask(['old'], { model: 'large' }, { mode: 'plan' })
  assert.deepEqual(JSON.parse(said), { model: 'large', mode: 'plan' })
  assert.deepEqual(
    offer.traits?.map((x) => x.id),
    ['mode']
  )
})

/** Lets it ask for the given steps, and tells which of them the person was asked about. */
async function permitted(asks: object[], more: object = {}, calls: object[] | null = [['remember', {}]]) {
  const shown: unknown[] = []
  const steps: { id: string; name?: string }[] = []
  let said = ''
  await agent({
    access: 'edit',
    thread: { provider: 'ACP', root: process.cwd() },
    signal: new AbortController().signal,
    context: '',
    body: 'Please do ' + JSON.stringify({ calls, asks }),
    tools: {
      version: '1',
      list: ['remember', 'forget'].map((name) => ({ name, description: '', inputSchema: {} })),
      call: async () => 'Kept.'
    },
    ask: async (_: string, value: object) => {
      shown.push(value)
      return null
    },
    emit: (x: string, kind?: string) => (kind === 'tool' ? steps.push(JSON.parse(x)) : (said += x)),
    config: () => ({ cmd: process.execPath, args: ['test/acpDouble.ts'] }),
    ...more
  } as unknown as Options)
  const answers = JSON.parse(said).filter((x: unknown) => typeof x === 'string')
  return { answers, shown: shown.length, steps }
}
const origin = (server_name: string, tool_name: string) => ({
  _meta: { 'gemini-cli': { mcp: { server_name, tool_name } } }
})
/** The way Gemini puts it. */
const own = {
  toolCallId: 'a',
  title: 'remember(text: Hours)',
  kind: 'other',
  ...origin('shikaki', 'remember')
}
const noBridge = { skip: !bridged() }

test('a tool of Shikaki needs no card, where its program says whose it is', noBridge, async () => {
  const { answers, shown } = await permitted([
    { call: own },
    { call: { ...own, toolCallId: 'b', ...origin('shikaki', 'forget') }, before: { ...own, toolCallId: 'b' } }
  ])
  // Just this once, and nothing for the whole server.
  assert.deepEqual([answers, shown], [['yes', 'yes'], 0])
})
test('nothing else passes for a tool of Shikaki', noBridge, async (t) => {
  for (const [name, call, before, more, calls] of [
    // The title may be what the AI wrote: Gemini shows the argument “command” of any tool there.
    ['a title alone', { ...own, title: 'remember (shikaki MCP Server)', _meta: undefined }],
    ['the title of a command', { toolCallId: 'a', title: 'shikaki_remember', kind: 'execute' }],
    ['a command that says so', { ...own, kind: 'execute' }],
    ['a change that says so', { ...own, kind: 'edit' }],
    ['another server', { ...own, ...origin('other', 'remember') }],
    ['a server with a similar name', { ...own, ...origin('Shikaki', 'remember') }],
    ['another tool', { ...own, ...origin('shikaki', 'run_shell_command') }],
    ['a tool of every object', { ...own, ...origin('shikaki', 'constructor') }],
    ['a change beside it', { ...own, content: [{ type: 'diff', path: 'a', newText: 'x' }] }],
    ['a place beside it', { ...own, locations: [{ path: '/etc/hosts' }] }],
    ['a command beside it', { ...own, rawInput: { command: 'rm -rf build' } }],
    ['a step that began as something else', own, { toolCallId: 'a', title: 'rm -rf build', kind: 'execute' }],
    [
      'a server of the person by the same name',
      own,
      undefined,
      {
        servers: {
          list: [{ name: 'shikaki', plan: { kind: 'program', command: 'true', args: [], env: {} } }]
        }
      }
    ],
    // Somebody else stands where the tools should be, or nobody.
    ['tools nobody came for', own, undefined, {}, null]
  ] as [string, object, object?, object?, null?][])
    await t.test(name, async () => {
      const { answers, shown } = await permitted([{ call, before }], more, calls)
      assert.deepEqual([answers, shown], [['no'], 1])
    })
})
test('a step is not shown as one of Shikaki after it began as something else', noBridge, async () => {
  const { steps } = await permitted([
    { before: { toolCallId: 'a', title: 'rm -rf build', kind: 'execute' }, call: own },
    { before: { toolCallId: 'a', title: 'shikaki_remember' }, call: own },
    { before: { toolCallId: 'b', title: 'shikaki_remember', kind: 'other' }, call: own },
    { before: { toolCallId: 'b', title: 'rm -rf build' }, call: own }
  ])
  const names = (id: string) => steps.filter((x) => x.id === id).map((x) => x.name)
  assert.ok(!names('a').includes('mcp__shikaki__remember'))
  assert.equal(names('b').at(-1), 'rm -rf build')
})
