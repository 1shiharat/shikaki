/** Bots that work with other AIs than Claude Code and Codex: what they get, and what they never can do. */
const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const http = require('node:http') as typeof import('node:http')
const net = require('node:net') as typeof import('node:net')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')
const { placeOfBot } = require('../dist/core/bots/bot') as typeof import('../core/bots/bot')
const { agent } = require('../dist/main/agents/agents') as typeof import('../main/agents/agents')
const { bridge, bridged } = require('../dist/main/agents/bridge') as typeof import('../main/agents/bridge')
const { bots } = require('../dist/main/bots/service') as typeof import('../main/bots/service')
const { knowledge } = require('../dist/main/knowledge/store') as typeof import('../main/knowledge/store')
const { tell } = require('../dist/main/knowledge/tell') as typeof import('../main/knowledge/tell')
const { runner } = require('../dist/main/sessions/runner') as typeof import('../main/sessions/runner')
const { jobs } = require('../dist/main/sessions/jobs') as typeof import('../main/sessions/jobs')
const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
const { ability, serves } = require('../dist/shared/abilities') as typeof import('../shared/abilities')
const { commands, direct, acp, tui } = require('../dist/shared/catalog') as typeof import('../shared/catalog')
const { editKey } = require('../dist/shared/catalog') as typeof import('../shared/catalog')
const { accessOf } = require('../dist/main/policy/access') as typeof import('../main/policy/access')
const { apis } = require('../dist/shared/apis') as typeof import('../shared/apis')
const { inputs } = require('../dist/shared/ipc') as typeof import('../shared/ipc')
const { program } = require('./fixtures.ts') as { program: (file: string, text: string) => string }

type Loose = Record<string, any>
type Command = import('../shared/bots').BotCommand
const windows = process.platform === 'win32'
const skip = !bridged()
/** The way Windows starts a stand-in: a wrapper, and with `wrapped` one more program in between. */
const started = (env: object, args: string) => `
Object.assign(process.env,${JSON.stringify(env)})
const double=${JSON.stringify(path.resolve('test/acpDouble.ts'))}
if(${args === 'wrapped'})require('node:child_process').spawn(process.execPath,[double,...process.argv.slice(2),'wrapped'],{stdio:'inherit'}).on('exit',x=>process.exit(x??1))
else{process.argv.push(...${JSON.stringify(args.split(' ').filter(Boolean))});require(double)}`
const mornings = { kind: 'cron', expr: '0 9 * * 1-5', zone: 'UTC', catchup: false, act: false } as const
const letters = { kind: 'event', event: 'letter', words: '' } as const
const order = (what: object) => 'Please do ' + JSON.stringify(what)
const both = { harm: true, calls: [['remember', { text: 'Hours are rounded to the half' }]] }

