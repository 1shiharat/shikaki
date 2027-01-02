const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')
const { claudeServers, lastNamed, screenArgs, worksBy } =
  require('../dist/core/agents/ownScreen') as typeof import('../core/agents/ownScreen')
const { titles } = require('../dist/core/text/terminal') as typeof import('../core/text/terminal')
const { ownPane } = require('../dist/core/work/commands') as typeof import('../core/work/commands')
const { dialogues } = require('../dist/main/agents/residents') as typeof import('../main/agents/residents')
const { terminals } = require('../dist/main/files/terminals') as typeof import('../main/files/terminals')
const { knowledge } = require('../dist/main/knowledge/store') as typeof import('../main/knowledge/store')
const { tell } = require('../dist/main/knowledge/tell') as typeof import('../main/knowledge/tell')
const { sideWork } = require('../dist/main/sessions/beside') as typeof import('../main/sessions/beside')
const { duty } = require('../dist/main/sessions/duty') as typeof import('../main/sessions/duty')
const { ownScreen } =
  require('../dist/main/sessions/ownScreen') as typeof import('../main/sessions/ownScreen')
const { forkKey } = require('../dist/main/sessions/past') as typeof import('../main/sessions/past')
const { runner } = require('../dist/main/sessions/runner') as typeof import('../main/sessions/runner')
const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
const { inspectFolder, trustFolder } =
  require('../dist/main/storage/trust') as typeof import('../main/storage/trust')
const { editKey } = require('../dist/shared/catalog') as typeof import('../shared/catalog')
const { claudeDouble } = require('./claudeDouble.ts') as { claudeDouble: (dir: string) => string }
const { codexDouble } = require('./codexDouble.ts') as { codexDouble: (dir: string) => string }

const known = '11111111-1111-4111-8111-111111111111'
type Provider = 'claude' | 'codex'
type News = [string, any]
type Servers = import('../shared/servers').GivenServers['list']
const wait = async (ok: () => unknown, what = '') => {
  for (let i = 0; i < 400; i++) {
    if (ok()) return
    await new Promise((next) => setTimeout(next, 20))
  }
  throw Error('Too long: ' + what)
}

