const { test } = require('node:test') as typeof import('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const { double, pages } = require('./aiDouble.ts')
const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
const { accounts } = require('../dist/main/agents/accounts') as typeof import('../main/agents/accounts')
const { runner } = require('../dist/main/sessions/runner') as typeof import('../main/sessions/runner')
const { jobs } = require('../dist/main/sessions/jobs') as typeof import('../main/sessions/jobs')
const { apiLimits, claudeLimit } =
  require('../dist/main/agents/limits') as typeof import('../main/agents/limits')
const { apis } = require('../dist/shared/apis')
test(
  'isolated CLI homes, threads, jobs, terminals, worktrees, limits and removal',
  { timeout: 60000 },
  async () => {
    const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'accounts-'))
    const s = open(path.join(root, 'db'))
    const old = process.env
    process.env = { ...old, SHIKAKI_CLI_PATH: root, ANTHROPIC_API_KEY: 'test', OPENAI_API_KEY: 'test' }
    try {
      double(root, 'claude', 'login')
      double(root, 'codex')
      let accountKinds: string[] = []
      const manager = accounts(
        s,
        () => ({ accountKinds }),
        () => ({})
      )
      const apply = manager.actions.aiAccount[1]
      const register = async (provider: string, name: string, kind: 'personal' | 'work') =>
        String(await apply({ change: { action: 'add', provider, name, color: '#168770', kind } }))
      const a = await register('claude', 'A', 'work'),
        b = await register('claude', 'B', 'personal'),
        c = await register('codex', 'C', 'work')
      const check = () => manager.actions.checkAI[1]({ provider: 'claude', id: a })
      assert.equal(await check(), 'loginAI')
      const signIn = (again?: boolean) =>
        apply({ change: { action: 'login', provider: 'claude', id: a, again } })
      // Closing the browser must not leave the account waiting.
      fs.writeFileSync(path.join(root, 'browser'), '')
      const left = signIn()
      for (let i = 0; i < 250 && !fs.existsSync(path.join(root, 'asked')); i++)
        await new Promise((ok) => setTimeout(ok, 20))
      await assert.rejects(signIn(), /Login waiting/)
      await apply({ change: { action: 'stopLogin', provider: 'claude', id: a } })
      assert.equal(await left, false)
      assert.equal(await check(), 'loginAI')
      fs.rmSync(path.join(root, 'browser'))
      assert.equal(await signIn(), true)
      assert.equal(await check(), 'readyAI')
      const logged = JSON.parse(fs.readFileSync(path.join(root, 'login'), 'utf8'))
      assert.equal(path.basename(logged.home), a)
      assert.deepEqual(logged.args, ['auth', 'login', '--claudeai'])
      // A working login is only replaced on purpose.
      fs.writeFileSync(path.join(root, 'login'), 'kept')
      assert.equal(await signIn(), false)
      assert.equal(fs.readFileSync(path.join(root, 'login'), 'utf8'), 'kept')
      assert.equal(await signIn(true), true)
      assert.notEqual(fs.readFileSync(path.join(root, 'login'), 'utf8'), 'kept')
      const first = Number(s.project(root)),
        second = Number(s.create(s.thread(first).project, 'claude')),
        third = Number(s.create(s.thread(first).project, 'codex'))
      s.run("update threads set provider='claude' where id=?", first)
      const select = (sid: number, id: string | null, scope: 'folder' | 'thread' | 'global' = 'thread') =>
        apply({ change: { action: 'select', provider: s.thread(sid).provider, id, sid, scope } })
      await select(first, a, 'global')
      await select(second, b)
      await select(third, c, 'folder')
      const queue = jobs(s)
      const r = runner(s, () => {}, { prepare: manager.prepare })
      const done = async () => {
        for (let i = 0; r.active.size && i < 250; i++) await new Promise((ok) => setTimeout(ok, 20))
        assert.equal(r.active.size, 0)
      }
      r.enqueue(first, 'alpha')
      r.enqueue(second, 'beta')
      r.enqueue(third, 'gamma')
      assert.equal(r.active.size, 3)
      await select(first, b)
      assert.equal(manager.summary(s.thread(first), []).running, a)
      await assert.rejects(apply({ change: { action: 'manage', id: a, mode: 'erase' } }), /Account open/)
      await done()
      const events = () =>
        fs
          .readFileSync(path.join(root, 'events'), 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line))
      for (const [name, id] of [
        ['alpha', a],
        ['beta', b],
        ['gamma', c]
      ]) {
        const row = events().find((e) => e.prompt === name)
        assert.equal(row.override, false)
        assert.equal(path.basename(row.home), id)
        // Windows has no such permissions. The folder belongs to the profile of the person there.
        if (process.platform !== 'win32') assert.equal(fs.statSync(row.home).mode & 0o777, 0o700)
      }
      r.enqueue(first, 'handover')
      await done()
      assert.equal(events().at(-1).prompt, 'handover')
      assert.equal(path.basename(events().at(-1).home), b)
      assert.ok(!events().at(-1).args.includes('--resume'))
      await select(first, null)
      // What the first answer was followed by must have told everything before the next one tells a part.
      const told = () => manager.summary(s.thread(first), []).list.find((v) => v.id === a)!
      await until(() => !told().asking && told().limits.length === 3)
      queue.actions.schedule[1]({
        sid: first,
        kind: 'once',
        expr: new Date(Date.now() + 20000).toISOString(),
        body: 'scheduled',
        catchup: true,
        zone: 'UTC'
      })
      queue.tick(Date.now() + 21000)
      r.resume()
      await done()
      const job = events().at(-1)
      assert.equal(job.prompt, 'scheduled')
      assert.equal(path.basename(job.home), a)
      assert.ok(!job.args.includes('--resume'))
      const child = Number(s.project(path.join(root, 'tree')))
      s.set('parent:' + s.thread(child).root, root)
      s.run("update threads set provider='codex' where id=?", child)
      const usual = (provider: string) =>
        apply({ change: { action: 'login', provider, id: 'default', again: true } })
      await select(third, 'default', 'thread')
      await select(first, 'default', 'thread')
      const open = manager.terminal(s.thread(first))
      r.enqueue(third, 'codex only')
      assert.equal(r.active.size, 1)
      // Neither another AI at work nor an open terminal keeps anybody from signing in.
      assert.equal(await usual('claude'), true)
      r.enqueue(first, 'claude too')
      await assert.rejects(usual('claude'), /Account busy/)
      open.release()
      await done()
      await select(first, null)
      await select(third, null)
      const terminal = manager.terminal(s.thread(child))
      assert.equal(path.basename(terminal.env.CODEX_HOME!), c)
      assert.equal(terminal.env.OPENAI_API_KEY, undefined)
      terminal.release()
      await apply({ change: { action: 'quota', provider: 'codex', id: c } })
      const list = manager.summary(s.thread(first), []).list
      assert.equal(list.find((v) => v.id === c)?.limits[0].remaining, 9)
      const claude = list.find((v) => v.id === a)!
      // The first answer is followed by a question for all there is. The next one only tells about a part.
      assert.deepEqual(
        claude.limits.map((v) => [v.id, v.name, v.remaining]),
        [
          ['session', undefined, 6],
          ['weekly_all', undefined, 31],
          ['weekly_scoped:fable', 'Fable', 8]
        ]
      )
      assert.equal(claude.plan, 'Max')
      for (const total of claude.totals) assert.deepEqual({ ...total }, { calls: 2, tokens: 10, cost: 0.04 })
      assert.ok(!JSON.stringify(list).includes('private status'))
      await apply({ change: { action: 'work', sid: first, enabled: true } })
      assert.throws(() => manager.terminal(s.thread(second)), /Policy/)
      r.enqueue(second, 'denied')
      await done()
      assert.equal(events().length, 7)
      accountKinds = ['personal']
      assert.throws(() => manager.terminal(s.thread(child)), /Policy/)
      accountKinds = []
      await apply({ change: { action: 'manage', id: a, mode: 'remove' } })
      assert.ok(fs.existsSync(logged.home))
      assert.throws(() => manager.terminal(s.thread(first)), /Choose account/)
      await apply({ change: { action: 'manage', id: a, mode: 'restore' } })
      await apply({ change: { action: 'manage', id: a, mode: 'erase' } })
      assert.ok(!fs.existsSync(logged.home))
      assert.equal(process.env.OPENAI_API_KEY, 'test')
    } finally {
      process.env = old
      s.db.close()
      fs.rmSync(root, { recursive: true, force: true })
    }
  }
)
test('only documented quota fields on official endpoints', () => {
  const res = new Response(null, {
    headers: {
      'x-ratelimit-remaining-requests': '4',
      'x-ratelimit-limit-requests': '100',
      'x-ratelimit-reset-requests': '6m0s'
    }
  })
  const [info] = apiLimits('OpenAI', apis.OpenAI, res)
  assert.equal(info.low, true)
  assert.ok(info.reset! > Date.now() + 350000)
  assert.deepEqual(apiLimits('OpenAI', 'https://example.org/', res), [])
  assert.equal(apiLimits('Google', '', new Response(null, { status: 429 }))[0].blocked, true)
  assert.deepEqual(claudeLimit({ status: 'unknown' }), [])
})

