const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')
const { claude } = require('../dist/main/agents/dialogue') as typeof import('../main/agents/dialogue')
const { runner } = require('../dist/main/sessions/runner') as typeof import('../main/sessions/runner')
const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
const { accessOf } = require('../dist/main/policy/access') as typeof import('../main/policy/access')
const { savedAccess, accessChoices, editKey } =
  require('../dist/shared/catalog') as typeof import('../shared/catalog')
const { claudeDouble } = require('./claudeDouble.ts') as { claudeDouble: (dir: string) => string }
type Options = import('../shared/model').AgentOptions
type Access = import('../shared/catalog').Access

const setup = (t: import('node:test').TestContext) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'claude-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const file = claudeDouble(root)
  const log = () =>
    fs
      .readFileSync(path.join(root, 'log'), 'utf8')
      .trim()
      .split('\n')
      .map((x) => JSON.parse(x))
  return { root, file, log, answers: () => log().flatMap((x) => (x.answer ? [x.answer] : [])) }
}
const run = async (place: ReturnType<typeof setup>, body: string, more: Partial<Options> = {}) => {
  const out: [string, string][] = []
  const cards: { kind: string; value: any; options?: string[] }[] = []
  const result = await claude(
    {
      thread: { root: place.root, provider: 'claude', remote: null } as Options['thread'],
      access: 'edit',
      signal: new AbortController().signal,
      body,
      context: 'before\n',
      images: [],
      files: [],
      env: { ...process.env, CLAUDE_CONFIG_DIR: path.join(place.root, 'config') },
      emit: (text, role = 'assistant') => out.push([role, text]),
      config: () => ({}),
      plugin: async () => '',
      ...more,
      ask: async (kind, value, options, signal) => {
        cards.push({ kind, value, options })
        return more.ask ? more.ask(kind, value, options, signal) : 0
      }
    },
    place.file
  )
  const words = out
    .filter(([role]) => role === 'assistant')
    .map(([, x]) => x)
    .join('')
  return { out, cards, result, words }
}
const skip = process.platform === 'win32'

test('each access starts Claude Code with its own limits', { skip }, async (t) => {
  const place = setup(t)
  const flags = async (access: Access, more: Partial<Options> = {}) => {
    await run(place, 'hello', { access, ...more })
    const args: string[] = place.log().findLast((x) => x.args).args
    return { args, mode: args[args.indexOf('--permission-mode') + 1] }
  }
  const read = await flags('read')
  assert.equal(read.mode, 'plan')
  for (const x of ['--restricted', '--strict-mcp-config', '--disable-slash-commands'])
    assert.ok(read.args.includes(x), x)
  assert.equal(read.args[read.args.indexOf('--tools') + 1], 'Read,Glob,Grep,AskUserQuestion')
  const edit = await flags('edit', { approved: ['Bash(npm test:*)', 'mcp__docs__find'] })
  assert.equal(edit.mode, 'acceptEdits')
  for (const x of ['--restricted', '--strict-mcp-config', '--disable-slash-commands', '--tools'])
    assert.ok(!edit.args.includes(x), x)
  const at = edit.args.indexOf('--allowedTools')
  assert.deepEqual(edit.args.slice(at + 1, at + 3), ['Bash(npm test:*)', 'mcp__docs__find'])
  const full = await flags('full')
  assert.equal(full.mode, 'bypassPermissions')
  // An organization that forbids outside tools keeps connected servers off at every level.
  assert.ok((await flags('full', { isolated: true })).args.includes('--strict-mcp-config'))
})

test('a command waits for the person, and a refusal does not end the request', { skip }, async (t) => {
  const place = setup(t)
  const { cards, words, out, result } = await run(place, 'run')
  assert.equal(cards[0].kind, 'permission')
  assert.equal(cards[0].value.rawInput.command, 'npm test')
  assert.deepEqual(cards[0].value.rules, ['Bash(npm test:*)'])
  assert.deepEqual(cards[0].options, ['allow', 'allowInChat'])
  assert.deepEqual(place.answers()[0], {
    behavior: 'allow',
    updatedInput: { command: 'npm test', description: 'Run the tests' }
  })
  assert.equal(words, 'after allow')
  assert.deepEqual(result, {
    remote: 's1',
    cost: 0.5,
    usage: { input_tokens: 5, output_tokens: 7 }
  })
  assert.equal(JSON.parse(out.filter(([role]) => role === 'tool')[1][1]).status, 'completed')

  const refused = await run(place, 'run', { ask: async () => null })
  assert.equal(place.answers()[1].behavior, 'deny')
  assert.equal(refused.words, 'after deny')

  // Remembered for this conversation only. The settings of the project stay as they are.
  const kept: string[][] = []
  await run(place, 'run', { ask: async () => 1, approve: (rules) => kept.push(rules) })
  assert.deepEqual(kept, [['Bash(npm test:*)']])
  const [update] = place.answers()[2].updatedPermissions
  assert.equal(update.destination, 'session')
})