/** A conversation that already had one answer, with the program that gave it. */
async function setup(
  t: import('node:test').TestContext,
  provider: Provider,
  given: { access?: string } = {}
) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'own-')))
  const root = path.join(home, 'Orbit')
  const records = path.join(home, 'records')
  fs.mkdirSync(root)
  const file = (provider === 'claude' ? claudeDouble : codexDouble)(path.join(home, 'bin'))
  const before = process.env.PATH
  process.env.PATH = path.join(home, 'bin') + path.delimiter + before
  // Taken afterwards, because Windows may have another spelling for the name of the path.
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    SESSION: known,
    THREAD: known,
    [provider === 'claude' ? 'CLAUDE_CONFIG_DIR' : 'CODEX_HOME']: records
  }
  const news: News[] = []
  const events = (...x: unknown[]) => void news.push(x as News)
  const s = open(path.join(home, 'studio.db'))
  const base = knowledge(s)
  const sid = Number(s.project(root))
  s.run('update threads set provider=? where id=?', provider, sid)
  s.set(editKey(sid, provider), given.access ?? 'edit')
  trustFolder(s, root, inspectFolder(s, root).id)
  const plans: Servers = []
  const rule = { plugins: true, refuses: false }
  const closers: (() => void)[] = []
  const win = { on: (_: string, act: () => void) => closers.push(act) } as unknown as Electron.BrowserWindow
  const settled: number[] = []
  function start() {
    const duties = duty(s, events as never)
    const beside = sideWork(s, events as never)
    const live = dialogues({
      ...beside,
      goal: duties.goal,
      timers: duties.timers,
      woke: (x) => void r.wake(x)
    })
    const premise = tell(s, base)
    const own = ownScreen({
      s,
      events: events as never,
      place: home,
      live,
      duties,
      tied: () => false,
      identities: { terminal: () => ({ env, release: () => undefined, id: 'default' }) } as never,
      guard: () => {
        if (rule.refuses) throw Error('Policy')
      },
      premise,
      servers: () => (plans.length ? { version: '1', list: plans } : undefined),
      plugins: () => rule.plugins,
      runner: () => r,
      back: (x) => void settled.push(x)
    })
    const r: ReturnType<typeof runner> = runner(s, events as never, {
      live,
      premise,
      rests: own.is,
      execute: (options) => live.run({ ...options, env }, file)
    })
    const terms = terminals(
      { s, win, events: events as never, guard: () => undefined },
      {
        ready: async () => undefined,
        line: () => '',
        ended: () => undefined,
        vault: { seal: (x) => x, unseal: (x) => x }
      }
    )
    own.connect(terms)
    return { live, own, r, terms }
  }
  let now = start()
  t.after(async () => {
    now.own.close()
    closers.forEach((act) => act())
    await now.live.stop()
    // A program left behind by a failed test would keep this file from ending.
    now.terms.close([sid])
    await now.terms.gone()
    await new Promise((next) => setTimeout(next, 60))
    s.db.close()
    process.env.PATH = before
    fs.rmSync(home, { recursive: true, force: true })
  })
  const it = {
    s,
    sid,
    base,
    home,
    records,
    news,
    env,
    plans,
    rule,
    settled,
    get now() {
      return now
    },
    log: () =>
      fs
        .readFileSync(path.join(home, 'bin/log'), 'utf8')
        .trim()
        .split('\n')
        .map((x) => JSON.parse(x)),
    ask: async (body: string) => {
      const last = s.get<{ id: number }>('select max(id) id from tasks').id ?? 0
      now.r.enqueue(sid, body)
      await wait(() => s.get("select 1 from tasks where id>? and state in ('done','failed')", last), body)
      await wait(() => !now.r.active.has(sid))
    },
    enter: (accepted?: boolean) => now.own.actions.ownScreen[1]({ sid, on: true, accepted }),
    leave: () => now.own.actions.ownScreen[1]({ sid, on: false }),
    screen: () => now.terms.actions.terminal[1]({ sid, pane: ownPane }),
    type: (value: string) => now.terms.actions.input[1]({ sid, pane: ownPane, value }),
    /** Says something in the screen, and waits for the answer to it. */
    say: async (body: string) => {
      await wait(() => it.screen().includes('›'), 'the screen')
      it.type(body)
      it.type('\r')
      if (!body.startsWith('/')) await wait(() => it.screen().includes('In the screen: ' + body), body)
    },
    rows: () => s.history(sid).map((m) => [m.role, m.body]),
    spoken: () => it.rows().filter(([role]) => ['user', 'assistant', 'own'].includes(role)),
    came: () => news.filter(([kind]) => kind === 'cameBack').map(([, data]) => data),
    /** The app ends without a word, and is opened again. */
    async crash() {
      now.own.close()
      closers.splice(0).forEach((act) => act())
      await now.live.stop()
      await new Promise((next) => setTimeout(next, 120))
      now = start()
    }
  }
  return it
}

