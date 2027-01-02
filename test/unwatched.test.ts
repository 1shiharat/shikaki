/** Who watches, and what the tools of a bot may do then: every tool on every way a turn can begin. */
const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')
const { placeOfBot } = require('../dist/core/bots/bot') as typeof import('../core/bots/bot')
const { bots } = require('../dist/main/bots/service') as typeof import('../main/bots/service')
const { knowledge } = require('../dist/main/knowledge/store') as typeof import('../main/knowledge/store')
const { parkActions } = require('../dist/main/sessions/again') as typeof import('../main/sessions/again')
const { jobs } = require('../dist/main/sessions/jobs') as typeof import('../main/sessions/jobs')
const { runner } = require('../dist/main/sessions/runner') as typeof import('../main/sessions/runner')
const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
const { inputs } = require('../dist/shared/ipc') as typeof import('../shared/ipc')

type Command = import('../shared/bots').BotCommand
type Options = import('../shared/model').AgentOptions
const daily = { kind: 'cron', expr: '0 9 * * *', zone: 'UTC', catchup: false, act: false } as const
const letters = { kind: 'event', event: 'letter', words: '' } as const
const role = 'You were written anew.'
/** One harmless use of each tool, in an order in which each of them can work. */
const uses = (n = 0): [string, object][] => [
  ['remember', { text: 'Hours are rounded' }],
  ['forget', { text: 'Hours are rounded' }],
  ['write_role', { text: role }],
  ['suggest_routine', { name: 'x', instruction: 'Look at it', cron: '0 9 * * *' }],
  ['list_routines', {}],
  ['track', { title: 'Hours', state: 'doing' }],
  ['list_items', {}],
  ['suggest_work', { title: 'Hours ' + n, why: 'They are wrong', request: 'Correct them' }],
  ['read_skill', { name: 'none' }],
  ['list_bots', {}],
  ['ask_bot', { bot: 'Nobody', request: 'Anything at all' }],
  ['tidy_memory', { rewrite: [], forget: [] }]
]
const everything = uses().map(([name]) => name)
/** What each way refuses. Everything else has to be possible there. */
const refused = {
  watched: ['suggest_work', 'tidy_memory'],
  alone: ['forget', 'write_role', 'suggest_routine', 'suggest_work', 'tidy_memory'],
  rounds: ['forget', 'write_role', 'suggest_routine', 'track', 'ask_bot', 'tidy_memory'],
  tidy: everything.filter((x) => x !== 'tidy_memory'),
  outside: everything
}
type Turn = { sid: number; who: string; access: string; refused: string[]; tools: Options['tools'] }

