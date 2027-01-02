const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')
const { dialogues } = require('../dist/main/agents/residents') as typeof import('../main/agents/residents')
const { runner } = require('../dist/main/sessions/runner') as typeof import('../main/sessions/runner')
const { duty } = require('../dist/main/sessions/duty') as typeof import('../main/sessions/duty')
const { sideWork } = require('../dist/main/sessions/beside') as typeof import('../main/sessions/beside')
const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
const { editKey } = require('../dist/shared/catalog') as typeof import('../shared/catalog')
const { agentTraits, chosenKey, chosenTraits, traitKey } =
  require('../dist/main/sessions/approved') as typeof import('../main/sessions/approved')
const { choices } = require('../dist/main/storage/choices') as typeof import('../main/storage/choices')
const { claudeDouble } = require('./claudeDouble.ts') as { claudeDouble: (dir: string) => string }

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
/** A conversation with an agent that stays, wired up the way the app does it. */
function setup(t: import('node:test').TestContext, env: Record<string, string> = {}, wait = 0) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dialogue-')))
  const file = claudeDouble(root)
  const s = open(':memory:')
  const sid = Number(s.project(root))
  s.run("update threads set provider='claude' where id=?", sid)
  let allowed = true
  const costs: (number | undefined)[] = []
  const beside = sideWork(s, () => undefined)
  let room: import('../shared/model').Room | undefined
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
    execute: (options) => live.run({ ...options, env: { ...process.env, ...env } }, file),
    guard: () => {
      if (!allowed) throw Error('Policy')
    },
    turn: async () => {
      await new Promise((ok) => setTimeout(ok, wait))
      return async () => undefined
    },
    finish: ({ result }) => void costs.push(result.cost)
  })
  t.after(async () => {
    await live.stop()
    s.db.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const until = async (ready: () => boolean, what: string) => {
    for (const end = Date.now() + 20_000; Date.now() < end && !ready();)
      await new Promise((ok) => setTimeout(ok, 5))
    assert.ok(ready(), what)
  }
  const rest = () =>
    until(() => !r.active.size && !s.get("select 1 from tasks where state='queued'"), 'nothing runs')
  return {
    s,
    r,
    sid,
    live,
    beside,
    view: () => duties.view(sid),
    act: duties.actions(live, { enqueue: (id, body) => r.enqueue(id, body), stop: (id) => r.stop(id) }),
    costs,
    room: () => room,
    until,
    rest,
    forbid: () => (allowed = false),
    send: async (body: string) => {
      r.enqueue(sid, body)
      await rest()
    },
    log: () =>
      fs
        .readFileSync(path.join(root, 'log'), 'utf8')
        .trim()
        .split('\n')
        .map((x) => JSON.parse(x)),
    starts: () => fs.readFileSync(path.join(root, 'log'), 'utf8').split('"args":').length - 1,
    talk: () => s.history(sid).flatMap((m) => (m.role === 'tool' ? [] : [[m.role, m.body]]))
  }
}

test('one agent answers request after request and follows every choice', async (t) => {
  const it = setup(t)
  it.s.set(editKey(it.sid, 'claude'), 'full')
  await it.send('who')
  it.s.run("update threads set model='haiku' where id=?", it.sid)
  it.s.set(editKey(it.sid, 'claude'), 'edit')
  await it.send('who')
  it.s.run("update threads set model='' where id=?", it.sid)
  await it.send('who')
  assert.equal(it.starts(), 1)
  assert.deepEqual(
    it.talk().flatMap(([role, body]) => (role === 'assistant' ? [body] : [])),
    [
      'mode bypassPermissions model default said 1',
      'mode acceptEdits model haiku said 2',
      'mode acceptEdits model default said 3'
    ]
  )
  // The agent reports what the conversation cost so far. Every request only counts its own part.
  assert.deepEqual(it.costs, [0.5, 0.5, 0.5])
  // Tools cannot be given back to one that began without them, so this one begins anew and continues.
  it.s.set(editKey(it.sid, 'claude'), 'read')
  await it.send('who')
  assert.equal(it.starts(), 2)
  assert.ok(
    it
      .log()
      .findLast((x) => x.args)
      .args.includes('--resume')
  )
  assert.equal(it.costs.at(-1), 0.5)
})

test('taking a permission back makes the agent ask again', async (t) => {
  const it = setup(t)
  it.r.enqueue(it.sid, 'run')
  await it.until(() => it.r.questions.has(it.sid), 'asked')
  it.r.questions.get(it.sid).done(1)
  await it.rest()
  await it.send('hello')
  assert.equal(it.starts(), 1)
  it.s.set('approved:' + it.sid, [])
  await it.live.renew(it.sid)
  await it.send('hello')
  assert.equal(it.starts(), 2)
  assert.ok(
    !it
      .log()
      .findLast((x) => x.args)
      .args.includes('--allowedTools')
  )
})

test('the agent goes on by itself, before the requests that wait', async (t) => {
  const it = setup(t, { BESIDE: '150' })
  await it.send('beside')
  assert.deepEqual(it.live.working(), [it.sid])
  assert.ok(it.r.busy(it.sid) && !it.r.active.size)
  await it.until(() => it.talk().some(([role]) => role === 'woke'), 'went on')
  await it.rest()
  assert.deepEqual(it.talk(), [
    ['user', 'beside'],
    ['assistant', 'started'],
    ['woke', 'result'],
    ['assistant', 'the work is done']
  ])
  assert.deepEqual(it.live.working(), [])
  assert.deepEqual(it.costs, [0.5, 0.5])

  // Both at once: the words of the agent and the answer to the person must not be mixed up.
  await it.send('beside')
  it.r.enqueue(it.sid, 'slow')
  await it.until(
    () => it.talk().some(([role, body]) => role === 'assistant' && /working on it/.test(body)),
    'slow'
  )
  await it.rest()
  await it.until(() => it.talk().at(-1)![1] === 'the work is done', 'went on again')
  await it.rest()
  const words = it.talk().slice(4)
  assert.deepEqual(
    words.filter(([role]) => role === 'user').map(([, body]) => body),
    ['beside', 'slow']
  )
  assert.deepEqual(
    words.flatMap(([role, body]) => (role === 'assistant' ? [body] : [])),
    ['started', 'working on it', 'the work is done']
  )
})

test('words from before a request stay apart from its answer', async (t) => {
  const it = setup(t, { BESIDE: '60' }, 300)
  it.r.enqueue(it.sid, 'beside')
  it.r.enqueue(it.sid, 'who')
  await it.rest()
  assert.deepEqual(it.talk().slice(1), [
    ['assistant', 'started'],
    ['user', 'who'],
    ['assistant', 'the work is done'],
    ['assistant', 'mode acceptEdits model default said 2']
  ])
})

test('something in the background can ask, and rules reach it as well', async (t) => {
  const it = setup(t)
  await it.send('wonder')
  await it.until(() => it.r.questions.has(it.sid), 'asked by itself')
  assert.equal(it.r.questions.get(it.sid).value.rawInput.command, 'from beside')
  it.r.questions.get(it.sid).done(0)
  await it.until(() => it.log().some((x) => x.answer), 'the answer arrives')
  await it.rest()
  assert.equal(it.log().find((x) => x.answer).answer.behavior, 'allow')
  assert.equal(it.talk().at(-1)![0], 'permission')

  await it.send('beside')
  it.forbid()
  await it.until(() => it.talk().at(-1)![0] === 'failed', 'refused')
  await it.rest()
  assert.deepEqual(it.live.working(), [])
  assert.ok(!it.live.awake(it.sid))
})

test('stopping keeps the agent, and one that does not listen is replaced', async (t) => {
  const it = setup(t)
  const halt = async (body: string, said: RegExp) => {
    it.r.enqueue(it.sid, body)
    await it.until(() => said.test(it.talk().at(-1)![1]), body)
    it.r.active.get(it.sid)!.abort()
    await it.rest()
    assert.equal(it.talk().at(-1)![0], 'interrupted')
  }
  await halt('slow', /working on it/)
  await it.send('who')
  assert.equal(it.starts(), 1)
  assert.match(it.talk().at(-1)![1], /said 2/)
  await halt('deaf', /no reply/)
  await it.send('who')
  assert.equal(it.starts(), 2)
  assert.match(it.talk().at(-1)![1], /said 1/)
})

test('a stop also counts before the agent has read the request', async (t) => {
  // Newer versions take the request back and are idle again, which has to be enough to end the answer.
  await early(setup(t))
  await early(setup(t, { SOON: '60' }))
})
async function early(it: ReturnType<typeof setup>) {
  await it.send('who')
  // Both are written at once, so that the agent hears of the stop before it begins.
  for (const wait of [0, 1, 4, 12]) {
    it.r.enqueue(it.sid, 'chew')
    await it.until(() => !!it.r.active.size, 'begun')
    await new Promise((ok) => setTimeout(ok, wait))
    it.r.stop(it.sid)
    await it.rest()
    await it.send('who')
    assert.match(it.talk().at(-1)![1], /^mode .* said \d+$/, 'the next request is answered')
    assert.ok(!it.talk().some(([role]) => role === 'woke'), 'what was stopped does not go on by itself')
  }
  assert.equal(it.starts(), 1, 'nobody had to be thrown out')
}

test('a conversation the agent lost starts over with what was said', async (t) => {
  // Newer versions report it as an answer that failed as well.
  for (const remote of ['gone', 'goner']) {
    const it = setup(t)
    it.s.add(it.sid, 'user', 'earlier words')
    it.s.run('update threads set remote=? where id=?', remote, it.sid)
    await it.send('hello')
    assert.equal(it.talk().at(-1)![1], 'ok')
    assert.ok(!it.talk().some(([role]) => role === 'failed'), remote)
    assert.match(it.log().findLast((x) => x.text).text, /earlier words/)
    assert.equal(it.s.thread(it.sid).remote, 's1')
  }
})

test('ending the app ends everything the agents started', async (t) => {
  const it = setup(t)
  await it.send('serve')
  const { pid } = it.log().find((x) => x.pid)
  assert.ok(alive(pid))
  await it.live.stop()
  assert.ok(!alive(pid))
})

test('a workflow is followed by phase and agent, asks for its agents and ends with a stop', async (t) => {
  const it = setup(t)
  const act = it.beside.actions(it.live)
  const asked = async (name: string) => {
    const question = () => it.r.questions.get(it.sid)
    await it.until(() => question()?.value.name === name, name)
    const { value, done } = question()
    done(0)
    return value
  }
  it.r.enqueue(it.sid, 'flow')
  await asked('Workflow')
  await it.rest()
  const line = () => it.beside.list(it.sid).find((x) => x.kind === 'flow')!
  assert.equal(line().aside, true)
  assert.equal(
    line().tool,
    JSON.parse(it.s.history(it.sid).find((m) => m.role === 'tool')!.body).id,
    'It belongs to the step that began it'
  )
  // The answer is long over when one of them wants to run something.
  assert.equal((await asked('Bash')).from, 'rounding')
  await it.until(() => line().flow?.failed === 1, 'the first phase')
  assert.deepEqual(line().flow, {
    name: 'two-sides',
    phase: 'Decide',
    done: 1,
    failed: 1,
    total: 3,
    run: line().flow!.run
  })
  assert.match(line().flow!.run!, /^wf_/)
  const flow = act.sideFlow[1]({ sid: it.sid, id: line().id })
  assert.ok(!('place' in flow))
  assert.deepEqual(
    flow.agents.map((x) => [x.label, x.phase, x.state, x.uses, x.result]),
    [
      ['rounding', 1, 'done', 1, 'Half hours are right'],
      ['edge cases', 1, 'failed', 3, 'Nothing came back'],
      ['judge', 2, 'running', undefined, undefined]
    ]
  )
  const talk = await act.flowAgent[1]({ sid: it.sid, id: line().id, index: 1 })
  assert.deepEqual(
    talk.map((m) => m.role),
    ['user', 'assistant', 'tool', 'assistant']
  )
  assert.equal(talk[0].body, 'Check that the rounding is right.\nSay why.')
  assert.deepEqual(it.live.working(), [it.sid])
  await act.sideTask[1]({ sid: it.sid, id: line().id, action: 'stop' })
  await it.until(() => line().state === 'stopped', 'stopped')
  assert.equal(act.sideFlow[1]({ sid: it.sid, id: line().id }).agents[2].state, 'stopped')

  // The script can be kept under its name, once.
  const root = it.s.thread(it.sid).root
  const keep = () => act.keepFlow[1]({ sid: it.sid, id: line().id })
  assert.deepEqual(await keep(), { file: path.join('.claude', 'workflows', 'two-sides.js'), fresh: true })
  assert.equal((await keep()).fresh, false)
  assert.match(fs.readFileSync(path.join(root, '.claude/workflows/two-sides.js'), 'utf8'), /phase\('Look'\)/)
})
test('work beside the answer is recorded, readable and can be ended', async (t) => {
  const it = setup(t)
  const act = it.beside.actions(it.live)
  const side = (id: string, action: 'stop' | 'output') => act.sideTask[1]({ sid: it.sid, id, action })
  await it.send('serve')
  const [server] = it.beside.list(it.sid)
  assert.deepEqual(
    [server.kind, server.title, server.aside, server.state],
    ['command', 'Start the server', true, 'running']
  )
  const step = it.s.history(it.sid).find((m) => m.role === 'tool')
  assert.equal(JSON.parse(step!.body).id, server.tool)
  assert.match(await side(server.id, 'output'), /localhost:3000/)
  await side(server.id, 'stop')
  await it.until(() => it.beside.list(it.sid)[0].state === 'stopped', 'stopped')
  await it.until(() => !it.live.working().length, 'nothing left')

  // A subagent keeps its own record, and only its line belongs to the conversation.
  await it.send('agents')
  const agent = it.beside.list(it.sid).find((x) => x.kind === 'agent')!
  assert.deepEqual(
    [agent.state, agent.uses, agent.tokens, agent.summary, agent.aside],
    ['done', 1, 1200, 'found', false]
  )
  assert.equal(JSON.parse(agent.latest!).name, 'Read')
  const inner = act.innerSteps[1]({ sid: it.sid, tool: agent.tool! })
  assert.deepEqual(
    inner.map((m) => m.role),
    ['user', 'assistant', 'tool']
  )
  assert.equal(JSON.parse(inner[2].body).output, 'text')
  assert.ok(!it.talk().some(([, body]) => /inner/.test(body)))

  // A subagent the answer waited for never outlives it, whatever it reported.
  it.r.enqueue(it.sid, 'team')
  await it.until(() => it.beside.list(it.sid).filter((x) => x.state === 'running').length === 2, 'two')
  it.r.active.get(it.sid)!.abort()
  await it.rest()
  assert.deepEqual(
    it.beside
      .list(it.sid)
      .slice(-2)
      .map((x) => x.state),
    ['stopped', 'stopped']
  )

  // Closing the agent ends what it still ran, and the output stays readable.
  await it.send('serve')
  await it.live.close(it.sid)
  assert.ok(it.beside.list(it.sid).every((x) => x.state !== 'running'))
})

test('the space in memory is known, and a summary makes room without breaking the talk', async (t) => {
  const it = setup(t)
  await it.send('brim')
  await it.until(() => it.room()?.used === 154000, 'full')
  assert.deepEqual(it.room(), { used: 154000, max: 200000, talk: 136000 })
  await it.send('/compact')
  assert.equal(it.log().findLast((x) => x.text).text, '/compact')
  await it.until(() => it.room()?.used === 21000, 'emptier')
  assert.deepEqual(it.talk().slice(-2), [
    ['user', '/compact'],
    ['compacted', '{"state":"done","before":154000,"after":21000}']
  ])
  await it.send('cramped')
  assert.deepEqual(it.talk().slice(-2), [
    ['compacted', '{"state":"failed"}'],
    ['assistant', 'went on']
  ])
  assert.equal(it.starts(), 1)

  // Another AI gets what was said, and nothing about how the memory was kept.
  let handed = ''
  const other = runner(it.s, () => undefined, {
    execute: async (options) => {
      handed = options.context || ''
      return {}
    }
  })
  it.s.run("update threads set provider='codex', remote=null where id=?", it.sid)
  other.enqueue(it.sid, 'go on')
  await it.until(() => !!handed, 'handed over')
  assert.match(handed, /A lot was read/)
  assert.ok(!handed.includes('"state"'))
})

test('what the person adds is read at the next step, and nothing said is ever lost', async (t) => {
  const it = setup(t)
  const waiting = () =>
    it.s.all<{ body: string; state: string }>(
      "select body,state from tasks where state<>'done' and state<>'interrupted' order by id"
    )
  await it.send('hello')

  // A long step goes on beside the answer, and the answer goes on below what was added.
  it.r.enqueue(it.sid, 'long')
  await it.until(() => it.talk().at(-1)![1] === 'I will build it.', 'begun')
  assert.ok(it.r.steers(it.sid))
  it.r.enqueue(it.sid, 'Only the docs', [], null, null, true)
  assert.equal(waiting().at(-1)!.state, 'queued')
  await it.rest()
  assert.deepEqual(it.talk().slice(-4), [
    ['user', 'long'],
    ['assistant', 'I will build it.'],
    ['added', 'Only the docs'],
    ['assistant', 'Heard: Only the docs']
  ])
  assert.equal(it.log().filter((x) => x.text === 'Only the docs').length, 1)
  const [build] = it.beside.list(it.sid)
  assert.deepEqual([build.title, build.tool, build.state], ['Build everything', 'l1', 'done'])
  assert.equal(it.starts(), 1)

  // It can be taken back before it is read.
  it.r.enqueue(it.sid, 'chew')
  await it.until(() => it.talk().at(-1)![1] === 'chewing', 'chewing')
  it.r.enqueue(it.sid, 'never mind', [], null, null, true)
  const id = [...it.r.steered.keys()][0]
  await it.until(() => it.log().some((x) => x.text === 'never mind'), 'told')
  assert.ok(await it.r.withdraw(it.sid, id))
  assert.equal(it.r.steered.size, 0)
  it.s.run('delete from tasks where id=?', id)

  // After a stop nothing goes on by itself, not even what the agent was told.
  it.r.enqueue(it.sid, 'who')
  it.r.enqueue(it.sid, 'who', [], null, null, true)
  it.r.stop(it.sid)
  await it.until(() => !it.r.active.size, 'stopped')
  assert.deepEqual(
    waiting().map((x) => x.state),
    ['held', 'held']
  )
  assert.equal(it.talk().at(-1)![0], 'interrupted')
  await it.send('hello')
  assert.equal(waiting().length, 2)
  it.r.release(it.sid)
  await it.rest()
  assert.equal(waiting().length, 0)
  assert.equal(it.talk().filter(([role, body]) => role === 'user' && body === 'who').length, 2)
})

test('a goal keeps Claude Code at work, tells what is missing and never outlives a stop', async (t) => {
  const it = setup(t, { GOAL: '60' })
  const act = (act: 'set' | 'resume' | 'clear', text?: string) => it.act.goal[1]({ sid: it.sid, act, text })
  const news = () => it.talk().flatMap(([role, body]) => (role === 'goal' ? [JSON.parse(body)] : []))
  await act('set', 'All tests pass')
  await it.until(() => it.view().goal?.note === '1 of the tests still fail.', 'the reason')
  assert.deepEqual([it.view().goal?.state, it.view().goal?.rounds], ['active', 2])
  await it.rest()
  assert.equal(it.view().goal, undefined)
  assert.deepEqual(
    news().map((x) => [x.event, x.rounds]),
    [
      ['round', 1],
      ['round', 2],
      ['done', 3]
    ]
  )
  // Shikaki asks behind the scenes whether the goal is reached. That leaves no trace in the talk.
  assert.ok(!it.talk().some(([, body]) => /No goal set|Goal set/.test(body)))
  assert.equal(it.talk().filter(([role]) => role === 'assistant').length, 3)

  await act('set', 'the impossible')
  await it.rest()
  assert.equal(it.view().goal?.state, 'blocked')
  assert.equal(news().at(-1).event, 'blocked')

  await act('resume')
  await it.until(() => it.view().goal?.state === 'active', 'taken up again')
  it.r.stop(it.sid)
  await it.rest()
  await it.until(() => it.view().goal?.state === 'paused', 'paused')
  // On a busy computer the agent hears of it a moment later.
  await it.until(() => it.log().findLast((x) => x.text)?.text === '/goal clear', 'told')
  await it.send('who')
  assert.match(it.talk().at(-1)![1], /^mode/)
  await act('clear')
  assert.equal(it.view().goal, undefined)
})

test('Claude Code goes on at the moments it set, and says when they are lost', async (t) => {
  const it = setup(t)
  await it.send('clock')
  const [often, once] = it.view().timers
  assert.deepEqual(
    [often.text, often.cron, once.text, once.cron],
    ['look at the build', '*/5 * * * *', 'Look once more in an hour', undefined]
  )
  await it.until(() => it.talk().at(-1)?.[1] === 'Still green.', 'it came')
  await it.rest()
  assert.ok(it.talk().some(([role, body]) => role === 'woke' && body === 'time\nlook at the build'))
  assert.ok(it.view().timers.find((x) => x.id === 'j1')!.at > often.at)
  assert.equal(it.starts(), 1)

  await it.send('unclock')
  assert.deepEqual(
    it.view().timers.map((x) => x.id),
    ['wakeup']
  )
  await it.live.close(it.sid)
  await it.until(() => !it.view().timers.length, 'lost')
  assert.deepEqual(it.talk().at(-1), ['lapsed', 'Look once more in an hour'])

  // One that is the only thing left ends with the process, and nobody is told that it got lost.
  await it.send('clock')
  await it.send('unclock')
  await it.act.endTimer[1]({ sid: it.sid, id: 'wakeup', body: 'Take it back' })
  assert.deepEqual(it.view().timers, [])
  assert.equal(it.talk().at(-1)![0], 'assistant')
})

test('Claude Code tells what can be chosen, and every choice reaches it', async (t) => {
  const it = setup(t)
  it.s.set(editKey(it.sid, 'claude'), 'edit')
  await it.send('who')
  const root = it.s.thread(it.sid).root
  const traits = it.s.load(traitKey(root, 'claude'), agentTraits)
  assert.deepEqual(
    traits.map((x) => [x.id, x.options.map((y) => y.value)]),
    [
      ['mode', ['plan']],
      ['style', ['Concise', 'Explanatory']],
      ['agent', ['reviewer']]
    ]
  )
  assert.deepEqual(it.s.load('efforts', choices), {
    claude: ['low', 'medium', 'high', 'xhigh', 'max', 'ultracode'],
    'claude:claude-opus-5-6': ['low', 'medium', 'high', 'xhigh', 'max', 'ultracode'],
    'claude:haiku': [],
    'claude:claude-haiku-4-5-20251001': []
  })
  assert.deepEqual(it.s.load('models', choices).claude, ['claude-opus-5-6', 'claude-haiku-4-5-20251001'])

  // How it answers changes in place. Who answers needs a new process.
  it.s.set(chosenKey(it.sid, 'claude'), { style: 'Concise' })
  it.s.run("update threads set effort='ultracode' where id=?", it.sid)
  await it.send('who')
  const told = () =>
    it.log().flatMap((x) => (x.control?.subtype === 'apply_flag_settings' ? [x.control.settings] : []))
  assert.deepEqual(told(), [{ outputStyle: 'Concise' }, { effortLevel: 'xhigh', ultracode: true }])
  assert.equal(it.starts(), 1)
  it.s.set(chosenKey(it.sid, 'claude'), { agent: 'reviewer' })
  await it.send('who')
  assert.equal(it.starts(), 2)
  const args = it.log().findLast((x) => x.args).args as string[]
  assert.equal(args[args.indexOf('--agent') + 1], 'reviewer')
  assert.equal(args[args.indexOf('--effort') + 1], 'ultracode')
  // A conversation keeps the agent it began with, so another one is told what was said.
  assert.ok(!args.includes('--resume'))
  assert.ok(
    it
      .log()
      .findLast((x) => x.text)
      .text.includes('mode acceptEdits')
  )
  await it.send('who')
  assert.equal(it.starts(), 2)
  await it.live.close(it.sid)
  await it.send('who')
  assert.ok((it.log().findLast((x) => x.args).args as string[]).includes('--resume'))
})
test('planning first ends with the approval of a plan', async (t) => {
  const it = setup(t)
  it.s.set(editKey(it.sid, 'claude'), 'edit')
  it.s.set(chosenKey(it.sid, 'claude'), { mode: 'plan', style: 'Concise' })
  it.r.enqueue(it.sid, 'planned')
  await it.until(() => it.r.questions.has(it.sid), 'asked')
  it.r.questions.get(it.sid)!.done(null)
  await it.rest()
  assert.equal(it.talk().at(-1)?.[1], 'What should be different?')
  assert.equal(it.s.load(chosenKey(it.sid, 'claude'), chosenTraits).mode, 'plan')
  it.r.enqueue(it.sid, 'planned')
  await it.until(() => it.r.questions.has(it.sid), 'asked again')
  it.r.questions.get(it.sid)!.done(0)
  await it.rest()
  assert.equal(it.talk().at(-1)?.[1], 'It is done in acceptEdits')
  assert.deepEqual(it.s.load(chosenKey(it.sid, 'claude'), chosenTraits), { mode: '', style: 'Concise' })
  await it.send('planned')
  assert.equal(it.talk().at(-1)?.[1], 'mode acceptEdits')
})
test(
  'one with an earlier login is not asked what is left, and keeps its work until somebody agrees',
  { timeout: 60000 },
  async (t) => {
    const it = setup(t, { BESIDE: '20000', USAGE: '1' })
    await it.send('beside')
    await it.rest()
    assert.equal((await it.live.usage(it.sid))?.limits[0].remaining, 60)
    assert.deepEqual(
      it.live.beside(() => true),
      [it.sid]
    )
    assert.deepEqual(
      it.live.beside(() => false),
      []
    )
    it.live.renewAll(
      () => true,
      () => false
    )
    assert.equal(await it.live.usage(it.sid), undefined)
    assert.ok(it.live.busyBeside(it.sid))
    it.live.renewAll(
      () => true,
      () => true
    )
    await it.until(() => it.beside.list(it.sid)[0].state !== 'running', 'it ends')
  }
)

test('One that is held to a few tools gets nothing else, whatever it asks for', { timeout: 60000 }, async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'held-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const { claude } = require('../dist/main/agents/dialogue') as typeof import('../main/agents/dialogue')
  const file = claudeDouble(root)
  const called: string[] = []
  const asked: unknown[] = []
  await claude(
    {
      thread: {
        ...{
          id: 0,
          project: 0,
          root,
          title: '',
          remote: null,
          updated: 0,
          pinned: 0,
          archived: 0,
          unread: 0
        },
        ...{ provider: 'claude', model: '', effort: '' }
      },
      ...{ body: 'held', context: '', images: [], files: [], access: 'read', only: 'Only connect things.' },
      env: { ...process.env, CLAUDE_CONFIG_DIR: root },
      tools: {
        version: '1',
        list: [{ name: 'look', description: 'Looks', inputSchema: { type: 'object' } }],
        call: async (name) => (called.push(name), 'seen')
      },
      signal: AbortSignal.timeout(20000),
      emit: () => undefined,
      config: () => ({}),
      plugin: async () => {
        throw Error('Denied')
      },
      // Even a yes changes nothing.
      ask: async (_, details) => (asked.push((details as { name: string }).name), 0)
    },
    file
  )
  const log = fs
    .readFileSync(path.join(root, 'log'), 'utf8')
    .trim()
    .split('\n')
    .map((x) => JSON.parse(x))
  const { args } = log.find((x) => x.args)
  const after = (flag: string) => args[args.indexOf(flag) + 1]
  assert.equal(after('--tools'), '')
  assert.equal(after('--system-prompt'), 'Only connect things.')
  assert.equal(after('--allowedTools'), 'mcp__shikaki__look')
  for (const flag of ['--restricted', '--strict-mcp-config', '--no-session-persistence'])
    assert.ok(args.includes(flag), flag)
  assert.deepEqual(called, ['look'])
  assert.deepEqual(asked, ['Write', 'Bash', 'mcp__other__send'])
  assert.deepEqual(
    log.flatMap((x) => (x.answer ? [x.answer.behavior] : [])),
    ['deny', 'deny', 'deny']
  )
})