test('the program begins with the conversation, and with no more than it may do', () => {
  const base = { remote: known, fresh: 'new', model: '', effort: '' }
  assert.deepEqual(screenArgs({ ...base, provider: 'claude', access: 'edit', rules: ['Bash(npm test:*)'] }), [
    '--permission-mode',
    'acceptEdits',
    '--allowedTools',
    'Bash(npm test:*)',
    '--resume',
    known
  ])
  const reading = screenArgs({ ...base, provider: 'claude', access: 'read', rules: ['Bash'], agent: 'x' })
  assert.deepEqual(reading, ['--permission-mode', 'plan', '--resume', known])
  assert.deepEqual(
    screenArgs({ ...base, provider: 'claude', access: 'full', remote: null, strict: true }).slice(1),
    ['bypassPermissions', '--strict-mcp-config', '--session-id', 'new']
  )
  const codex = screenArgs({
    ...base,
    provider: 'codex',
    access: 'edit',
    model: 'gpt',
    effort: 'high',
    premise: 'not again'
  })
  assert.deepEqual(codex.slice(0, 6), ['resume', known, '--sandbox', 'workspace-write', '--model', 'gpt'])
  assert.ok(codex.includes('features.fast_mode=false') && codex.includes('service_tier="default"'))
  assert.ok(!codex.join(' ').includes('not again'))
  const fresh = screenArgs({
    ...base,
    provider: 'codex',
    access: 'read',
    remote: null,
    premise: 'One\n"two"'
  })
  assert.equal(fresh[0], '--sandbox')
  assert.ok(fresh.includes('developer_instructions="One\\n\\"two\\""'))
})

test('no key of a server shows in the list of programs', () => {
  const secret = 'hide-me'
  const servers: Servers = [
    { name: 'plain', plan: { kind: 'program', command: 'notes', args: ['-a'], env: {} } },
    { name: 'locked', plan: { kind: 'program', command: 'x', args: [], env: { TOKEN: secret } } },
    {
      name: 'far',
      plan: {
        kind: 'url' as const,
        url: 'https://example.org',
        transport: 'http' as const,
        headers: { a: secret }
      }
    }
  ]
  const line = screenArgs({
    provider: 'codex',
    remote: null,
    fresh: '',
    access: 'edit',
    model: '',
    effort: '',
    servers
  }).join(' ')
  assert.ok(line.includes('mcp_servers.plain={command="notes",args=["-a"]}'))
  assert.ok(!line.includes(secret) && !line.includes('locked') && !line.includes('far'))
  assert.ok(claudeServers(servers).includes(secret))
})

test('the last conversation a program names is the one it had', () => {
  assert.equal(lastNamed('Resume this session with:\nclaude --resume ' + known), known)
  assert.equal(lastNamed('Resume with:\nclaude --model haiku --resume ' + known), known)
  assert.equal(lastNamed('codex resume 00000000-1111-4111-8111-111111111111\n codex resume ' + known), known)
  assert.equal(lastNamed('codex resume something'), undefined)
})

test('a title is read whole, also when it arrives in pieces', () => {
  const read = titles()
  assert.equal(read('a\x1b]0;◐ Ho'), undefined)
  assert.equal(read('urs\x07b'), '◐ Hours')
  assert.equal(read('\x1b]2;✳ Hours\x1b'), undefined)
  assert.equal(read('\\'), '✳ Hours')
  assert.equal(read('plain'), undefined)
  assert.ok(worksBy('◐ Hours') && worksBy('⠋ Hours') && !worksBy('✳ Hours') && !worksBy('Hours'))
})