const until = async (fits: () => boolean) => {
  for (let i = 0; i < 400 && !fits(); i++) await new Promise((ok) => setTimeout(ok, 20))
  assert.ok(fits(), String(fits))
}
const alive = (pid: number) => {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}
type Uses = (sid: number) => boolean
type Told = { changes: number; uses?: Uses; ends?: Uses; beside: number[] }
/** An account manager with the official programs replaced, in a place of its own. */
async function signing(
  work: (x: {
    root: string
    s: ReturnType<typeof open>
    manager: ReturnType<typeof accounts>
    act: (action: 'login' | 'stopLogin' | 'loginLink', provider?: string) => Promise<unknown>
    view: (provider?: string) => import('../shared/aiAccounts').AccountView
    flag: (name: string, text?: string | null) => void
    pids: () => number[]
    told: Told
    rules: { accountKinds: string[] }
  }) => Promise<void>
) {
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'login-'))
  const s = open(path.join(root, 'db'))
  const old = process.env
  process.env = { ...old, SHIKAKI_CLI_PATH: root }
  const told: Told = { changes: 0, beside: [] }
  const rules = { accountKinds: [] as string[] }
  const pids = () =>
    fs.existsSync(path.join(root, 'pids'))
      ? fs.readFileSync(path.join(root, 'pids'), 'utf8').trim().split('\n').map(Number)
      : []
  try {
    double(root, 'claude', 'login')
    double(root, 'codex', 'login')
    const manager = accounts(
      s,
      () => rules,
      () => ({}),
      undefined,
      {
        changed: () => told.changes++,
        replaced: (uses, ends) => void Object.assign(told, { uses, ends }),
        beside: (uses) => told.beside.filter(uses)
      }
    )
    await work({
      ...{ root, s, manager, pids, told, rules },
      act: async (action, provider = 'claude') =>
        manager.actions.aiAccount[1]({ change: { action, provider, id: 'default' } }),
      view: (provider = 'claude') =>
        manager.summary(null, []).list.find((x) => x.provider === provider && x.id === 'default')!,
      flag: (name, text = '') =>
        text === null
          ? fs.rmSync(path.join(root, name), { force: true })
          : fs.writeFileSync(path.join(root, name), text)
    })
  } finally {
    process.env = old
    for (const pid of pids()) if (alive(pid)) process.kill(pid, 'SIGKILL')
    s.db.close()
    fs.rmSync(root, { recursive: true, force: true })
  }
}
const windows = process.platform === 'win32'
const patient = { timeout: 60000 }
test('cancel, the time limit and quitting end a login whatever its program does', patient, () =>
  signing(async ({ root, manager, act, view, flag, pids }) => {
    for (const how of ['', 'child', 'deaf']) {
      flag('browser', how)
      const begun = pids().length
      const waiting = act('login')
      await until(() => pids().length > begun && view().login?.step === 'open')
      const mine = pids().slice(begun)
      assert.equal(mine.length, how === 'child' ? 2 : 1)
      await act('stopLogin')
      assert.equal(await waiting, false)
      assert.equal(view().login, undefined)
      await until(() => !mine.some(alive))
    }
    const { logins } = require('../dist/main/agents/logins') as typeof import('../main/agents/logins')
    for (const how of ['child', 'deaf']) {
      flag('browser', how)
      const begun = pids().length
      const brief = logins(() => undefined, 600)
      await assert.rejects(
        brief.begin('claude:default', process.env, false, () => undefined),
        /Login incomplete/
      )
      assert.equal(brief.view('claude:default'), undefined)
      assert.ok(pids().length > begun)
      await until(() => !pids().some(alive))
    }
    // Both programs wait while the app is closed.
    flag('browser', 'deaf')
    const begun = pids().length
    const both = [act('login'), act('login', 'codex')]
    await until(() => pids().length === begun + 2)
    await manager.close()
    await until(() => !pids().some(alive))
    assert.deepEqual(await Promise.all(both), [false, false])
    // Somebody who signed in at the same moment is signed in. Windows gives a program no last moment.
    if (!windows) {
      flag('browser', 'late')
      const late = act('login')
      await until(() => view().login?.step === 'open')
      await act('stopLogin')
      assert.equal(await late, true)
    }
    // Something the program opened may hold on to its output.
    flag('browser', null)
    flag('login', null)
    flag('keeper')
    const start = Date.now()
    assert.equal(await act('login'), true)
    assert.ok(Date.now() - start < 8000)
    process.kill(Number(fs.readFileSync(path.join(root, 'kept'), 'utf8')), 'SIGKILL')
  })
)
test('a login that waits offers the official page and takes its code, and keeps neither', patient, () =>
  signing(async ({ root, s, manager, act, view, flag, told }) => {
    const code = async (text: string) =>
      manager.actions.aiAccount[1](
        require('../dist/shared/ipc').inputs.aiAccount.parse({
          change: { action: 'loginCode', provider: 'claude', id: 'default', code: text }
        })
      )
    flag('browser')
    const waiting = act('login')
    assert.deepEqual(view().login, { step: 'start', link: false, code: false })
    await until(() => !!view().login?.code)
    assert.deepEqual(view().login, { step: 'open', link: true, code: true })
    assert.equal(await act('loginLink'), pages.claude)
    assert.ok(!JSON.stringify(manager.summary(null, [])).includes('made-up'))
    await assert.rejects(code('two\nlines'))
    const changes = told.changes
    await code('wrong#code')
    assert.equal(view().login?.step, 'check')
    await until(() => view().login?.step === 'open')
    assert.ok(told.changes > changes)
    await code('good#code')
    assert.equal(await waiting, true)
    assert.equal(await act('loginLink'), undefined)
    s.db.exec('pragma wal_checkpoint(truncate)')
    for (const file of fs.readdirSync(root).filter((x) => x.startsWith('db')))
      for (const secret of ['made-up', 'good#code'])
        assert.ok(!fs.readFileSync(path.join(root, file)).includes(secret), file)
    // Codex writes its page to the other output and takes no code.
    flag('login', null)
    const other = act('login', 'codex')
    await until(() => view('codex').login?.step === 'open')
    assert.deepEqual(view('codex').login, { step: 'open', link: true, code: false })
    assert.equal(await act('loginLink', 'codex'), pages.codex)
    await act('stopLogin', 'codex')
    assert.equal(await other, false)
    // Addresses that only look official are never offered.
    flag('browser', 'strange')
    const strange = act('login')
    await until(() => !!view().login?.code)
    assert.equal(view().login?.link, false)
    assert.equal(await act('loginLink'), undefined)
    await act('stopLogin')
    await strange
  })
)
test('a new login leaves nothing of the one before it', patient, () =>
  signing(async ({ root, s, manager, act, view, flag, told, rules }) => {
    flag('login', 'old')
    const sid = Number(s.project(root)),
      other = Number(s.create(s.thread(sid).project, 'codex'))
    s.run("update threads set provider='claude' where id=?", sid)
    const low = { unit: 'claude' as const, remaining: 6, low: true, blocked: false }
    const running = manager.draft(s.thread(sid))
    running.limits([low])
    manager.draft(s.thread(other)).limits([low])
    assert.equal(view().limits.length, 1)
    const again = () =>
      manager.actions.aiAccount[1]({
        change: { action: 'login', provider: 'claude', id: 'default', again: true }
      })
    flag('browser')
    const left = again()
    await until(() => view().login?.step === 'open')
    await act('stopLogin')
    assert.equal(await left, false)
    assert.equal(view().limits.length, 1)
    assert.equal(told.uses, undefined)
    flag('browser', null)
    assert.equal(await again(), true)
    assert.deepEqual([view().limits.length, view().seen], [0, undefined])
    assert.deepEqual([told.uses!(sid), told.uses!(other)], [true, false])
    assert.equal(view('codex').limits.length, 1)
    // An answer that began before it still tells what was left of the earlier one.
    running.limits([low])
    assert.equal(view().limits.length, 0)
    manager.draft(s.thread(sid)).limits([low])
    assert.equal(view().limits.length, 1)
    flag('unknown')
    await assert.rejects(act('login'), /CLI state: unknownAI/)
    rules.accountKinds = ['work']
    assert.equal(view().permitted, false)
    await assert.rejects(act('login'), /Policy/)
  })
)
const questions = (root: string) =>
  fs.existsSync(path.join(root, 'questions'))
    ? fs
        .readFileSync(path.join(root, 'questions'), 'utf8')
        .trim()
        .split('\n')
        .map(
          (x) => JSON.parse(x) as { p: string; home?: string; args: string[]; pids: number[]; still?: string }
        )
    : []