/** A studio whose agent tries every tool in each turn. `ASK name` in what it is told makes it ask another one. */
function studio(t: import('node:test').TestContext) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'unwatched-')))
  const root = path.join(home, 'Orbit')
  fs.mkdirSync(root)
  const s = open(path.join(home, 'studio.db'))
  const base = knowledge(s)
  const { project } = s.thread(Number(s.project(root)))
  const crew = bots(s, base)
  const times = jobs(s)
  const turns: Turn[] = []
  const names = new Map<number, string>()
  const joined: string[] = []
  const done = new Set<string>()
  const now: {
    woke?: number
    during?: (options: Options) => Promise<void>
    answer?: string
  } = {}
  const r: ReturnType<typeof runner> = runner(s, () => undefined, {
    rests: crew.rests,
    tools: (thread, own, _task, _desk, bounds) => {
      const mine = crew.tools(thread, own, bounds)
      return { sets: mine ? [mine] : [], needed: !!mine }
    },
    errand: crew.routines.errand,
    bounds: crew.bounds,
    topic: crew.topic,
    passed: crew.handoffs.passed,
    live: {
      awake: (sid) => (now.woke === sid ? ((now.woke = undefined), 'result') : false),
      goal: async () => false,
      steers: () => true,
      steer: (_sid, { body, read }) => {
        joined.push(body)
        read()
        return 'key'
      },
      withdraw: async () => true,
      close: async () => undefined,
      working: () => []
    },
    finish: (info) => {
      times.finish(info)
      crew.routines.finish(info)
      crew.handoffs.finish(info)
    },
    execute: async (options) => {
      const { thread, tools, access, body, emit } = options
      const no: string[] = []
      if (/TRY/.test(body) || options.live?.own)
        for (const [name, input] of uses(turns.length + s.all('select 1 from bot_items').length)) {
          const failed = await (tools ? tools.call(name, input) : Promise.reject(Error('no such tool'))).then(
            () => '',
            (e: Error) => e.message
          )
          if (/person is there|Only while|Not while|no such tool/.test(failed)) no.push(name)
          else if (failed) assert.match(failed, /no such bot|put it in order|skill/i, name)
        }
      turns.push({ sid: thread.id, who: names.get(thread.bot!) ?? '', access, refused: no, tools })
      // An answer repeats what was asked, which asks nobody again.
      const other = /ASK (\w+)(?::([\w ]*))?/.exec(body)
      if (other && !done.has(other[1]) && done.add(other[1]))
        await tools!.call('ask_bot', { bot: other[1], request: (other[2] ?? '') + ' TRY it' })
      await now.during?.(options)
      emit(now.answer ?? 'TRY this as well')
      return {}
    }
  })
  const [, act] = crew.actions({
    enqueue: r.enqueue,
    stop: r.stop,
    leave: r.leave,
    resume: r.resume,
    wake: r.wake,
    insert: r.insert,
    choose: () => undefined,
    available: () => ['claude', 'codex', 'opencode', 'Ollama'],
    save: async () => true,
    open: async () => undefined
  }).bots
  t.after(() => {
    if (s.db.isOpen) s.db.close()
    fs.rmSync(home, { recursive: true, force: true })
  })
  const settled = async () => {
    for (let i = 0; i < 400 && r.active.size; i++) await new Promise((ok) => setTimeout(ok, 5))
  }
  const go = (command: Command) => act(inputs.bots.parse({ command }) as { command: Command })
  return {
    s,
    r,
    crew,
    turns,
    joined,
    now,
    go,
    settled,
    pass: async () => {
      for (let i = 0; i < 8; i++) {
        s.run("update tasks set ready=0 where state='queued' and ready>0")
        r.resume()
        await settled()
      }
    },
    async make(name: string, more: object = {}) {
      const { id, sid } = await go({
        do: 'create',
        name,
        hue: 'moss',
        seed: 7,
        picture: '',
        provider: 'claude',
        model: '',
        effort: '',
        access: 'full',
        project,
        role: 'Checks the hours.',
        ...more
      })
      names.set(id!, name)
      return { id: id!, sid: sid! }
    },
    async routine(id: number, body: string, when: import('../shared/bots').When, more: object = {}) {
      const done = await go({ do: 'routine', id, name: '', body, when, ...more })
      return s.get<{ id: number; sid: number }>('select id,sid from jobs where id=?', done.id!)
    },
    /** What every turn since the last look could not do, with how much it was allowed. */
    seen: () => turns.splice(0).map((x) => [x.who, x.access, x.refused.join()]),
    roleOf: (id: number) => base.find(placeOfBot(id))?.instructions
  }
}
const row = (who: string, access: string, how: keyof typeof refused) => [who, access, refused[how].join()]