for (const provider of ['claude', 'codex'] as const) {
  test(provider + ' goes on in its own screen, and the chat goes on from there', async (t) => {
    const it = await setup(t, provider)
    await it.ask('first')
    assert.equal(it.s.thread(it.sid).remote, known)
    assert.deepEqual(await it.enter(), { without: [] })
    assert.ok(it.now.own.is(it.sid))
    // The process that answered until now is over, so that only one of them writes to the record.
    assert.equal(await it.now.live.rest([it.sid]), true)
    await it.say('look here')
    await it.say('and there')
    await it.leave()
    assert.ok(!it.now.own.is(it.sid))
    assert.deepEqual(it.spoken(), [
      ['user', 'first'],
      ['assistant', 'ok'],
      ['own', 'in'],
      ['user', 'look here'],
      ['assistant', 'In the screen: look here'],
      ['user', 'and there'],
      ['assistant', 'In the screen: and there'],
      ['own', 'out']
    ])
    assert.equal(it.rows().filter(([role]) => role === 'tool').length, 2)
    assert.deepEqual(it.came(), [{ sid: it.sid, said: 4, cleared: false, unsure: false, trouble: undefined }])
    assert.deepEqual(it.settled, [it.sid])
    // The next request goes on with the same conversation.
    await it.ask('next')
    const last = it.log().findLast((x) => (provider === 'claude' ? x.args : x.method === 'thread/resume'))
    if (provider === 'claude') assert.equal(last.args[last.args.indexOf('--resume') + 1], known)
    else assert.equal(last.params.threadId, known)
    // Going there and back without a word leaves nothing behind.
    const count = it.rows().length
    await it.enter()
    await wait(() => it.screen().includes('›'))
    await it.leave()
    assert.equal(it.rows().length, count)
    assert.equal(it.came().at(-1).said, 0)
    // What was said before is not brought a second time.
    await it.enter()
    await it.say('once more')
    await it.leave()
    assert.equal(it.spoken().filter(([, body]) => body === 'look here').length, 1)
    assert.equal(it.spoken().filter(([, body]) => body === 'once more').length, 1)
  })

  test(provider + ' begins a conversation in its own screen', async (t) => {
    const it = await setup(t, provider)
    it.base.add(null, { kind: 'work', body: 'Hours are rounded to the half', source: 'own' })
    await it.enter()
    await it.say('hello there')
    await it.say('/exit')
    await wait(() => it.came().length, 'the end')
    const { remote, title } = it.s.thread(it.sid)
    assert.match(remote!, /^[\da-f-]{36}$/)
    assert.equal(title, 'hello there')
    const begun = it.log().find((x) => x.screen)
    const heard = provider === 'claude' ? begun.premise : begun.screen.join(' ')
    assert.ok(heard.includes('Hours are rounded to the half'))
    // It was told, so it is not told again.
    await it.ask('next')
    const words = JSON.stringify(it.log().filter((x) => !x.screen))
    assert.ok(!words.includes('Hours are rounded to the half'))
    assert.ok(words.includes(remote!))
  })

  test(provider + ' may clear the conversation in its own screen', async (t) => {
    const it = await setup(t, provider)
    await it.ask('first')
    await it.enter()
    await it.say('before')
    await it.say(provider === 'claude' ? '/clear' : '/new')
    await wait(() => it.screen().includes('A new conversation'))
    await it.say('behind')
    await it.leave()
    assert.deepEqual(it.spoken().slice(2), [
      ['own', 'in'],
      ['user', 'before'],
      ['assistant', 'In the screen: before'],
      ['user', 'behind'],
      ['assistant', 'In the screen: behind'],
      ['own', 'cleared']
    ])
    assert.equal(it.came()[0].cleared, true)
    const { remote } = it.s.thread(it.sid)
    assert.ok(remote && remote !== known)
  })
}

test('the screen shows once its program is there, and the program knows how large it is', async (t) => {
  const it = await setup(t, 'claude')
  await it.ask('first')
  const going = it.enter()
  // The process of the chat still ends. A screen that opened now would find nothing, and tell nobody its size.
  assert.ok(it.now.own.is(it.sid))
  assert.equal(it.now.own.view(it.sid), undefined)
  await going
  assert.ok(it.now.own.view(it.sid))
  const size = { sid: it.sid, pane: ownPane, cols: 133, rows: 31 }
  it.now.terms.actions.resize[1](size)
  await wait(() => it.screen().includes('›'), 'the screen')
  // It is told its size once more as soon as it listens.
  await new Promise((next) => setTimeout(next, 150))
  await it.say('/size')
  await wait(() => it.screen().includes('Size 133x31'), 'the size')
  await it.leave()
  // The next one begins with it.
  await it.enter()
  await it.say('/size')
  await wait(() => it.screen().includes('Size 133x31'), 'the size again')
  await it.leave()
})