test('what is left is asked for once, for each account by itself, and ends with its program', patient, () =>
  signing(async ({ root, s, manager, act, view, flag, told }) => {
    double(root, 'agy')
    double(root, 'cursor-agent')
    flag('login')
    const ask = (provider = 'claude', auto = false, id = 'default') =>
      manager.actions.aiAccount[1]({ change: { action: 'quota', provider, id, auto } })
    const names = (provider?: string) => view(provider).limits.map((v) => [v.id, v.remaining])
    await ask()
    assert.deepEqual(names(), [
      ['session', 94],
      ['weekly_all', 31],
      ['weekly_scoped:fable', 8]
    ])
    assert.deepEqual([view().plan, view().state, view().trouble], ['Max', 'readyAI', undefined])
    // A screen that opens does not ask again at once.
    await ask('claude', true)
    await ask('codex', true)
    await until(() => view('codex').limits.length === 3)
    assert.deepEqual(names('codex'), [
      ['codex:primary', 9],
      ['codex:secondary', 70],
      ['spark:primary', 88]
    ])
    assert.equal(questions(root).length, 2)
    await ask('antigravity')
    const agy = manager.summary(null, ['antigravity']).list.find((x) => x.provider === 'antigravity')!
    assert.deepEqual(
      agy.limits.map((v) => [v.group, v.remaining, v.blocked]),
      [
        ['Gemini Models', 64, false],
        ['Gemini Models', 22, false],
        ['Claude and GPT models', 0, true],
        ['Claude and GPT models', undefined, true]
      ]
    )
    assert.deepEqual([agy.state, agy.version, agy.command], ['readyAI', '1.6.4', 'agy login'])
    assert.equal(questions(root).at(-1)!.still, 'true')
    await until(() => !questions(root).some((x) => x.pids.some(alive)))
    await assert.rejects(ask('cursor'), /Unsupported CLI/)
    assert.equal(await manager.actions.checkAI[1]({ provider: 'cursor', id: 'default' }), 'foundAI')
    assert.equal(await manager.actions.checkAI[1]({ provider: 'goose', id: 'default' }), 'missingAI')
    // Two accounts of one program never tell about each other.
    const id = String(
      await manager.actions.aiAccount[1]({
        change: { action: 'add', provider: 'claude', name: 'Own', color: '#168770', kind: 'work' }
      })
    )
    const own = () => manager.summary(null, []).list.find((x) => x.id === id)!
    assert.deepEqual([own().limits.length, own().seen], [0, undefined])
    flag('usage', 'key')
    await ask('claude', false, id)
    assert.equal(path.basename(questions(root).at(-1)!.home!), id)
    assert.ok(own().whole && !own().limits.length && !own().trouble)
    assert.equal(names().length, 3)
    await ask('codex')
    assert.ok(!view('codex').limits.length && !view('codex').trouble)
    // What was known stays when nothing can be read.
    flag('usage', 'broken')
    await ask()
    assert.deepEqual([view().trouble, names().length], ['limitUnread', 3])
    // A new login ends the question of the one before, together with what it started.
    flag('usage', 'wait')
    const waiting = ask()
    await until(() => questions(root).at(-1)!.pids.length === 2)
    assert.equal(view().asking, true)
    const before = told.changes
    assert.equal(
      await manager.actions.aiAccount[1]({
        change: { action: 'login', provider: 'claude', id: 'default', again: true }
      }),
      true
    )
    await waiting
    assert.ok(told.changes > before)
    assert.deepEqual([view().asking, view().trouble, names()], [false, undefined, []])
    await until(() => !questions(root).at(-1)!.pids.some(alive))
    // So does quitting.
    const left = ask()
    const count = questions(root).length
    await until(() => questions(root).length > count && questions(root).at(-1)!.pids.length === 2)
    await manager.close()
    await left
    await until(() => !questions(root).at(-1)!.pids.some(alive))
    await ask()
    assert.equal(questions(root).length, count + 1)
    assert.ok(s.get('select 1'))
    void act
  })
)
test('after an answer, the process that gave it is asked, but never for another account', patient, () =>
  signing(async ({ root, s }) => {
    const part = { unit: 'plan' as const, id: 'session', remaining: 40, low: false, blocked: false }
    let answer: (x: { limits: (typeof part)[] } | null) => void = () => undefined
    let asked = 0
    const usage = () => {
      asked++
      return new Promise<{ limits: (typeof part)[] } | null>((ok) => (answer = ok))
    }
    const manager = accounts(
      s,
      () => ({}),
      () => ({}),
      undefined,
      { changed: () => undefined, replaced: () => undefined, usage }
    )
    const sid = Number(s.project(root))
    s.run("update threads set provider='claude' where id=?", sid)
    const reply = () =>
      manager.prepare(s.thread(sid), 0).finish({ task: { id: 1, sid }, result: {} } as never)
    const mine = () =>
      manager.summary(null, []).list.find((x) => x.provider === 'claude' && x.id === 'default')!
    reply()
    await until(() => asked === 1)
    answer({ limits: [part] })
    await until(() => !mine().asking)
    assert.deepEqual([mine().limits[0].remaining, mine().state, questions(root).length], [40, 'readyAI', 0])
    // The next answer comes within the same minute.
    reply()
    assert.equal(asked, 1)
    const own = String(
      await manager.actions.aiAccount[1]({
        change: { action: 'add', provider: 'claude', name: 'Own', color: '#168770', kind: 'work' }
      })
    )
    s.set('ai.thread:claude:' + sid, own)
    reply()
    await until(() => asked === 2)
    s.set('ai.last:' + sid, 'default')
    answer({ limits: [{ ...part, remaining: 1 }] })
    const other = () => manager.summary(null, []).list.find((x) => x.id === own)!
    await until(() => !other().asking)
    assert.deepEqual([other().limits.length, mine().limits[0].remaining], [0, 40])
    // Quitting does not wait for a process that says nothing.
    s.run("update threads set provider='codex' where id=?", sid)
    reply()
    await until(() => asked === 3)
    const start = Date.now()
    await manager.close()
    assert.ok(Date.now() - start < 2000)
  })
)
const added = (manager: ReturnType<typeof accounts>, name: string, provider = 'claude') =>
  manager.actions.aiAccount[1]({
    change: { action: 'add', provider, name, color: '#168770', kind: 'work' }
  }) as Promise<string>
