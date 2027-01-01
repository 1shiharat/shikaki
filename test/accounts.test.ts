const { test } = require('node:test') as typeof import('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const { double } = require('./aiDouble.ts')
const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
const { accounts } = require('../dist/main/agents/accounts') as typeof import('../main/agents/accounts')
const { runner } = require('../dist/main/sessions/runner') as typeof import('../main/sessions/runner')
const { jobs } = require('../dist/main/sessions/jobs') as typeof import('../main/sessions/jobs')
const { apiLimits, claudeLimit } =
  require('../dist/main/agents/limits') as typeof import('../main/agents/limits')
const { apis } = require('../dist/shared/apis')
test(
  'isolated CLI homes, threads, jobs, terminals, worktrees, limits and removal',
  { skip: process.platform === 'win32', timeout: 60000 },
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
      await apply({ change: { action: 'login', provider: 'claude', id: a } })
      assert.equal(await check(), 'readyAI')
      const logged = JSON.parse(fs.readFileSync(path.join(root, 'login'), 'utf8'))
      assert.equal(path.basename(logged.home), a)
      assert.deepEqual(logged.args, ['auth', 'login', '--claudeai'])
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
      await assert.rejects(apply({ change: { action: 'manage', id: a, mode: 'erase' } }), /busy/)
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
        assert.equal(fs.statSync(row.home).mode & 0o777, 0o700)
      }
      r.enqueue(first, 'handover')
      await done()
      assert.equal(events().at(-1).prompt, 'handover')
      assert.equal(path.basename(events().at(-1).home), b)
      assert.ok(!events().at(-1).args.includes('--resume'))
      await select(first, null)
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
      const terminal = manager.terminal(s.thread(child))
      assert.equal(path.basename(terminal.env.CODEX_HOME!), c)
      assert.equal(terminal.env.OPENAI_API_KEY, undefined)
      terminal.release()
      await apply({ change: { action: 'quota', provider: 'codex', id: c } })
      const list = manager.summary(s.thread(first), []).list
      assert.equal(list.find((v) => v.id === c)?.limits[0].remaining, 9)
      const claude = list.find((v) => v.id === a)!
      assert.equal(claude.limits[0].remaining, 6)
      for (const total of claude.totals) assert.deepEqual({ ...total }, { calls: 2, tokens: 10, cost: 0.04 })
      assert.ok(!JSON.stringify(list).includes('private status'))
      await apply({ change: { action: 'work', sid: first, enabled: true } })
      assert.throws(() => manager.terminal(s.thread(second)), /Policy/)
      r.enqueue(second, 'denied')
      await done()
      assert.equal(events().length, 5)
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
    await assert.rejects(apply({ change: { action: 'manage', id, mode: 'erase' } }), /busy/)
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
