const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')
const { dialogues } = require('../dist/main/agents/residents') as typeof import('../main/agents/residents')
const { innerCommand, reviewTarget, sides } =
  require('../dist/main/agents/codex') as typeof import('../main/agents/codex')
const { runner } = require('../dist/main/sessions/runner') as typeof import('../main/sessions/runner')
const { sideWork } = require('../dist/main/sessions/beside') as typeof import('../main/sessions/beside')
const { duty } = require('../dist/main/sessions/duty') as typeof import('../main/sessions/duty')
const { ruleKey, approvedRules, commandKey, agentCommands, chosenKey, chosenTraits } =
  require('../dist/main/sessions/approved') as typeof import('../main/sessions/approved')
const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
const { editKey } = require('../dist/shared/catalog') as typeof import('../shared/catalog')
const { choices } = require('../dist/main/storage/choices') as typeof import('../main/storage/choices')
const { codexDouble } = require('./codexDouble.ts') as { codexDouble: (dir: string) => string }

const skip = process.platform === 'win32'
/** A conversation with Codex, wired up the way the app does it. */
function setup(t: import('node:test').TestContext, access = 'edit') {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'codex-')))
  const file = codexDouble(root)
  const s = open(':memory:')
  const sid = Number(s.project(root))
  s.run("update threads set provider='codex' where id=?", sid)
  s.set(editKey(sid, 'codex'), access)
  const beside = sideWork(s, () => undefined)
  const usage: unknown[] = []
  let room: import('../shared/model').Room | undefined
  let isolated = false
  const duties = duty(s, () => undefined)
  const live = dialogues({
    ...beside,
    goal: duties.goal,
    timers: duties.timers,
    ended: (id) => (beside.ended(id), duties.ended(id)),
    woke: (id) => r.wake(id),
    room: (_, now) => (room = now)
  })
  const r: ReturnType<typeof runner> = runner(s, () => undefined, {
    live,
    goal: duties.goalOf,
    execute: (options) => live.run({ ...options, isolated, env: process.env }, file),
    finish: ({ result }) => void usage.push(result.usage)
  })
  t.after(async () => {
    await live.stop()
    s.db.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const until = async (ready: () => boolean, what: string) => {
    for (let i = 0; i < 1000 && !ready(); i++) await new Promise((ok) => setTimeout(ok, 5))
    assert.ok(ready(), what)
  }
  const rest = () =>
    until(() => !r.active.size && !s.get("select 1 from tasks where state='queued'"), 'nothing runs')
  const log = () =>
    fs
      .readFileSync(path.join(root, 'log'), 'utf8')
      .trim()
      .split('\n')
      .map((x) => JSON.parse(x))
  return {
    s,
    r,
    sid,
    live,
    beside,
    duties,
    act: duties.actions(live, { enqueue: (id, body) => r.enqueue(id, body), stop: (id) => r.stop(id) }),
    usage,
    until,
    rest,
    log,
    isolate: () => (isolated = true),
    room: () => room,
    answers: () => log().flatMap((x) => (x.answer ? [x.answer] : [])),
    calls: (method: string) => log().flatMap((x) => (x.method === method ? [x.params] : [])),
    send: async (body: string) => {
      r.enqueue(sid, body)
      await rest()
    },
    asked: async (body: string) => {
      r.enqueue(sid, body)
      await until(() => r.questions.has(sid), 'asked')
      return r.questions.get(sid)
    },
    talk: () => s.history(sid).flatMap((m) => (m.role === 'tool' ? [] : [[m.role, m.body]]))
  }
}

test('what Codex reports is read the way the conversation keeps it', () => {
  assert.equal(innerCommand("/bin/zsh -lc 'npm test'"), 'npm test')
  assert.equal(innerCommand('npm test'), 'npm test')
  assert.deepEqual(sides({ kind: { type: 'update' }, diff: '@@ -1,2 +1,2 @@\n same\n-old\n+new\n' }), {
    oldText: 'same\nold\n',
    newText: 'same\nnew\n'
  })
  assert.deepEqual(sides({ kind: { type: 'add' }, diff: 'all new' }), { oldText: '', newText: 'all new' })
})

test('one Codex answers request after request with the access of each', { skip }, async (t) => {
  const it = setup(t, 'read')
  await it.send('who')
  assert.equal(it.talk().at(-1)![1], 'standard  never readOnly default')
  it.s.set(editKey(it.sid, 'codex'), 'edit')
  it.s.run("update threads set model='gpt-x',effort='high' where id=?", it.sid)
  await it.send('who')
  assert.equal(it.talk().at(-1)![1], 'gpt-x high on-request workspaceWrite default')
  // What the person set up for the sandbox of Codex stays in effect.
  const { sandboxPolicy } = it.calls('turn/start').at(-1)
  assert.deepEqual([sandboxPolicy.networkAccess, sandboxPolicy.writableRoots], [true, ['/extra']])
  it.s.set(editKey(it.sid, 'codex'), 'full')
  await it.send('who')
  assert.equal(it.talk().at(-1)![1], 'gpt-x high never dangerFullAccess default')
  assert.equal(it.calls('initialize').length, 1)

  // It is picked up later, and starts over with what was said when Codex forgot it.
  await it.live.close(it.sid)
  await it.send('hello')
  assert.equal(it.calls('thread/resume').at(-1).threadId, 't1')
  await it.live.close(it.sid)
  it.s.run("update threads set remote='gone' where id=?", it.sid)
  it.isolate()
  await it.send('hello')
  assert.equal(it.talk().at(-1)![1], 'ok')
  assert.match(it.calls('turn/start').at(-1).input[0].text, /user: hello/)
  assert.deepEqual(it.calls('thread/start').at(-1).config, { mcp_servers: { calendar: { enabled: false } } })
})

test(
  'Codex asks before it leaves its folder, and an answer can count for the conversation',
  { skip },
  async (t) => {
    const it = setup(t)
    const first = await it.asked('run')
    assert.equal(first.kind, 'permission')
    assert.deepEqual(first.value.rawInput, { command: 'npm test', description: 'Run the tests outside?' })
    assert.deepEqual(first.options, ['allow', 'allowInChat'])
    first.done(null)
    await it.rest()
    assert.deepEqual(it.answers(), [{ decision: 'decline' }])
    const step = JSON.parse(it.s.history(it.sid).findLast((m) => m.role === 'tool')!.body)
    assert.deepEqual([step.status, step.permission], ['failed', 'deny'])
    assert.deepEqual(it.talk().slice(-3), [
      ['user', 'run'],
      ['assistant', 'I will test it.'],
      ['assistant', 'after decline']
    ])

    ;(await it.asked('run')).done(1)
    await it.rest()
    assert.deepEqual(it.s.load(ruleKey(it.sid), approvedRules), ['Bash(npm test)'])
    await it.send('run')
    assert.equal(it.answers().length, 3)
    assert.deepEqual(it.answers().at(-1), { decision: 'accept' })
    assert.deepEqual(it.usage.at(-1), { input_tokens: 40, output_tokens: 5 })

    const edit = await it.asked('edit')
    assert.deepEqual(
      [edit.value.content[0].oldText, edit.value.content[0].newText, edit.options],
      ['old\n', 'new\n', ['allow']]
    )
    edit.done(0)
    await it.rest()
    assert.equal(
      it.s
        .history(it.sid)
        .findLast((m) => m.role === 'diff')!
        .body.includes('hours.js'),
      true
    )
  }
)

test('questions, plans, thoughts and errors of Codex reach the person', { skip }, async (t) => {
  const it = setup(t)
  const question = await it.asked('wonder')
  assert.equal(question.value.questions[0].question, 'Which?')
  question.done('{"drink":"Tea"}')
  await it.until(() => it.r.questions.get(it.sid)?.kind === 'permission', 'the server asks')
  it.r.questions.get(it.sid).done(0)
  await it.rest()
  const [drink, server, unknown] = it.answers()
  assert.deepEqual(drink, { answers: { drink: { answers: ['Tea'] } } })
  assert.equal(server.action, 'accept')
  assert.equal(unknown.code, -32601)

  await it.send('plan')
  assert.deepEqual(
    it.talk().find(([role]) => role === 'plan'),
    ['plan', 'completed · One\nin_progress · Two']
  )
  const steps = it.s
    .history(it.sid)
    .filter((m) => m.role === 'tool')
    .map((m) => JSON.parse(m.body))
  assert.ok(steps.some((x) => x.type === 'reasoning' && x.text === 'Thinking of it'))
  assert.ok(steps.some((x) => x.name === 'mcp__calendar__find' && x.output === 'none'))

  await it.send('broken')
  assert.deepEqual(it.talk().at(-1), ['failed', 'No credit'])
  await it.send('/tidy the diff')
  assert.deepEqual(it.calls('turn/start').at(-1).input, [
    { type: 'skill', name: 'tidy', path: '/skills/tidy/SKILL.md' },
    { type: 'text', text: '$tidy the diff', text_elements: [] }
  ])
  const offered = it.s.load(commandKey(it.s.thread(it.sid).root, 'codex'), agentCommands)
  assert.deepEqual(
    offered.map((x) => x.name),
    ['compact', 'goal', 'review', 'tidy']
  )
})

test('Codex takes additions, shortens the talk, and stops when told', { skip }, async (t) => {
  const it = setup(t)
  it.r.enqueue(it.sid, 'long')
  await it.until(() => it.talk().at(-1)![1] === 'I will build it.' && it.r.steers(it.sid), 'begun')
  it.r.enqueue(it.sid, 'Only the docs', [], null, null, true)
  await it.rest()
  assert.deepEqual(it.talk().slice(-3), [
    ['assistant', 'I will build it.'],
    ['added', 'Only the docs'],
    ['assistant', 'Heard: Only the docs']
  ])

  await it.send('brim')
  assert.deepEqual(it.room(), { used: 201000, max: 258400 })
  await it.send('/compact')
  assert.deepEqual(it.talk().at(-1), ['compacted', '{"state":"done","before":201000,"after":21000}'])
  assert.equal(it.room()!.used, 21000)

  // What it was told but did not read waits for the person after a stop.
  it.r.enqueue(it.sid, 'chew')
  await it.until(() => it.talk().at(-1)![1] === 'chewing', 'chewing')
  it.r.enqueue(it.sid, 'later', [], null, null, true)
  it.r.stop(it.sid)
  await it.until(() => !it.r.active.size, 'stopped')
  assert.equal(it.talk().at(-1)![0], 'interrupted')
  assert.deepEqual(
    it.s.all<{ state: string }>("select state from tasks where body='later'").map((x) => x.state),
    ['held']
  )
  assert.equal(it.calls('initialize').length, 1)
})

test('subagents and servers of Codex have their own lines and end with it', { skip }, async (t) => {
  const it = setup(t)
  await it.send('team')
  const [agent] = it.beside.list(it.sid)
  assert.deepEqual(
    [agent.kind, agent.title, agent.state, agent.tokens, agent.uses, agent.summary],
    ['agent', 'reader', 'done', 900, 1, 'It converts minutes.']
  )
  const act = it.beside.actions(it.live)
  const inner = act.innerSteps[1]({ sid: it.sid, tool: agent.tool! })
  assert.deepEqual(
    inner.map((m) => m.role),
    ['tool', 'assistant']
  )
  assert.equal(JSON.parse(inner[0].body).output, 'minutes')
  assert.deepEqual(it.talk().slice(-1), [['assistant', 'It converts.']])

  await it.send('serve')
  const server = it.beside.list(it.sid).find((x) => x.kind === 'command')!
  assert.deepEqual([server.title, server.state, server.aside], ['npm run dev', 'running', true])
  assert.deepEqual(it.live.working(), [it.sid])
  const side = (action: 'stop' | 'output') => act.sideTask[1]({ sid: it.sid, id: server.id, action })
  assert.match(await side('output'), /localhost:3000/)
  await side('stop')
  await it.until(() => it.beside.list(it.sid).every((x) => x.state !== 'running'), 'over')
  assert.equal(it.beside.list(it.sid).find((x) => x.kind === 'command')!.state, 'stopped')

  // Closing Codex ends whatever it still runs.
  await it.send('serve')
  const { server: pid } = it.log().findLast((x) => x.server)
  process.kill(pid, 0)
  await it.live.close(it.sid)
  assert.throws(() => process.kill(pid, 0))
})

test(
  'Codex keeps working toward a goal, hears what waits, rests on a stop and tells when it is there',
  { skip },
  async (t) => {
    const it = setup(t)
    const goal = () => it.duties.view(it.sid).goal
    const act = (act: 'set' | 'pause' | 'resume' | 'clear', more = {}) =>
      it.act.goal[1]({ sid: it.sid, act, ...more })
    await act('set', { text: 'All tests pass', budget: 50000 })
    await it.until(() => it.talk().some(([, body]) => body === 'Round 2 is done.'), 'a second round')
    assert.equal(it.calls('thread/goal/set')[0].tokenBudget, 50000)
    // It would never rest, so a request in the queue joins the round.
    it.r.enqueue(it.sid, 'and the docs')
    await it.until(() => !goal(), 'done')
    await it.rest()
    const talk = it.talk()
    // Between two rounds it begins as a request of its own, which Codex joins with the round.
    assert.ok(talk.some(([role, body]) => ['added', 'user'].includes(role) && body === 'and the docs'))
    assert.ok(talk.some(([, body]) => body === 'Heard: and the docs'))
    assert.ok(talk.filter(([role, body]) => role === 'woke' && body === 'goal').length >= 2)
    const done = JSON.parse(talk.find(([role]) => role === 'goal')![1])
    assert.deepEqual([done.event, done.rounds, done.tokens], ['done', 4, 4800])

    // A stop lets it rest, also after Codex was away, and the person takes it up again.
    await act('set', { text: 'The impossible' })
    await it.until(() => (goal()?.rounds ?? 0) > 1, 'rounds')
    it.r.stop(it.sid)
    await it.rest()
    await it.until(() => goal()?.state === 'paused', 'paused')
    await new Promise((ok) => setTimeout(ok, 100))
    await it.rest()
    const count = it.talk().length
    await new Promise((ok) => setTimeout(ok, 150))
    assert.equal(it.talk().length, count)
    await act('resume')
    await it.until(() => it.talk().length > count + 3, 'goes on')
    // What it may do changes with the next round.
    it.s.set(editKey(it.sid, 'codex'), 'read')
    it.r.follow(it.sid, 'read')
    await it.until(
      () => it.calls('thread/settings/update').at(-1).sandboxPolicy.type === 'readOnly',
      'the access follows'
    )
    await act('pause')
    await it.rest()
    assert.equal(goal()?.state, 'paused')
    await act('clear')
    assert.equal(goal(), undefined)
  }
)

test('a goal rests while Codex is away', { skip }, async (t) => {
  const it = setup(t)
  await it.act.goal[1]({ sid: it.sid, act: 'set', text: 'The impossible' })
  await it.until(() => (it.duties.view(it.sid).goal?.rounds ?? 0) > 0, 'a round')
  await it.live.close(it.sid)
  await it.rest()
  assert.equal(it.duties.view(it.sid).goal?.state, 'paused')
  assert.equal(it.calls('thread/goal/set').at(-1).status, 'paused')
  await it.act.goal[1]({ sid: it.sid, act: 'clear' })
  assert.equal(it.duties.view(it.sid).goal, undefined)
  assert.equal(it.duties.goalOf(it.sid)?.state, 'gone')
})

test('Codex reviews what it is pointed at', { skip }, async (t) => {
  assert.deepEqual(reviewTarget(''), { type: 'uncommittedChanges' })
  assert.deepEqual(reviewTarget('branch main'), { type: 'baseBranch', branch: 'main' })
  assert.deepEqual(reviewTarget('commit ab12 Fix it'), { type: 'commit', sha: 'ab12', title: 'Fix it' })
  assert.deepEqual(reviewTarget('branch names in the docs'), {
    type: 'custom',
    instructions: 'branch names in the docs'
  })
  const it = setup(t)
  await it.send('/review branch main')
  assert.deepEqual(it.calls('review/start')[0].target, { type: 'baseBranch', branch: 'main' })
  assert.match(it.talk().at(-1)![1], /\[P1\] Divide by sixty/)
  assert.equal(it.talk().filter(([role]) => role === 'assistant').length, 1)
})

test(
  'Codex plans first when asked to, and goes on with the plan once it is approved',
  { skip },
  async (t) => {
    const it = setup(t)
    await it.send('hello')
    await it.until(() => !!it.s.load('models', choices).codex, 'models known')
    assert.deepEqual(it.s.load('models', choices).codex, ['gpt-6.3-astra', 'gpt-6-luna'])
    assert.deepEqual(it.s.load('efforts', choices), {
      codex: ['low', 'high', 'ultra'],
      'codex:gpt-6.3-astra': ['low', 'high', 'ultra'],
      'codex:gpt-6-luna': ['low']
    })
    assert.equal(it.calls('turn/start')[0].collaborationMode, undefined)
    it.s.set(chosenKey(it.sid, 'codex'), { mode: 'plan' })
    const question = await it.asked('planned')
    assert.deepEqual(question?.options, ['approvePlan'])
    assert.deepEqual(it.talk().at(-1), ['assistant', '1. Count in minutes'])
    question!.done(0)
    await it.rest()
    const [, planned, begun] = it.calls('turn/start')
    assert.deepEqual(planned.collaborationMode, {
      mode: 'plan',
      settings: { model: 'standard', reasoning_effort: null, developer_instructions: null }
    })
    assert.equal(begun.collaborationMode.mode, 'default')
    assert.equal(begun.input.at(-1).text, 'Implement the plan.')
    assert.equal(it.s.load(chosenKey(it.sid, 'codex'), chosenTraits).mode, '')
    // Leaving it without a plan is told once.
    it.s.set(chosenKey(it.sid, 'codex'), { mode: 'plan' })
    ;(await it.asked('planned'))!.done(null)
    await it.rest()
    it.s.set(chosenKey(it.sid, 'codex'), {})
    await it.send('planned')
    assert.equal(it.talk().at(-1)?.[1], 'mode default')
    await it.send('planned')
    assert.equal(it.talk().at(-1)?.[1], 'mode none')
  }
)