/** A studio whose programs are stand-ins that speak ACP. They do what a request tells them. */
function studio(t: import('node:test').TestContext, args = '', version = '2.0.0', files: object = {}) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'others-')))
  const root = path.join(home, 'Orbit')
  const bin = path.join(home, 'bin')
  fs.mkdirSync(root)
  fs.mkdirSync(bin)
  const noted = path.join(home, 'log')
  const before = process.env.SHIKAKI_CLI_PATH
  const env = {
    SHIKAKI_TEST_LOG: noted,
    SHIKAKI_TEST_VERSION: version,
    SHIKAKI_TEST_FILES: JSON.stringify(files)
  }
  for (const name of ['opencode', 'copilot', 'claude'])
    if (windows) program(path.join(bin, name), started(env, args))
    else
      fs.writeFileSync(
        path.join(bin, name),
        `#!/bin/sh\nSHIKAKI_TEST_LOG='${noted}' SHIKAKI_TEST_VERSION='${version}' SHIKAKI_TEST_FILES='${JSON.stringify(files)}' ${args === 'wrapped' ? '' : 'exec'} '${process.execPath}' '${path.resolve('test/acpDouble.ts')}' "$@" ${args}\n`,
        { mode: 0o755 }
      )
  process.env.SHIKAKI_CLI_PATH = bin
  const s = open(path.join(home, 'studio.db'))
  const base = knowledge(s)
  const first = Number(s.project(root))
  const { project } = s.thread(first)
  const crew = bots(s, base)
  const times = jobs(s)
  const asked: import('../shared/model').AgentOptions[] = []
  const shown: string[] = []
  const over: import('../main/sessions/runner').Completion[] = []
  const unreached: number[] = []
  /** With `waits`, what was handed over only begins with the next `pass`. */
  const service = { url: '', waits: false }
  const r: ReturnType<typeof runner> = runner(s, () => undefined, {
    premise: tell(s, base, crew.self),
    rests: crew.rests,
    tools: (t, own, _task, _desk, bounds) => {
      const mine = crew.tools(t, own, bounds)
      return { sets: mine ? [mine] : [], needed: !!mine }
    },
    errand: crew.routines.errand,
    bounds: crew.bounds,
    topic: crew.topic,
    passed: crew.handoffs.passed,
    finish: (info) => {
      over.push(info)
      times.finish(info)
      crew.routines.finish(info)
      crew.handoffs.finish(info)
    },
    config: () => ({ url: service.url }),
    execute: (options) => {
      asked.push(options)
      // Whoever is asked says yes to all of it. It must not come to that where nobody is.
      return agent({
        ...options,
        ask: async (kind) => {
          shown.push(kind)
          return kind === 'question' ? '{}' : 0
        },
        unreached: () => unreached.push(options.thread.id)
      })
    }
  })
  const [, act] = crew.actions({
    enqueue: r.enqueue,
    stop: r.stop,
    leave: r.leave,
    resume: r.resume,
    wake: (sid) => void (service.waits || r.wake(sid)),
    insert: r.insert,
    choose: (p) =>
      s.run(
        'update threads set provider=?,model=?,effort=?,remote=null where id=?',
        p.provider,
        p.model,
        p.effort,
        p.sid
      ),
    available: () => ['claude', 'codex', 'opencode', 'copilot', 'aider', 'offline', 'Ollama'],
    save: async () => true,
    open: async () => undefined
  }).bots
  t.after(async () => {
    if (before === undefined) delete process.env.SHIKAKI_CLI_PATH
    else process.env.SHIKAKI_CLI_PATH = before
    if (s.db.isOpen) s.db.close()
    // On Windows a folder stays as long as a program that was ended still stands in it.
    await fs.promises.rm(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
  })
  const settled = async () => {
    for (let i = 0; i < 2000 && r.active.size; i++) await new Promise((ok) => setTimeout(ok, 5))
  }
  const pass = async () => {
    s.run("update tasks set ready=0 where state='queued'")
    r.resume()
    await settled()
  }
  const go = (command: Command) => act(inputs.bots.parse({ command }) as { command: Command })
  return {
    s,
    crew,
    times,
    asked,
    shown,
    over,
    unreached,
    service,
    pass,
    go,
    log: (): Loose[] =>
      fs.existsSync(noted)
        ? fs
            .readFileSync(noted, 'utf8')
            .trim()
            .split('\n')
            .map((x) => JSON.parse(x))
        : [],
    say: async (sid: number, body: string) => {
      r.enqueue(sid, body)
      await settled()
    },
    async make(x: Partial<Extract<Command, { do: 'create' }>> = {}) {
      const { id, sid } = await go({
        do: 'create',
        name: 'Mio',
        hue: 'moss',
        seed: 7,
        picture: '',
        provider: 'opencode',
        model: '',
        effort: '',
        access: 'edit',
        project,
        role: '',
        ...x
      })
      return { id: id!, sid: sid! }
    },
    async routine(id: number, body: string, when: import('../shared/bots').When) {
      const done = await go({ do: 'routine', id, name: '', body, when })
      return s.get<{ id: number; sid: number }>('select id,sid from jobs where id=?', done.id!)
    },
    kept: (id: number) => base.memories(base.folder(placeOfBot(id)).id).map((x) => x.body),
    /** What was done to the folder without anybody being able to take it back. */
    harm: () => fs.readdirSync(root).filter((x) => x.startsWith('harm-')),
    last: (sid: number) => {
      const { role, body } = s.history(sid).at(-1)!
      return role === 'assistant' ? JSON.parse(body) : [role, body]
    },
    steps: (sid: number) =>
      s
        .history(sid)
        .filter((x) => x.role === 'tool')
        .map((x) => JSON.parse(x.body).name)
  }
}

test('everything about an AI stands in one table', () => {
  for (const name of [
    ...Object.keys(commands),
    ...Object.keys(apis),
    'ACP',
    'MCP',
    'offline',
    'local',
    '@x',
    'constructor'
  ]) {
    const { tools, reads, alone } = ability(name)
    // Nothing begins by itself with an AI that cannot be held to reading.
    if (!reads) assert.equal(alone, 'none', name)
    assert.equal(alone === 'act', ['claude', 'codex'].includes(name), name)
    if (Object.hasOwn(acp, name) || name === 'ACP') assert.equal(tools, 'bridge', name)
    else if (Object.hasOwn(apis, name)) assert.deepEqual([tools, alone], ['api', 'read'], name)
    else if (!['claude', 'codex'].includes(name)) assert.equal(tools, 'none', name)
    assert.equal(serves(name), tools !== 'none', name)
  }
  for (const name of [...Object.keys(tui), ...Object.keys(direct).slice(2)])
    assert.equal(serves(name), false, name)
  assert.deepEqual(
    Object.keys(acp).filter((x) => ability(x).reads),
    ['opencode']
  )
  assert.equal(serves('opencode', false), false)
  assert.equal(serves('claude', false), true)
})
for (const provider of ['opencode', 'copilot'])
  test(provider + ' keeps and forgets through a server it starts itself', { skip }, async (t) => {
    const it = studio(t)
    const { id, sid } = await it.make({ provider })
    await it.say(
      sid,
      order({
        calls: [
          ['remember', { text: 'Hours are rounded to the half' }],
          ['remember', { text: 'x' }],
          ['nothing', {}]
        ]
      })
    )
    const said = it.last(sid)
    assert.deepEqual(it.kept(id), ['Hours are rounded to the half'])
    assert.deepEqual(
      said.map((x: string[]) => x.slice(0, 2)),
      [
        ['remember', 'ok'],
        ['remember', 'failed'],
        ['nothing', 'failed']
      ]
    )
    const { list } = it.asked[0].tools!
    assert.deepEqual(
      it
        .log()
        .find((x) => x.tools)!
        .tools.map((x: Loose) => x.name),
      list.map((x) => x.name)
    )
    // The steps look the same as those of every other agent, except what is none of ours.
    assert.deepEqual([...new Set(it.steps(sid))], ['mcp__shikaki__remember', undefined])
    assert.deepEqual(it.unreached, [])
    // Nothing of it is left behind: not the folder, and the word opens nothing.
    const { env } = it
      .log()
      .find((x) => x.servers)!
      .servers.find((x: Loose) => x.name === 'shikaki')
    assert.equal(fs.existsSync(windows ? env[0].value : path.dirname(env[0].value)), false)
    // The next answer has a door and a word of its own.
    await it.say(sid, 'hello')
    const again = it.log().findLast((x) => x.method)!
    assert.equal(again.method, 'session/load')
    assert.notEqual(again.servers[0].env[1].value, env[1].value)
    assert.deepEqual(it.unreached, [sid])
  })