test('every tool, on every way a turn can begin', async (t) => {
  let it: ReturnType<typeof studio>
  let a: { id: number; sid: number }
  const say = async (sid: number, body: string) => (it.r.enqueue(sid, body), it.pass())
  const now = async (x: { id: number }) => (await it.go({ do: 'routineNow', routine: x.id }), it.pass())
  const watched = (...names: string[]) => names.map((x) => row(x, 'full', 'watched'))
  const alone = (access: string, ...names: string[]) => names.map((x) => row(x, access, 'alone'))
  const ways: [string, () => Promise<unknown>, unknown[]][] = [
    ['the person speaks', () => say(a.sid, 'TRY'), watched('Nao')],
    [
      'the person speaks beside',
      async () => say((await it.go({ do: 'chat', id: a.id })).sid!, 'TRY'),
      watched('Nao')
    ],
    [
      'bots ask each other for the person',
      () => say(a.sid, 'TRY ASK Leo:ASK Ann'),
      watched('Nao', 'Leo', 'Ann', 'Leo', 'Nao')
    ],
    [
      'the person hands over',
      async () => (it.crew.give({ sid: a.sid, bot: 2, body: 'TRY' }, []), it.pass()),
      watched('Leo')
    ],
    ['an hour comes', async () => now(await it.routine(a.id, 'TRY', daily)), alone('read', 'Nao')],
    [
      'an hour comes, with the permission of the bot',
      async () => now(await it.routine(a.id, 'TRY', { ...daily, act: true })),
      alone('full', 'Nao')
    ],
    [
      'bots ask each other at an hour',
      async () => now(await it.routine(a.id, 'TRY ASK Leo:ASK Ann', daily)),
      alone('read', 'Nao', 'Leo', 'Ann', 'Leo', 'Nao')
    ],
    [
      'bots ask each other at an hour, with the permission of the bot',
      async () => now(await it.routine(a.id, 'TRY ASK Leo:ASK Ann', { ...daily, act: true })),
      alone('full', 'Nao', 'Leo', 'Ann', 'Leo', 'Nao')
    ],
    [
      'a letter arrives',
      async () => {
        await it.routine(a.id, 'TRY', letters)
        it.crew.routines.tell('letter', { title: 'Hi', from: 'a', at: Date.now(), text: 'x' })
        await it.pass()
      },
      [row('Nao', 'read', 'outside')]
    ],
    [
      'it makes its rounds',
      async () => now(await it.routine(a.id, 'TRY', daily, { look: true })),
      [row('Nao', 'read', 'rounds')]
    ],
    [
      'the person speaks in a room, and one calls another',
      async () => {
        const { sid } = await it.go({ do: 'roomPut', name: 'R', bots: [a.id, 2], mode: 'called' })
        it.now.answer = '@Leo TRY'
        it.crew.give({ sid: sid!, body: '@Nao TRY' }, [])
        await it.pass()
      },
      watched('Nao', 'Leo')
    ]
  ]
  for (const [name, begin, expected] of ways) {
    await t.test(name, async (t) => {
      it = studio(t)
      a = await it.make('Nao')
      for (const other of ['Leo', 'Ann']) await it.make(other)
      await begin()
      assert.deepEqual(it.seen(), expected)
    })
  }
})
test('a bot that orders its memory can do nothing else', async (t) => {
  const it = studio(t)
  const a = await it.make('Nao')
  for (let i = 0; i < 12; i++)
    await it.go({ do: 'routine', id: a.id, name: 'r' + i, body: 'Look', when: daily }).catch(() => undefined)
  const x = await it.routine(a.id, 'TRY', daily, { tidy: true })
  await it.go({ do: 'routineNow', routine: x.id })
  it.now.during = async ({ tools }) =>
    assert.deepEqual(
      tools!.list.map((x) => x.name),
      ['tidy_memory']
    )
  await it.pass()
  const [turn] = it.turns
  assert.equal(turn.access, 'read')
  for (const name of refused.tidy) await assert.rejects(turn.tools!.call(name, {}), /no such tool/)
})
test('an agent that goes on by itself is held to what it began with', async (t) => {
  const it = studio(t)
  const a = await it.make('Nao')
  const b = await it.make('Leo')
  const on = async (sid: number) => {
    it.turns.length = 0
    it.now.woke = sid
    it.r.wake(sid)
    await it.pass()
    return it.seen()
  }
  it.r.enqueue(a.sid, 'TRY')
  await it.pass()
  assert.deepEqual(await on(a.sid), [row('Nao', 'full', 'watched')])
  for (const [when, more, expected] of [
    [daily, {}, row('Nao', 'read', 'alone')],
    [{ ...daily, act: true }, {}, row('Nao', 'full', 'alone')],
    [daily, { look: true }, row('Nao', 'read', 'rounds')]
  ] as const) {
    const x = await it.routine(a.id, 'TRY', when, more)
    await it.go({ do: 'routineNow', routine: x.id })
    await it.pass()
    assert.deepEqual(await on(x.sid), [expected])
    // Once the person speaks there, it is their conversation.
    it.r.enqueue(x.sid, 'TRY')
    await it.pass()
    assert.deepEqual(it.seen(), [row('Nao', 'full', 'watched')])
  }
  const event = await it.routine(a.id, 'TRY', letters)
  it.crew.routines.tell('letter', { title: 'Hi', from: 'a', at: Date.now(), text: 'x' })
  await it.pass()
  assert.deepEqual(await on(event.sid), [row('Nao', 'read', 'outside')])
  // What another one asked for stays as it was asked, and whom it asks then as well.
  const x = await it.routine(a.id, 'ASK Leo', daily)
  await it.go({ do: 'routineNow', routine: x.id })
  await it.pass()
  const { work } = it.s.get<{ work: number }>('select work from handoffs')
  assert.deepEqual(await on(work), [row('Leo', 'read', 'alone')])
  it.now.during = async ({ tools }) => {
    it.now.during = undefined
    await tools!.call('ask_bot', { bot: 'Nao', request: 'TRY it' })
  }
  assert.deepEqual((await on(work)).slice(0, 2), [row('Leo', 'read', 'alone'), row('Nao', 'read', 'alone')])
  assert.deepEqual([it.roleOf(a.id), it.roleOf(b.id)], [role, 'Checks the hours.'])
})
test('a request from where nobody watched never joins an answer to the person', async (t) => {
  const it = studio(t)
  const a = await it.make('Nao')
  const b = await it.make('Leo')
  const ask = (access: 'read' | 'full', alone: boolean) =>
    it.crew.handoffs.ask(it.s.thread(a.sid), it.crew.of(a.sid)!, 'Leo', 'TRY it', { access, alone })
  ask('full', false)
  await it.pass()
  const { work } = it.s.get<{ work: number }>('select work from handoffs')
  it.turns.length = 0
  for (const [access, alone] of [
    ['full', true],
    ['read', false]
  ] as const) {
    it.now.during = async (options) => {
      it.now.during = undefined
      ask(access, alone)
      options.begun?.()
      // Neither when the person sends ahead what waits.
      const waits = it.s.get<{ id: number }>("select id from tasks where sid=? and state='queued'", work)
      assert.equal(it.r.steered.size, 0)
      assert.ok(waits)
    }
    it.r.enqueue(work, 'TRY')
    await it.pass()
    assert.deepEqual(it.joined, [])
    assert.deepEqual(it.seen().slice(0, 2), [
      row('Leo', 'full', 'watched'),
      row('Leo', access, alone ? 'alone' : 'watched')
    ])
  }
  assert.ok(b)
})
test('what began unwatched is not taken up by an update as if the person had asked', async (t) => {
  const it = studio(t)
  const a = await it.make('Nao')
  await it.make('Leo')
  const [, park] = parkActions(it.s).park
  const counts: number[] = []
  const look = async () => void counts.push(park({ body: 'Go on' }) as number)
  it.now.during = look
  for (const alone of [true, false])
    it.crew.handoffs.ask(it.s.thread(a.sid), it.crew.of(a.sid)!, 'Leo', 'TRY it', { access: 'full', alone })
  await it.pass()
  it.r.enqueue(a.sid, 'Hello')
  await it.pass()
  // Two requests and two answers between bots, and then the person.
  assert.deepEqual(counts, [0, 0, 0, 0, 1])
})
