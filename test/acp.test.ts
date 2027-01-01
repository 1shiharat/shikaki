const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { agent } = require('../dist/main/agents/agents') as typeof import('../main/agents/agents')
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