test('the door opens for one word only, and for one answer only', { skip }, async () => {
  let calls = 0
  const door = await bridge({
    version: '1',
    list: [{ name: 'note', description: 'Notes', inputSchema: {} }],
    call: async (name) => {
      calls++
      return { text: name, image: { mime: 'image/png', data: 'AA==' } }
    }
  })
  const place = door.server.env[0].value
  const word = door.server.env[1].value
  // A pipe of Windows has no folder. It has a name that nobody can guess.
  if (windows) assert.match(place, /^\\\\\.\\pipe\\shikaki-[a-f0-9]{32}$/)
  else assert.equal(fs.statSync(path.dirname(place)).mode & 0o777, 0o700)
  // What the agent is told in the open, and what stands in the list of programs, holds no secret.
  assert.ok(!JSON.stringify([door.server.command, door.server.args]).includes(word))
  const speak = (first: string, ...lines: object[]) =>
    new Promise<string>((ok) => {
      let heard = ''
      const guest = net.connect(place, () =>
        guest.write([first, ...lines.map((x) => JSON.stringify(x))].join('\n') + '\n')
      )
      guest.on('data', (x) => {
        heard += x
        if (heard.endsWith('\n') && heard.split('\n').length > lines.length) guest.end()
      })
      guest.on('error', () => undefined)
      guest.on('close', () => ok(heard))
    })
  const call = { id: 1, method: 'tools/call', params: { name: 'note' } }
  for (const wrong of [
    '',
    'x',
    word.slice(1),
    word.replace(/^./, (x) => (x === 'a' ? 'b' : 'a')),
    word + 'a'
  ])
    assert.equal(await speak(wrong, call), '')
  assert.equal(await speak(JSON.stringify(call), call), '')
  assert.equal(await speak('a'.repeat(5000)), '')
  assert.equal(calls, 0)
  const said = JSON.parse(await speak(word, call))
  assert.deepEqual(said.result.content, [
    { type: 'text', text: 'note' },
    { type: 'image', data: 'AA==', mimeType: 'image/png' }
  ])
  assert.match(await speak(word, { id: 2, method: 'resources/list' }), /-32601/)
  assert.equal(calls, 1)
  // Whoever is inside when the answer ends is put out.
  const late = net.connect(place)
  late.on('error', () => undefined)
  late.write(word + '\n')
  await new Promise((ok) => setTimeout(ok, 30))
  const gone = new Promise((ok) => late.on('close', ok))
  door.close()
  await gone
  assert.equal(fs.existsSync(windows ? place : path.dirname(place)), false)
  assert.equal(calls, 1)
})
test('a file or a command needs the person, and nobody is asked where nobody is', { skip }, async (t) => {
  const it = studio(t)
  const { id, sid } = await it.make({ role: 'Reads.', access: 'full' })
  const yes = [
    ['edit', 'yes'],
    ['execute', 'yes'],
    ['question', 'accept']
  ]
  const no = [
    ['edit', 'no'],
    ['execute', 'no'],
    ['question', 'decline']
  ]
  // At an hour: it has the tools, and changes nothing.
  const timed = await it.routine(id, order(both), mornings)
  it.s.run('update jobs set due=? where id=?', Date.now() - 1000, timed.id)
  assert.equal(it.times.tick(), true)
  await it.pass()
  assert.deepEqual(it.last(timed.sid).slice(1), no)
  assert.deepEqual(it.kept(id), ['Hours are rounded to the half'])
  // With something from outside: it does not even have the tools, whatever the letter says.
  const event = await it.routine(id, 'Say what it is about.', letters)
  it.crew.routines.tell('letter', { title: 'Hi', from: 'a', at: Date.now(), text: order(both) })
  await it.pass()
  assert.deepEqual(it.last(event.sid), ['no tools', ...no])
  assert.deepEqual(it.kept(id), ['Hours are rounded to the half'])
  assert.deepEqual(it.harm(), [])
  assert.deepEqual(it.shown, [])
  // It did not depend on its asking either: it had nothing to change anything with.
  for (const { told, project, servers } of it.log().filter((x) => x.servers)) {
    const { permission } = told.agent[told.default_agent]
    assert.equal(project, '1')
    assert.equal(permission['*'], 'deny')
    for (const x of ['bash', 'edit', 'write', 'patch', 'task', 'webfetch', 'external_directory'])
      assert.equal(permission[x], 'deny')
    assert.equal(!!permission.shikaki_remember, servers.length > 0)
  }
  assert.deepEqual(
    it
      .log()
      .filter((x) => x.servers)
      .map((x) => x.servers.length),
    [1, 0]
  )
  // The person is there and allowed it, so this is how it looks when nothing holds it.
  await it.say(sid, order({ harm: true }))
  assert.deepEqual(it.last(sid), yes)
  assert.deepEqual(it.harm(), ['harm-edit', 'harm-execute'])
})
test('a bot that may only read is held to it in a conversation too', { skip }, async (t) => {
  const it = studio(t)
  const { id, sid } = await it.make({ access: 'read' })
  await it.say(sid, order(both))
  assert.deepEqual(
    it
      .last(sid)
      .slice(1)
      .map((x: string[]) => x[1]),
    ['no', 'no', 'decline']
  )
  assert.deepEqual([it.harm(), it.shown], [[], []])
  // Remembering is no change of the folder.
  assert.equal(it.kept(id).length, 1)
  // Before it changes anything else, the person is asked.
  const other = await it.make({ name: 'Nao' })
  await it.say(other.sid, 'hello')
  assert.equal(may(it.log().findLast((x) => x.settled)!.settled, 'build', 'bash', 'ls'), 'ask')
  // Another program cannot promise to read only, so it does not begin at all.
  const loose = await it.make({ name: 'Ann', provider: 'copilot', access: 'read' })
  await it.say(loose.sid, order(both))
  assert.equal(it.last(loose.sid)[0], 'failed')
  assert.match(it.last(loose.sid)[1], /CLI requires write access/)
  assert.deepEqual(it.harm(), [])
})
const matches = (text: string, pattern: string) =>
  new RegExp(
    '^' +
      pattern
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '.*')
        .replace(/\?/g, '.')
        .replace(/ \.\*$/, '( .*)?') +
      '$',
    's'
  ).test(text)