test('nothing ends the app while its terminals still end', async (t) => {
  const it = await setup(t, 'claude')
  const { terms } = it.now
  const at = { sid: it.sid, pane: 0 }
  process.env.SHELL = '/bin/sh'
  terms.actions.terminal[1](at)
  const said = () => terms.actions.terminal[1](at).replaceAll('\r', '')
  if (process.platform === 'win32') {
    terms.actions.input[1]({ ...at, value: 'ping -n 30 127.0.0.1\r' })
    await wait(() => said().split('127.0.0.1').length > 3, 'the work')
  } else {
    // It does not care about a window that closes, as a program with work to finish does.
    terms.actions.input[1]({ ...at, value: "trap '' HUP; echo set; sleep 30; sleep 30\r" })
    // Some shells print their prompt only now, in front of it.
    await wait(() => /(?:\n|\$ )set/.test(said()), 'the trap')
  }
  terms.close([it.sid])
  assert.equal(terms.of([it.sid]), 1)
  const start = Date.now()
  await terms.gone()
  assert.equal(terms.of([it.sid]), 0)
  assert.ok(Date.now() - start < 2000)
  assert.ok(it.news.some(([kind, key]) => kind === 'exit' && key === it.sid + ':0'))
})

test('tidying up after one window leaves the screens of the next one alone', async (t) => {
  const it = await setup(t, 'codex')
  await it.ask('first')
  await it.enter()
  await it.say('look here')
  await it.crash()
  await it.now.own.recover()
  await it.enter()
  await it.say('and here')
  // Windows looks for consoles nobody uses any more a moment after an end.
  if (process.platform === 'win32') await new Promise((next) => setTimeout(next, 8000))
  await it.say('still there')
  assert.equal(it.now.terms.of([it.sid]), 1)
  await it.leave()
})

test('nothing is lost when the app ends while the screen is open', async (t) => {
  const it = await setup(t, 'claude')
  await it.ask('first')
  await it.enter()
  await it.say('look here')
  await it.crash()
  assert.ok(it.now.own.is(it.sid))
  // A request that arrives in between waits for its turn.
  it.now.r.enqueue(it.sid, 'waits')
  assert.equal(it.now.r.active.size, 0)
  await it.now.own.recover()
  await wait(() => it.spoken().some(([, body]) => body === 'waits') && !it.now.r.active.size)
  assert.deepEqual(
    it.spoken().map(([, body]) => body),
    ['first', 'ok', 'in', 'look here', 'In the screen: look here', 'out', 'waits', 'ok']
  )
  assert.ok(!it.s.read('own:' + it.sid))
  assert.deepEqual(
    fs.existsSync(path.join(it.home, 'own')) && fs.readdirSync(path.join(it.home, 'own')),
    false
  )
})

test('requests wait until the conversation is back', async (t) => {
  const it = await setup(t, 'codex')
  await it.ask('first')
  await it.enter()
  it.now.r.enqueue(it.sid, 'later')
  await it.say('look here')
  assert.ok(!it.spoken().some(([, body]) => body === 'later'))
  await it.leave()
  await wait(() => it.spoken().at(-1)?.[1] === 'ok')
  assert.deepEqual(it.spoken().slice(-3), [
    ['own', 'out'],
    ['user', 'later'],
    ['assistant', 'ok']
  ])
})

test('work in the screen ends politely, and what it had said stays', async (t) => {
  const it = await setup(t, 'claude')
  await it.ask('first')
  await it.enter()
  await wait(() => it.screen().includes('›'))
  it.type('take long\r')
  await wait(() => it.news.some(([kind, x]) => kind === 'working' && x.on), 'the title')
  assert.equal(it.now.own.view(it.sid)?.working, true)
  await it.leave()
  assert.deepEqual(it.spoken().slice(2), [
    ['own', 'in'],
    ['user', 'take long'],
    ['own', 'out']
  ])
})