const askLeft = (manager: ReturnType<typeof accounts>, auto = true, provider = 'claude', id = 'default') =>
  manager.actions.aiAccount[1]({ change: { action: 'quota', provider, id, auto } })
const names = (s: ReturnType<typeof open>) =>
  (s.read('ai.registrations', []) as { name: string; removed: boolean }[]).map(
    (x) => x.name + (x.removed ? ' removed' : '')
  )
test('taking accounts away waits for nobody else and keeps what was added meanwhile', patient, () =>
  signing(async ({ root, s, manager, flag }) => {
    const [b, c, d] = [await added(manager, 'B'), await added(manager, 'C'), await added(manager, 'D')]
    flag('login')
    flag('usage', 'wait')
    for (const id of ['default', b, c, d]) void askLeft(manager, true, 'claude', id)
    await until(() => questions(root).length === 1)
    const manage = (id: string, mode: 'remove' | 'erase') =>
      manager.actions.aiAccount[1]({ change: { action: 'manage', id, mode } })
    const start = Date.now()
    await Promise.all([manage(b, 'remove'), added(manager, 'E'), manage(c, 'erase'), manage(d, 'erase')])
    const took = Date.now() - start
    assert.deepEqual(names(s), ['B removed', 'E'])
    assert.ok(took < 3000, 'waited for another account')
    // The question of the others goes on, and no second one of this program runs beside it.
    assert.equal(questions(root).length, 1)
    await manager.close()
  })
)
test('somebody who signs in by hand sees what is left at once', patient, () =>
  signing(async ({ root, manager, view, flag }) => {
    await askLeft(manager)
    await until(() => view().state === 'loginAI' && !view().asking)
    assert.deepEqual([view().trouble, view().limits.length, questions(root).length], [undefined, 0, 0])
    flag('login')
    assert.equal(await manager.actions.checkAI[1]({ provider: 'claude', id: 'default' }), 'readyAI')
    await until(() => view().limits.length === 3)
    assert.equal(questions(root).length, 1)
    // Out and in again within the same minute is another login.
    flag('login', null)
    assert.equal(await manager.actions.checkAI[1]({ provider: 'claude', id: 'default' }), 'loginAI')
    assert.deepEqual([view().limits.length, view().plan, view().seen], [0, undefined, undefined])
    flag('login')
    await askLeft(manager, false)
    assert.equal(view().limits.length, 3)
    assert.equal(questions(root).length, 2)
    await manager.close()
  })
)
test('another person who signed in elsewhere never sees the values of the one before', patient, () =>
  signing(async ({ root, s, manager, view, flag, told }) => {
    flag('login')
    flag('who', 'first@example.org')
    await askLeft(manager, false)
    assert.equal(view().limits.length, 3)
    const check = () => manager.actions.checkAI[1]({ provider: 'claude', id: 'default' })
    await check()
    assert.equal(view().limits.length, 3)
    flag('usage', 'broken')
    flag('who', 'second@example.org')
    await check()
    await until(() => questions(root).length === 2 && !view().asking)
    assert.deepEqual([view().limits.length, view().trouble], [0, 'limitUnread'])
    // What still runs with the earlier login begins again, but its work in the background is not ended for that.
    assert.deepEqual([told.uses!(Number(s.project(root))), told.ends!(1)], [false, false])
    s.db.exec('pragma wal_checkpoint(truncate)')
    for (const file of fs.readdirSync(root).filter((x) => x.startsWith('db')))
      assert.ok(!fs.readFileSync(path.join(root, file)).includes('example.org'), file)
    assert.ok(!JSON.stringify(manager.summary(null, [])).includes('example.org'))
    await manager.close()
  })
)
test('what is over or cannot be read does not turn into a login without a plan', patient, () =>
  signing(async ({ s, view }) => {
    const row = { unit: 'primary', id: 'codex:primary', remaining: 40, low: false, blocked: false }
    const told = (limits: unknown[]) => {
      s.set('ai.limits:codex:default', { seen: 5, whole: 5, limits })
      return [view('codex').whole, view('codex').limits.length]
    }
    assert.deepEqual(told([{ ...row, reset: 5 }]), [false, 0])
    assert.deepEqual(told([{ ...row, unit: 'later' }]), [false, 0])
    assert.deepEqual(told([row]), [true, 1])
    assert.deepEqual(told([]), [true, 0])
  })
)
test('Amp is never asked by itself', patient, () =>
  signing(async ({ root, manager }) => {
    double(root, 'amp')
    await askLeft(manager, true, 'amp')
    const amp = manager.summary(null, ['amp']).list.find((x) => x.provider === 'amp')!
    assert.deepEqual([amp.asking, amp.trouble, amp.whole, amp.tells], [false, undefined, false, 'ask'])
  })
)
test('a login in the middle of an answer leaves nothing of the process that gave it', patient, () =>
  signing(async ({ root, s, flag, view: _ }) => {
    let asked = 0
    const manager = accounts(
      s,
      () => ({}),
      () => ({}),
      undefined,
      {
        changed: () => undefined,
        replaced: () => undefined,
        usage: async () => {
          asked++
          return {
            plan: 'Old',
            limits: [{ unit: 'plan', id: 'session', remaining: 1, low: true, blocked: false }]
          }
        }
      }
    )
    const view = () =>
      manager.summary(null, []).list.find((x) => x.provider === 'claude' && x.id === 'default')!
    const sid = Number(s.project(root))
    s.run("update threads set provider='claude' where id=?", sid)
    flag('login', 'old')
    flag('browser')
    const login = manager.actions.aiAccount[1]({
      change: { action: 'login', provider: 'claude', id: 'default', again: true }
    })
    await until(() => !!view().login?.code)
    const turn = manager.prepare(s.thread(sid), 0)
    await manager.actions.aiAccount[1]({
      change: { action: 'loginCode', provider: 'claude', id: 'default', code: 'good#code' }
    })
    assert.equal(await login, true)
    turn.finish({ task: { id: 1, sid }, result: {} } as never)
    await until(() => view().limits.length > 0)
    assert.deepEqual([asked, view().plan, view().limits.length], [0, 'Max', 3])
    await manager.close()
  })
)
test('work in the background only ends with a login after somebody agreed to it', patient, () =>
  signing(async ({ root, s, manager, view, flag, told }) => {
    flag('login', 'old')
    const sid = Number(s.project(root)),
      other = Number(s.create(s.thread(sid).project, 'claude'))
    s.run("update threads set provider='claude'")
    told.beside = [sid, sid]
    assert.deepEqual([view().beside, view('codex').beside], [2, 0])
    const login = (beside?: number) =>
      manager.actions.aiAccount[1]({
        change: { action: 'login', provider: 'claude', id: 'default', again: true, beside }
      })
    await assert.rejects(login(), /Account beside/)
    await assert.rejects(login(1), /Account beside/)
    assert.equal(fs.readFileSync(path.join(root, 'login'), 'utf8'), 'old')
    flag('browser')
    const going = login(2)
    await until(() => view().login?.step === 'open')
    // Nobody was asked about what began since.
    told.beside.push(other)
    await manager.actions.aiAccount[1]({
      change: { action: 'loginCode', provider: 'claude', id: 'default', code: 'good#code' }
    })
    assert.equal(await going, true)
    assert.deepEqual([told.uses!(other), told.ends!(sid), told.ends!(other)], [true, true, false])
    const own = await added(manager, 'Own')
    s.set('ai.last:' + sid, own)
    await assert.rejects(
      manager.actions.aiAccount[1]({ change: { action: 'manage', id: own, mode: 'erase' } }),
      /Account open/
    )
  })
)
test('a part that comes with an answer does not make the other ones look new', patient, () =>
  signing(async ({ root, s, manager, view, flag }) => {
    flag('login')
    await askLeft(manager, false)
    const before = view().seen!
    await new Promise((ok) => setTimeout(ok, 30))
    const sid = Number(s.project(root))
    s.run("update threads set provider='claude' where id=?", sid)
    const fresh = { unit: 'plan' as const, id: 'session', remaining: 50, low: false, blocked: false }
    manager.draft(s.thread(sid)).limits([fresh])
    assert.deepEqual([view().seen, view().limits[0].remaining], [before, 50])
    const rest = view().limits.slice(1)
    manager.draft(s.thread(sid)).limits(rest.map((v) => ({ ...v, at: undefined })))
    assert.ok(view().seen! > before)
  })
)
test(
  'an early Antigravity is never asked, and nothing stored by other versions breaks the window',
  patient,
  () =>
    signing(async ({ root, s, manager, view }) => {
      double(root, 'agy', 'early')
      await manager.actions.aiAccount[1]({
        change: { action: 'quota', provider: 'antigravity', id: 'default' }
      })
      const agy = manager.summary(null, ['antigravity']).list.find((x) => x.provider === 'antigravity')!
      assert.deepEqual([agy.trouble, questions(root).length], ['limitOld', 0])
      const key = 'ai.limits:claude:default'
      const reset = Date.now() + 1e6
      s.set(key, {
        seen: 5,
        limits: [
          { unit: 'claude', low: false, blocked: false, reset },
          { unit: 'primary', remaining: 9, low: true, blocked: false, reset },
          { unit: 'later', remaining: 1, low: true, blocked: false },
          { unit: 'plan', id: 'session', minutes: 300, remaining: 50, low: false, blocked: false, reset: 10 },
          { unit: 'requests', remaining: 50, low: false, blocked: false, reset: 10 }
        ]
      })
      assert.deepEqual(
        view().limits.map((v) => v.unit),
        ['primary', 'plan']
      )
      // Something that is left out does not mean that there is no plan.
      s.set(key, { seen: 5, limits: [{ unit: 'claude', low: false, blocked: false, reset }] })
      assert.deepEqual([view().limits.length, view().seen, view().whole], [0, 5, false])
      for (const broken of [null, 5, 'x', { limits: 5 }, []]) {
        s.set(key, broken)
        assert.deepEqual(view().limits, [])
      }
    })
)
test('the command for a terminal signs in to the account it belongs to', patient, () =>
  signing(async ({ root, manager, view }) => {
    assert.equal(view().command, 'claude auth login')
    assert.equal(view('codex').command, 'codex login')
    const id = String(
      await manager.actions.aiAccount[1]({
        change: { action: 'add', provider: 'codex', name: 'Own', color: '#168770', kind: 'work' }
      })
    )
    const added = manager.summary(null, []).list.find((x) => x.id === id)!
    const place = path.join(fs.realpathSync(root), 'ai-profiles', id)
    const given = `CODEX_HOME='${place}'`
    assert.equal(added.command, windows ? `$env:${given}; codex login` : given + ' codex login')
  })
)