test('questions, plans and withdrawn requests reach the person as cards', { skip }, async (t) => {
  const place = setup(t)
  const asked = await run(place, 'ask', { ask: async () => '{"0":"Tea","1":["A","B"]}' })
  assert.equal(asked.cards[0].kind, 'question')
  assert.ok(asked.cards[0].value.questions.every((x: { allowFreeText: boolean }) => x.allowFreeText))
  assert.deepEqual(place.answers()[0].updatedInput.answers, { 'Which?': 'Tea', 'Many?': ['A', 'B'] })
  await run(place, 'ask', { ask: async () => null })
  assert.equal(place.answers()[1].behavior, 'deny')

  const planned = await run(place, 'plan')
  assert.deepEqual(
    planned.cards.map((x) => [x.value.name, x.options]),
    [['ExitPlanMode', ['approvePlan']]]
  )
  assert.match(planned.words, /# My plan[\s\S]*built/)
  const order = place.log().slice(place.log().findLastIndex((x) => x.args))
  const back = order.findIndex((x) => x.control?.subtype === 'set_permission_mode')
  assert.equal(order[back].control.mode, 'acceptEdits')
  assert.ok(back < order.findLastIndex((x) => x.answer?.behavior === 'allow'))

  let signal: AbortSignal | undefined
  const late = await run(place, 'cancel', {
    ask: (_kind, _value, _options, withdrawn) =>
      new Promise((ok) => {
        signal = withdrawn
        withdrawn?.addEventListener('abort', () => ok(null))
      })
  })
  assert.ok(signal?.aborted)
  assert.equal(late.words, 'went on cancelled')
  await run(place, 'unknown')
  assert.equal(place.answers().at(-1).subtype, 'error')
})

test('subagents, plans, skills, images and errors are read correctly', { skip }, async (t) => {
  const place = setup(t)
  const inner = await run(place, 'agents')
  assert.equal(inner.words, 'outer')
  assert.equal(inner.result.remote, 's1')
  assert.deepEqual(inner.result.usage, { input_tokens: 5, output_tokens: 7 })
  // What it did along the way is kept apart from the conversation.
  const tools = inner.out.filter(([role]) => role === 'tool').map(([, x]) => JSON.parse(x).id)
  assert.deepEqual(tools, ['a1', 'a1'])

  const steps = await run(place, 'steps')
  assert.ok(steps.out.every(([role]) => role !== 'tool'))
  assert.deepEqual(JSON.parse(steps.out.filter(([role]) => role === 'plan').at(-1)![1]).items, [
    { text: 'One', completed: true, active: false },
    { text: 'Two', completed: false, active: false }
  ])

  let offered: unknown
  await run(place, '/review 12', {
    commands: (list) => (offered = list),
    images: [{ name: 'a.png', mime: 'image/png', data: 'YQ==' }]
  })
  assert.deepEqual(offered, [
    { name: 'review', description: 'Reviews changes', hint: '<pr>' },
    { name: 'compact', description: 'Summarizes the conversation', hint: undefined }
  ])
  // A slash command has to come first, so what was said before stays out.
  assert.equal(place.log().at(-1).text, '/review 12[image]')
  await assert.rejects(run(place, 'broken'), /No credit/)
  const before = Date.now()
  await run(place, 'hang')
  assert.ok(Date.now() - before < 2500)
})

test(
  'picking a conversation up again waits for the real answer and counts only its cost',
  {
    skip
  },
  async (t) => {
    const place = setup(t)
    const thread = { root: place.root, provider: 'claude', remote: 'leftover' } as Options['thread']
    const again = await run(place, 'run', { thread, spent: 0.25 })
    assert.equal(again.words, 'after allow')
    assert.equal(again.result.cost, 0.25)
    // A total below the known one means the agent started counting anew.
    assert.equal((await run(place, 'hello', { thread, spent: 3 })).result.cost, 0.5)
  }
)

test('stopping also ends what the agent started', { skip }, async (t) => {
  const place = setup(t)
  const stop = new AbortController()
  const alive = (pid: number) => {
    try {
      process.kill(pid, 0)
      return true
    } catch {
      return false
    }
  }
  const going = run(place, 'sleep', {
    signal: stop.signal,
    emit: () => setTimeout(() => stop.abort(), 50)
  })
  await going
  const { pid } = place.log().find((x) => x.pid)
  assert.ok(pid && !alive(pid))
  assert.ok(place.log().some((x) => x.control?.subtype === 'interrupt'))
})

test('access is kept per conversation and never widens by itself', () => {
  assert.deepEqual(
    [true, false, 'edit', 'full', 'read', undefined, 'other', 1].map((x) => savedAccess(x, 'claude')),
    ['edit', 'read', 'edit', 'full', 'read', 'read', 'read', 'read']
  )
  // These never ask, so calling it anything less than everything would be wrong.
  assert.equal(savedAccess(true, 'aider'), 'full')
  assert.deepEqual(accessChoices('aider'), ['read', 'full'])
  assert.deepEqual(accessChoices('local'), [])
  const s = open(':memory:')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'access-'))
  const sid = Number(s.project(root))
  s.run("update threads set provider='claude' where id=?", sid)
  const now = () => accessOf(s, s.thread(sid))
  assert.equal(now(), 'edit')
  s.set('accessSince', sid)
  assert.equal(now(), 'read')
  s.set('accessSince', 0)
  s.set('personalPolicy', { version: 1, permissions: 'read' })
  assert.equal(now(), 'read')
  s.set('personalPolicy', { version: 1, permissions: 'review' })
  assert.equal(now(), 'read')
  s.set('personalPolicy', null)
  s.set(editKey(sid, 'claude'), 'full')
  assert.equal(now(), 'full')
  s.db.close()
  fs.rmSync(root, { recursive: true, force: true })
})