test('the memory a conversation shortened there is told again what it has to know', async (t) => {
  const it = await setup(t, 'claude')
  it.base.add(null, { kind: 'work', body: 'Hours are rounded to the half', source: 'own' })
  await it.ask('first')
  assert.ok(it.s.read('told:' + it.sid))
  await it.enter()
  await it.say('look here')
  await it.say('/compact')
  await wait(() => it.screen().includes('Shortened'))
  await it.say('go on')
  await it.leave()
  assert.equal(it.rows().filter(([role]) => role === 'compacted').length, 1)
  assert.ok(!it.s.read('told:' + it.sid))
  assert.deepEqual(it.s.read('spent:' + it.sid), { remote: known, total: 0.75 })
})

test('a program that cannot begin says why', async (t) => {
  const it = await setup(t, 'claude')
  await it.ask('first')
  fs.writeFileSync(path.join(it.home, 'bin/refuse'), '')
  await it.enter()
  await wait(() => it.came().length)
  assert.match(it.came()[0].trouble, /Not signed in/)
  assert.ok(!it.now.own.is(it.sid))
})

test('a conversation only goes there when nothing else goes on with it', async (t) => {
  const it = await setup(t, 'claude')
  const refused = async (accepted?: boolean) => (await it.enter(accepted)).refused
  it.now.r.enqueue(it.sid, 'chew')
  await wait(() => it.rows().some(([, body]) => body === 'chewing'))
  assert.equal(await refused(), 'busy')
  it.now.r.stop(it.sid)
  await wait(() => !it.now.r.active.has(it.sid))
  await it.ask('serve')
  assert.equal(await refused(), 'beside')
  await it.now.live.close(it.sid)
  it.s.set(forkKey(it.sid), it.s.thread(it.sid).remote)
  assert.equal(await refused(), 'copy')
  it.s.set(forkKey(it.sid), null)
  it.rule.refuses = true
  assert.equal(await refused(), 'rules')
  it.rule.refuses = false
  it.s.run('update threads set remote=null where id=?', it.sid)
  assert.equal(await refused(), 'unsent')
  it.s.run('update threads set remote=? where id=?', known, it.sid)
  it.s.set(editKey(it.sid, 'claude'), 'read')
  assert.equal(await refused(), 'read')
  it.s.run("update threads set provider='local' where id=?", it.sid)
  assert.equal(await refused(), 'kind')
  it.s.run("update threads set provider='claude' where id=?", it.sid)
  assert.ok(!it.now.own.is(it.sid) && !it.log().some((x) => x.screen))
  // Reading only is no promise in a screen where the person can allow more, so that is said first.
  assert.equal(await refused(true), undefined)
  await wait(() => it.log().some((x) => x.screen))
  const { screen } = it.log().findLast((x) => x.screen)
  assert.equal(screen[screen.indexOf('--permission-mode') + 1], 'plan')
  await it.leave()
})

test('servers with a key reach Claude Code in a file, and stay away from Codex', async (t) => {
  const locked = {
    name: 'locked',
    plan: { kind: 'program' as const, command: 'x', args: [], env: { TOKEN: 'hide-me' } }
  }
  for (const provider of ['claude', 'codex'] as const) {
    const it = await setup(t, provider)
    it.plans.push(locked)
    await it.ask('first')
    const { without } = await it.enter()
    await wait(() => it.log().some((x) => x.screen))
    const begun = it.log().find((x) => x.screen)
    assert.ok(!begun.screen.join(' ').includes('hide-me'))
    if (provider === 'codex') assert.deepEqual(without, ['locked'])
    else {
      assert.equal(begun.servers.mcpServers.locked.env.TOKEN, 'hide-me')
      const file = path.join(it.home, 'own', fs.readdirSync(path.join(it.home, 'own'))[0])
      // Windows has no such permissions. The folder belongs to the profile of the person there.
      if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600)
    }
    await wait(() => it.screen().includes('›'))
    await it.leave()
    if (provider === 'claude') assert.deepEqual(fs.readdirSync(path.join(it.home, 'own')), [])
    it.rule.plugins = false
    assert.equal((await it.enter()).refused, provider === 'codex' ? 'rules' : undefined)
  }
})