test('API registrations bind keys to their original endpoint and report only account category', async () => {
  const s = open(':memory:')
  try {
    const vault = new Map<string, string>()
    const identities = accounts(
      s,
      () => ({}),
      () => ({ key: 'unselected' }),
      {
        seal(value) {
          const handle = crypto.randomUUID()
          vault.set(handle, value)
          return handle
        },
        unseal(handle) {
          return vault.get(handle)!
        }
      }
    )
    const sid = Number(s.project(process.cwd()))
    s.run("update threads set provider='OpenAI' where id=?", sid)
    const t = s.thread(sid)
    const apply = identities.actions.aiAccount[1]
    const key = crypto.randomUUID(),
      name = 'Hidden label'
    const id = String(
      await apply({
        change: { action: 'add', kind: 'work', provider: 'OpenAI', color: '#168770', name, key }
      })
    )
    await apply({ change: { action: 'select', scope: 'folder', sid, provider: 'OpenAI', id } })
    s.set('OpenAI', { url: 'https://example.org/chat' })
    const profile = identities.draft(t)
    assert.equal(profile.settings.key, key)
    assert.equal(profile.settings.url, apis.OpenAI)
    assert.equal(profile.kind, 'work')
    assert.equal(JSON.stringify(s.all('select * from settings')).includes(key), false)
    const release = profile.acquire()
    await assert.rejects(apply({ change: { action: 'manage', id, mode: 'erase' } }), /Account open/)
    release()
    profile.record(undefined, { usage: { input_tokens: 13, output_tokens: 7 } })
    const state = identities.summary(t, [])
    const account = state.list.find((a) => a.id === id)!
    assert.equal(account.totals[0].tokens, 20)
    assert.equal(account.totals[0].cost, null)
    assert.equal(JSON.stringify(state).includes(key), false)
    const { receipt } = require('../dist/main/organization/org')
    const event = receipt(
      {
        task: { accountKind: profile.kind, body: 'private' },
        t,
        state: 'done',
        result: {},
        reply: '',
        duration: 20
      },
      false
    )
    assert.equal(event.accountKind, 'work')
    for (const field of [id, key, name, 'private']) assert.ok(!JSON.stringify(event).includes(field))
    await apply({ change: { action: 'manage', id, mode: 'erase' } })
    assert.throws(() => identities.draft(t), /Choose account/)
  } finally {
    s.db.close()
  }
})
test('scheduled rate limits do not cause an automatic retry', async () => {
  const s = open(':memory:')
  try {
    const sid = Number(s.project(process.cwd()))
    s.run("update threads set provider='OpenAI' where id=?", sid)
    const scheduler = jobs(s)
    scheduler.actions.schedule[1]({
      sid,
      kind: 'once',
      expr: new Date(Date.now() + 5000).toISOString(),
      body: 'wait',
      catchup: true,
      zone: 'UTC'
    })
    scheduler.tick(Date.now() + 5100)
    const r = runner(s, () => {}, {
      execute: async (options) => {
        options.limits?.([{ unit: 'http', low: true, blocked: true }])
        throw Error('HTTP 429')
      },
      finish: scheduler.finish
    })
    r.resume()
    while (r.active.size) await new Promise((ok) => setTimeout(ok, 5))
    assert.equal(s.all('select id from tasks').length, 1)
    assert.equal(s.get<{ state: string }>('select state from tasks').state, 'failed')
  } finally {
    s.db.close()
  }
})
test('only what stops this model keeps a schedule from trying again', async () => {
  const week = { unit: 'plan' as const, minutes: 10080, remaining: 0, low: true, blocked: true }
  for (const [model, items, retries] of [
    ['claude-sonnet-5-6', [{ ...week, name: 'Fable' }], true],
    ['claude-fable-5-2', [{ ...week, name: 'Fable' }], false],
    ['', [{ ...week, name: 'Fable' }], true],
    ['', [{ ...week, name: 'Fable', refused: true }], false],
    ['gpt-5.3-codex', [{ ...week, name: 'GPT-5.3-Codex-Spark' }], true],
    ['', [week], false]
  ] as const) {
    const s = open(':memory:')
    try {
      const sid = Number(s.project(process.cwd()))
      s.run("update threads set provider='OpenAI',model=? where id=?", model, sid)
      const scheduler = jobs(s)
      scheduler.actions.schedule[1]({
        sid,
        kind: 'once',
        expr: new Date(Date.now() + 5000).toISOString(),
        body: 'wait',
        catchup: true,
        zone: 'UTC'
      })
      scheduler.tick(Date.now() + 5100)
      const r = runner(s, () => {}, {
        execute: async (options) => {
          options.limits?.([...items])
          throw Error('Closed')
        },
        finish: scheduler.finish
      })
      r.resume()
      while (r.active.size) await new Promise((ok) => setTimeout(ok, 5))
      assert.equal(s.all('select id from tasks').length, retries ? 2 : 1, model + JSON.stringify(items))
    } finally {
      s.db.close()
    }
  }
})