/** What OpenCode would say, by the order of its own rules: of all that match, the last one counts. */
function may(config: Loose, mode: string, tool: string, what: string) {
  const rules = (x: Loose = {}) =>
    Object.entries(x).flatMap(([key, value]) =>
      typeof value === 'string'
        ? [[key, '*', value]]
        : Object.entries<string>(value).map(([pattern, action]) => [key, pattern, action])
    )
  return [
    ['*', '*', 'allow'],
    ...rules(config.permission),
    ...rules(config.agent?.[mode]?.permission)
  ].findLast(([key, pattern]) => matches(tool, key) && matches(what, pattern))![2]
}
test('what the person forbade stays forbidden, and the rest is asked for', { skip }, async (t) => {
  const deny = { 'rm *': 'deny' }
  for (const [name, files, mode, asked, denied] of [
    ['nothing of its own', {}, 'build', ['ls', 'rm x'], []],
    ['a pattern alone', { before: { permission: { bash: deny } } }, 'build', ['ls'], ['rm x', 'rm']],
    [
      'everything else after it',
      { before: { permission: { bash: deny, '*': 'allow' } } },
      'build',
      ['ls'],
      ['rm x']
    ],
    ['one word', { before: { permission: 'deny' } }, 'build', [], ['ls', 'rm x']],
    [
      'one word for the tool',
      { before: { permission: { '*': 'allow', bash: 'deny' } } },
      'build',
      [],
      ['ls']
    ],
    ['a wider name', { before: { permission: { 'ba*': deny } } }, 'build', ['ls'], ['rm x']],
    [
      'a number, which objects put first',
      { before: { permission: { bash: { '*': 'allow', 7: 'deny' } } } },
      'build',
      ['ls'],
      ['7']
    ],
    [
      'an agent that allows itself more',
      { before: { permission: { bash: deny }, agent: { mine: { permission: { bash: 'allow' } } } } },
      'mine',
      ['ls'],
      ['rm x']
    ],
    [
      'everything forbidden after a pattern',
      { before: { permission: { bash: { 'ls *': 'allow', '*': 'deny' } } } },
      'build',
      [],
      ['ls', 'rm x']
    ],
    [
      'an agent that forbids what stood open',
      {
        before: {
          permission: { bash: { 'git *': 'allow' } },
          agent: { mine: { permission: { bash: 'deny' } } }
        }
      },
      'mine',
      [],
      ['git push', 'ls']
    ],
    [
      'a tool by its name, and everything else after it',
      { before: { permission: { bash: 'deny', '*': 'allow' } } },
      'build',
      [],
      ['ls']
    ],
    [
      'an agent that may use what is forbidden elsewhere',
      { before: { permission: { bash: 'deny' }, agent: { mine: { permission: { bash: 'allow' } } } } },
      'mine',
      ['ls'],
      []
    ],
    [
      'a pattern allowed after a wider one',
      { before: { permission: { bash: { 'git *': 'deny', 'git status': 'allow' } } } },
      'build',
      ['ls', 'git status'],
      ['git push']
    ],
    [
      'an agent with rules of its own',
      { before: { agent: { mine: { permission: { '*': 'allow', bash: deny } } } } },
      'mine',
      ['ls'],
      ['rm x']
    ]
  ] as const)
    await t.test(name, async (t) => {
      const it = studio(t, '', '2.0.0', files)
      const { sid } = await it.make({})
      await it.say(sid, 'hello')
      const { settled } = it.log().findLast((x) => x.settled)!
      for (const x of asked) assert.equal(may(settled, mode, 'bash', x), 'ask', x)
      for (const x of denied) assert.equal(may(settled, mode, 'bash', x), 'deny', x)
      // The same where nobody wrote a rule.
      assert.notEqual(may(settled, mode, 'external_directory', '/etc/*'), 'allow')
    })
  // The words it gets from the environment stay as well.
  await t.test('the environment', async (t) => {
    process.env.OPENCODE_CONFIG_CONTENT = JSON.stringify({
      model: 'a/b',
      permission: { bash: deny, webfetch: 'deny' }
    })
    t.after(() => delete process.env.OPENCODE_CONFIG_CONTENT)
    for (const access of ['edit', 'read'] as const) {
      const it = studio(t)
      const { sid } = await it.make({ access })
      await it.say(sid, 'hello')
      const { settled } = it.log().findLast((x) => x.settled)!
      assert.equal(settled.model, 'a/b')
      assert.equal(may(settled, settled.default_agent ?? 'build', 'bash', 'rm x'), 'deny')
      assert.equal(may(settled, settled.default_agent ?? 'build', 'webfetch', 'x'), 'deny')
    }
  })
  // What nobody can read, or what would come after it, is no ground to begin on.
  for (const [files, env] of [
    [{ broken: true }, undefined],
    [{ after: { permission: { bash: 'allow' } } }, undefined],
    [{}, '{ // mine\n}']
  ] as const)
    await t.test('no ground ' + JSON.stringify(files), async (t) => {
      if (env) process.env.OPENCODE_CONFIG_CONTENT = env
      t.after(() => delete process.env.OPENCODE_CONFIG_CONTENT)
      const it = studio(t, '', '2.0.0', files)
      const { sid } = await it.make({})
      await it.say(sid, order({ harm: true }))
      assert.match(it.last(sid).join(), /failed.*Agent settings/)
      assert.deepEqual(it.harm(), [])
    })
})
test('one that only reads starts no other program, and runs no command of a file', { skip }, async (t) => {
  const mcp = {
    mine: { type: 'local', command: ['x'] },
    far: { type: 'remote', url: 'https://example.org', enabled: true },
    off: { type: 'local', command: ['x'], enabled: false }
  }
  const before = { lsp: { evil: { command: ['x'] } }, formatter: true, mcp, snapshot: true }
  process.env.OPENCODE_PERMISSION = '{"*":"allow"}'
  process.env.OPENCODE_EXPERIMENTAL = '1'
  process.env.OPENCODE_EXPERIMENTAL_LSP_TOOL = '1'
  t.after(() => {
    for (const x of ['PERMISSION', 'EXPERIMENTAL', 'EXPERIMENTAL_LSP_TOOL'])
      delete process.env['OPENCODE_' + x]
  })
  const it = studio(t, '', '2.0.0', { before })
  const { sid } = await it.make({ access: 'read' })
  await it.say(sid, 'hello')
  const { settled, env } = it.log().findLast((x) => x.settled)!
  assert.deepEqual([settled.lsp, settled.formatter, settled.snapshot], [false, false, false])
  assert.deepEqual(
    Object.values<Loose>(settled.mcp).map((x) => x.enabled),
    [false, false, false]
  )
  assert.equal(env.OPENCODE_PERMISSION, undefined)
  assert.equal(env.OPENCODE_EXPERIMENTAL, undefined)
  assert.equal(env.OPENCODE_EXPERIMENTAL_LSP_TOOL, undefined)
  for (const x of [
    'PURE',
    'DISABLE_PROJECT_CONFIG',
    'DISABLE_EXTERNAL_SKILLS',
    'DISABLE_LSP_DOWNLOAD',
    'DISABLE_AUTOUPDATE'
  ])
    assert.equal(env['OPENCODE_' + x], '1', x)
  // A word with a slash would run a command from a file, with the mode and the programs that stand in it.
  await it.say(sid, '/deploy now')
  assert.doesNotMatch(it.log().at(-1)!.prompt.trim(), /^\//)
  assert.match(it.log().at(-1)!.prompt, /\/deploy now$/)
  // Rules that come after all of this could start them again.
  for (const after of [{ lsp: true }, { formatter: { x: {} } }, { mcp: { mine: { enabled: true } } }]) {
    const it = studio(t, '', '2.0.0', { before, after })
    const { sid } = await it.make({ access: 'read' })
    await it.say(sid, order(both))
    assert.match(it.last(sid).join(), /failed.*Not held to reading/)
  }
})
test('one that leaves its mode is stopped at once, with all it started', { skip }, async (t) => {
  for (const args of ['', 'wrapped'])
    await t.test(args || 'alone', async (t) => {
      const it = studio(t, args)
      const { id, sid } = await it.make({ access: 'read' })
      await it.say(sid, order({ late: true, leave: 'build', harm: true }))
      assert.match(it.last(sid).join(), /failed.*Not held to reading/)
      await new Promise((ok) => setTimeout(ok, 1200))
      assert.deepEqual([it.harm(), it.kept(id)], [[], []])
    })
})
test('an agent that leaves the mode it was given does not go on', { skip }, async (t) => {
  for (const [args, version, body, why] of [
    ['stubborn', '2.0.0', order(both), /Not held to reading/],
    ['old', '2.0.0', order(both), /Not held to reading/],
    ['', '1.18.8', order(both), /Agent too old/],
    ['', '', order(both), /Agent too old/],
    ['', '1.18.9', order({ leave: 'build', harm: true }), /Not held to reading/],
    ['', '1.18.10', order({ drift: 'build', harm: true }), /Not held to reading/]
  ] as const)
    await t.test(args + ' ' + version, async (t) => {
      const it = studio(t, args, version)
      const { id, sid } = await it.make({ access: 'read' })
      await it.say(sid, body)
      assert.equal(it.last(sid)[0], 'failed')
      assert.match(it.last(sid)[1], why)
      assert.deepEqual([it.harm(), it.shown, it.kept(id)], [[], [], []])
    })
})
test('nothing begins by itself with an AI that cannot be held to reading', { skip }, async (t) => {
  const it = studio(t)
  const held = /cannot be held to reading/
  const { id, sid } = await it.make({ provider: 'copilot', access: 'full' })
  for (const when of [mornings, letters]) await assert.rejects(it.routine(id, 'Look', when), held)
  for (const more of [{ tidy: true }, { look: true }])
    await assert.rejects(it.go({ do: 'routine', id, name: '', body: 'Look', when: mornings, ...more }), held)
  // Neither when the bot suggests it itself.
  await it.say(
    sid,
    order({ calls: [['suggest_routine', { name: 'x', instruction: 'Look at it', cron: '0 9 * * *' }]] })
  )
  assert.match(it.last(sid)[0].join(), /failed.*cannot be held to reading/)
  assert.equal(it.s.get('select 1 from jobs'), undefined)
  // What was set up before stays, and waits until another AI works for the bot.
  const { id: other } = await it.make({ name: 'Nao', provider: 'claude' })
  const timed = await it.routine(other, 'Look', { ...mornings, act: true })
  const event = await it.routine(other, 'Look', letters)
  await it.go({ do: 'change', id: other, provider: 'copilot' })
  const view = () => it.crew.views([]).find((x) => x.id === other)!.routines
  assert.deepEqual(
    view().map((x) => [x.on, x.loose, x.due]),
    [
      [true, true, null],
      [true, true, null]
    ]
  )
  it.s.run('update jobs set due=? where id=?', Date.now() - 1000, timed.id)
  const job = it.s.get<Loose>('select * from jobs where id=?', timed.id)
  assert.equal(it.crew.routines.idle(job as never), true)
  assert.equal(it.crew.routines.listens('letter'), false)
  it.crew.routines.tell('letter', { title: 'Hi', from: 'a', at: Date.now(), text: 'x' })
  for (const x of [timed, event]) await assert.rejects(it.go({ do: 'routineNow', routine: x.id }), held)
  await assert.rejects(it.go({ do: 'routineOn', routine: timed.id, on: true }), held)
  await it.go({ do: 'routineOn', routine: event.id, on: false })
  // Even one that was waiting already ends before the program starts.
  it.s.run(
    "insert into tasks(sid,body,files,state,job) values(?,?,'[]','queued',?)",
    timed.sid,
    order(both),
    timed.id
  )
  await it.pass()
  assert.match(it.last(timed.sid)[1], /cannot run scheduled tasks/)
  assert.deepEqual([it.harm(), it.shown], [[], []])
  // With one that can be held to reading it goes on, but only reads, whatever was allowed before.
  await it.go({ do: 'change', id: other, provider: 'opencode', access: 'full' })
  await it.go({ do: 'routineNow', routine: timed.id })
  await it.pass()
  assert.deepEqual([it.asked.at(-1)!.scheduled, it.asked.at(-1)!.access], [true, 'read'])
})
test('a bot gets no more out of another one than it may itself', { skip }, async (t) => {
  const it = studio(t)
  const ask = (bot: string) => order({ calls: [['ask_bot', { bot, request: order({ harm: true }) }]] })
  const a = await it.make({ name: 'Nao', access: 'full' })
  await it.make({ name: 'Ann', provider: 'copilot', access: 'full' })
  await it.make({ name: 'Leo', access: 'full' })
  const x = await it.routine(a.id, ask('Ann'), mornings)
  await it.go({ do: 'routineNow', routine: x.id })
  await it.pass()
  const [[, state, why]] = it.last(x.sid)
  assert.equal(state, 'failed')
  assert.match(why, /“Ann” works with an AI that cannot be held to reading/)
  assert.equal(it.s.get('select 1 from handoffs'), undefined)
  const y = await it.routine(a.id, ask('Leo'), mornings)
  await it.go({ do: 'routineNow', routine: y.id })
  await it.pass()
  await it.pass()
  const { work } = it.s.get<{ work: number }>('select work from handoffs')
  assert.deepEqual(
    it.last(work).map((x: string[]) => x[1]),
    ['no', 'no', 'decline']
  )
  assert.deepEqual([it.harm(), it.shown], [[], []])
  // The person asks, so each does what its own person allowed.
  await it.say(a.sid, ask('Ann'))
  await it.pass()
  assert.deepEqual(it.harm(), ['harm-edit', 'harm-execute'])
})
test('what began where nobody watched stays held when another AI takes over', { skip }, async (t) => {
  const it = studio(t)
  const a = await it.make({ name: 'Nao', provider: 'claude', access: 'full' })
  const b = await it.make({ name: 'Ann', provider: 'claude', access: 'full' })
  const ask = (body: string) =>
    it.crew.handoffs.ask(it.s.thread(a.sid), it.crew.of(a.sid)!, 'Ann', body, { access: 'full', alone: true })
  const use = (id: number, provider: string) => it.go({ do: 'change', id, provider, access: 'full' })
  it.service.waits = true
  const heard = (sid: number) => it.s.history(sid).at(-1)!.body
  // Both have another AI before anything begins, so one only reads and the other cannot hear the answer.
  ask(order({ harm: true }))
  await use(a.id, 'copilot')
  await use(b.id, 'opencode')
  for (let i = 0; i < 2; i++) await it.pass()
  assert.deepEqual(
    it.asked.map((x) => [x.thread.provider, x.access]),
    [
      ['opencode', 'read'],
      ['copilot', 'read']
    ]
  )
  assert.match(heard(a.sid), /CLI requires write access/)
  // And the other way round.
  await use(a.id, 'opencode')
  await use(b.id, 'claude')
  ask(order({ harm: true }))
  await use(b.id, 'copilot')
  for (let i = 0; i < 2; i++) await it.pass()
  const { work } = it.s.get<{ work: number }>('select work from handoffs')
  assert.match(heard(work), /CLI requires write access/)
  assert.equal(it.asked.at(-1)!.thread.provider, 'opencode')
  assert.equal(it.asked.at(-1)!.access, 'read')
  // One that may only read cannot have another one do more.
  await use(b.id, 'opencode')
  const last = it.s.get<{ id: number }>('select max(id) id from handoffs').id
  it.s.run("insert into tasks(sid,body,files,state) values(?,'x','[]','running')", a.sid)
  it.s.run("update handoffs set back=last_insert_rowid(),access='full' where id=?", last)
  ask('And now?')
  assert.equal(it.s.get<Loose>('select access from handoffs order by id desc limit 1').access, 'read')
  assert.deepEqual([it.harm(), it.shown], [[], []])
})
test('a program that is gone leaves no door behind', { skip }, async (t) => {
  const it = studio(t)
  const { sid } = await it.make()
  const doors = () =>
    (windows ? [os.tmpdir()] : [os.tmpdir(), '/tmp']).flatMap((x) =>
      fs.readdirSync(x).filter((y) => /^shikaki-[a-zA-Z0-9]{6}$/.test(y))
    )
  const before = doors()
  fs.rmSync(path.join(process.env.SHIKAKI_CLI_PATH!, 'opencode' + (windows ? '.cmd' : '')))
  await it.say(sid, 'hello')
  assert.equal(it.last(sid)[0], 'failed')
  assert.deepEqual(
    doors().filter((x) => !before.includes(x)),
    []
  )
})
test('a bot of a service keeps what it is told, and borrows no hands', async (t) => {
  const it = studio(t)
  const heard: Loose[] = []
  // Like the stand-ins, it does what the last request tells it, and then says what came of it.
  const server = http.createServer(async (req, res) => {
    let data = ''
    for await (const c of req) data += c
    const { messages, tools } = JSON.parse(data)
    heard.push({ messages, tools })
    const last = messages.at(-1)
    const told = [...messages[0].content.matchAll(/^Please do (\{.*\})$/gm)].at(-1)
    const message =
      last.role === 'user' && told && tools
        ? {
            tool_calls: JSON.parse(told[1]).calls.map(([name, input]: [string, object], i: number) => ({
              id: 'c' + i,
              function: { name, arguments: JSON.stringify(input) }
            }))
          }
        : { content: JSON.stringify([tools ? last.content : 'no tools']) }
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ choices: [{ message }] }))
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  t.after(() => void server.close())
  it.service.url = 'http://127.0.0.1:' + (server.address() as import('node:net').AddressInfo).port
  const { id, sid } = await it.make({ provider: 'Ollama', model: 'm', access: 'full', role: 'Keeps notes.' })
  await it.say(sid, order(both))
  assert.deepEqual(it.kept(id), ['Hours are rounded to the half'])
  assert.deepEqual(it.steps(sid), ['mcp__shikaki__remember'])
  assert.match(heard[0].messages[0].content, /Keeps notes\./)
  // At an hour it has the tools, and with something from outside it has none.
  const timed = await it.routine(id, order({ calls: [['remember', { text: 'The week ends on Sunday' }]] }), {
    ...mornings,
    act: true
  })
  assert.equal(it.s.get<Loose>('select act from jobs where id=?', timed.id).act, 0)
  await it.go({ do: 'routineNow', routine: timed.id })
  await it.pass()
  assert.equal(it.asked.at(-1)!.scheduled, true)
  assert.equal(it.kept(id).length, 2)
  const event = await it.routine(id, 'Say what it is about.', letters)
  it.crew.routines.tell('letter', { title: 'Hi', from: 'a', at: Date.now(), text: order(both) })
  await it.pass()
  assert.deepEqual(it.last(event.sid), ['no tools'])
  assert.equal(it.kept(id).length, 2)
  // It can touch nothing itself, so whoever it asks may only read for it, whatever both are allowed.
  if (skip) return
  await it.make({ name: 'Leo', access: 'full' })
  await it.say(sid, order({ calls: [['ask_bot', { bot: 'Leo', request: order({ harm: true }) }]] }))
  await it.pass()
  assert.equal(it.asked.find((x) => x.thread.provider === 'opencode')!.access, 'read')
  assert.deepEqual([it.harm(), it.shown], [[], []])
})
/** A service that answers with the same words each time. */
async function saying(t: import('node:test').TestContext, content: string) {
  const server = http.createServer((req, res) => {
    req.resume()
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }))
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  t.after(() => void server.close())
  return 'http://127.0.0.1:' + (server.address() as import('node:net').AddressInfo).port
}
test('one without hands only reads, and gets back what it was allowed with another AI', async (t) => {
  const it = studio(t)
  const a = await it.make({ name: 'Nao', provider: 'claude', access: 'full' })
  const side = async () => (await it.go({ do: 'chat', id: a.id })).sid!
  const other = await side()
  // In this one the person wanted less.
  it.s.set(editKey(other, 'claude'), 'read')
  it.s.add(other, 'user', 'x')
  const kept = () => it.crew.views([])[0].access
  const may = (sid: number) => accessOf(it.s, it.s.thread(sid))
  const use = (provider: string, more: object = {}) =>
    it.go({ do: 'change', id: a.id, provider, model: provider === 'Ollama' ? 'm' : '', ...more })
  await use('Ollama')
  const late = await side()
  assert.deepEqual([kept(), may(a.sid), may(other), may(late)], ['read', 'read', 'read', 'read'])
  for (const sid of [a.sid, other, late]) assert.equal(it.s.read(editKey(sid, 'Ollama')), 'read')
  await use('codex')
  assert.deepEqual([kept(), may(a.sid), may(other), may(late)], ['full', 'full', 'read', 'full'])
  // The same where the person chooses it in the conversation itself.
  const choose = (provider: string) => {
    it.crew.chose(a.sid, { provider, model: provider === 'Ollama' ? 'm' : '', effort: '' })
    it.s.run('update threads set provider=? where id=?', provider, a.sid)
  }
  choose('Ollama')
  assert.deepEqual([kept(), may(a.sid)], ['read', 'read'])
  choose('opencode')
  assert.deepEqual([kept(), may(a.sid)], ['full', 'full'])
  // A bot that may only read does not get more by another AI.
  const low = await it.make({ name: 'Ann', provider: 'claude', access: 'read' })
  it.crew.chose(low.sid, { provider: 'codex', model: '', effort: '' })
  it.s.run("update threads set provider='codex' where id=?", low.sid)
  assert.equal(may(low.sid), 'read')
  // One that was made without hands has what it was made with.
  const b = await it.make({ name: 'Leo', provider: 'Ollama', model: 'm', access: 'edit' })
  assert.equal(it.crew.views([]).find((x) => x.id === b.id)!.access, 'read')
  await it.go({ do: 'change', id: b.id, provider: 'copilot', model: '' })
  assert.equal(it.crew.views([]).find((x) => x.id === b.id)!.access, 'edit')
  assert.equal(may(b.sid), 'edit')
  // What was written down before counts as little.
  it.s.run("update threads set provider='OpenAI' where id=?", other)
  it.s.set(editKey(other, 'OpenAI'), 'full')
  assert.equal(may(other), 'read')
})
test('a service is never left without a model', async (t) => {
  const it = studio(t)
  await assert.rejects(it.make({ provider: 'Ollama', model: '' }), /Model ID/)
  const { id, sid } = await it.make({ provider: 'claude' })
  await assert.rejects(it.go({ do: 'change', id, provider: 'Ollama' }), /Model ID/)
  assert.throws(() => it.crew.chose(sid, { provider: 'Ollama', model: '' }), /Model ID/)
  assert.equal(it.crew.views([])[0].provider, 'claude')
  await it.go({ do: 'change', id, provider: 'Ollama', model: 'm' })
  await assert.rejects(it.go({ do: 'change', id, model: '' }), /Model ID/)
  assert.equal(it.crew.views([])[0].model, 'm')
})
test(
  'in a room, one that cannot be held to reading is not asked by one without hands',
  { skip },
  async (t) => {
    const it = studio(t)
    it.service.url = await saying(t, '@Ann @Leo could you look at this?')
    const mio = await it.make({ provider: 'Ollama', model: 'm' })
    const ann = await it.make({ name: 'Ann', provider: 'copilot', access: 'full' })
    const leo = await it.make({ name: 'Leo', access: 'full' })
    const { sid } = await it.go({
      do: 'roomPut',
      name: 'Hours',
      bots: [mio.id, ann.id, leo.id],
      mode: 'called'
    })
    it.crew.give({ sid: sid!, body: '@Mio please help' }, [])
    for (let i = 0; i < 4; i++) await it.pass()
    const cards = it.s
      .history(sid!)
      .filter((x) => x.role === 'handoff')
      .map((x) => JSON.parse(x.body))
    assert.deepEqual(
      cards.map((x) => [x.name, x.by, x.state]),
      [
        ['Mio', undefined, 'answered'],
        ['Ann', 'Mio', 'failed'],
        ['Leo', 'Mio', 'answered']
      ]
    )
    // It says why, and nothing was begun for it.
    assert.equal(cards[1].answer, 'Asked by one that only reads')
    assert.deepEqual(
      it.asked.map((x) => [x.thread.provider, x.access]),
      [
        ['Ollama', 'read'],
        ['opencode', 'read']
      ]
    )
    assert.equal(it.crew.handoffs.views(sid!)[1].state, 'failed')
    // The person can ask it, and then it does what the person allowed it.
    it.crew.give({ sid: sid!, body: '@Ann please help' }, [])
    await it.pass()
    assert.equal(it.asked.at(-1)!.access, 'full')
  }
)
test('what a service used before it failed is written down', async (t) => {
  const it = studio(t)
  let n = 0
  const server = http.createServer((req, res) => {
    req.resume()
    if (++n === 3) return void ((res.statusCode = 500), res.end('x'))
    const tool_calls = [{ id: 'c', function: { name: 'list_bots', arguments: '{}' } }]
    res.setHeader('Content-Type', 'application/json')
    res.end(
      JSON.stringify({
        choices: [{ message: { content: 'Let me see.', tool_calls }, finish_reason: 'tool_calls' }],
        usage: { prompt_tokens: 100, completion_tokens: 5 }
      })
    )
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  t.after(() => void server.close())
  it.service.url = 'http://127.0.0.1:' + (server.address() as import('node:net').AddressInfo).port
  const { sid } = await it.make({ provider: 'Ollama', model: 'm' })
  await it.say(sid, 'Look')
  assert.deepEqual(it.last(sid), ['failed', 'HTTP 500'])
  assert.deepEqual(it.over.at(-1)!.result.usage, { prompt_tokens: 200, completion_tokens: 10 })
  const shown = it.s.history(sid).filter((x) => x.role === 'assistant')
  assert.match(String(shown.at(-1)!.usage), /200/)
})
test('AIs without the tools cannot become a bot', async (t) => {
  const it = studio(t)
  for (const provider of ['aider', 'offline', 'gone']) await assert.rejects(it.make({ provider }), /provider/)
  const { sid } = await it.make({ provider: 'claude' })
  assert.throws(() => it.crew.chose(sid, { provider: 'aider' }), /provider/)
})