test('allowing everything answers the open card, unless the rules forbid it', async (t) => {
  const s = open(':memory:')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'follow-'))
  t.after(() => {
    s.db.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const sid = Number(s.project(root))
  s.run("update threads set provider='claude' where id=?", sid)
  let forbidden = true
  const seen: unknown[] = []
  const heard: Access[] = []
  const r = runner(s, () => undefined, {
    guard: () => {
      if (forbidden && s.read(editKey(sid, 'claude')) === 'full') throw Error('Policy')
    },
    execute: async ({ ask, follow, emit }) => {
      follow?.((x) => heard.push(x))
      emit(JSON.stringify({ id: 'b1', name: 'Bash', status: 'running' }), 'tool')
      seen.push(await ask('permission', { toolCallId: 'b1', name: 'Bash' }, ['allow']))
      seen.push(await ask('permission', { name: 'Bash' }, ['allow']))
      seen.push(await ask('permission', { name: 'ExitPlanMode' }, ['approvePlan']))
      return {}
    }
  })
  const until = async (ready: () => boolean) => {
    for (let i = 0; i < 400 && !ready(); i++) await new Promise((ok) => setTimeout(ok, 5))
    assert.ok(ready())
  }
  r.enqueue(sid, 'go')
  await until(() => r.questions.has(sid))
  s.set(editKey(sid, 'claude'), 'full')
  r.follow(sid, 'full')
  assert.ok(r.questions.has(sid))
  forbidden = false
  r.follow(sid, 'full')
  await until(() => r.questions.get(sid)?.value.name === 'ExitPlanMode')
  // A plan is a decision about the work itself, so it still waits.
  assert.deepEqual(seen, [0, 0])
  r.questions.get(sid).done(null)
  await until(() => !r.active.size)
  assert.deepEqual(heard, ['full', 'full'])
  const step = s.history(sid).find((x) => x.role === 'tool')
  assert.equal(JSON.parse(step!.body).permission, 'allow')
})
