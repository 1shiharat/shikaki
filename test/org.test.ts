const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict')
const { open } = require('../dist/main/storage/store.js'),
  { organization, defaults, receipt, csv } = require('../dist/main/organization/org.js')
const url = process.env.TEST_DATABASE_URL
test('metadata never contains prompts or paths by default', () => {
  const event = receipt(
    {
      task: { body: 'sensitive' },
      t: { root: 'sensitive', project: 1 },
      state: 'done',
      result: {},
      reply: 'sensitive'
    },
    false
  )
  assert.ok(!JSON.stringify(event).includes('sensitive'))
  assert.match(csv([{ value: '=1' }]), /"'=1"/)
})
test('desktop organization, disconnected retry and policy', { skip: !url }, async () => {
  const s = open(':memory:'),
    org = organization({ s, events: () => {}, keys: { seal: (v: string) => v, unseal: (v: string) => v } })
  require('./fixtureTrust.ts')(s, process.cwd())
  const act = (key: string, p = {}) => org.actions[key][1](org.actions[key][0].parse(p))
  await act('connect', { kind: 'PostgreSQL', action: 'migrate', url })
  await act('connect', { kind: 'PostgreSQL', action: 'register', url, name: 'Desk', person: 'User' })
  const policy = {
    ...defaults,
    providers: ['local'],
    schedule: false,
    plugins: false,
    instructions: 'Test',
    warning: 50,
    days: 21
  }
  const [, saved, latest] = await Promise.all([act('report'), act('policy', { policy }), act('report')])
  assert.equal(saved.policy.instructions, policy.instructions)
  assert.equal(latest.policy.instructions, policy.instructions)
  assert.equal(org.policyNow().instructions, policy.instructions)
  assert.throws(() => org.guard({ root: process.cwd(), provider: 'local' }, { job: 1 }))
  assert.throws(() => org.guard({ root: process.cwd(), provider: 'codex' }, {}))
  const task = { body: 'secret' },
    t = { root: process.cwd(), provider: 'local', project: 1 }
  org.guard(t, task)
  const c = s.read('connection')
  s.set('connection', '{}')
  org.finish({ task, t, result: {}, reply: 'secret', state: 'done', duration: 1 })
  await new Promise((ok) => setTimeout(ok, 80))
  assert.equal(org.summary().org.pending, 1)
  s.set('connection', c)
  await org.sync()
  await org.sync()
  assert.equal(org.summary().org.pending, 0)
  assert.equal((await act('report')).rows[0].calls, 1)
  const id = org.summary().org.org
  await act('membership', { id: null })
  assert.equal(org.summary().org, null)
  await act('connect', { kind: 'PostgreSQL', action: 'register', url, name: 'Second', person: 'Other' })
  assert.notEqual(id, org.summary().org.org)
  await act('membership', { id })
  assert.equal(org.summary().org.org, id)
  assert.equal((await act('report')).rows[0].calls, 1)
  act('disconnect')
  assert.equal(org.summary().memberships.length, 1)
  assert.equal(org.summary().org, null)
})

test('a hard budget stops the next run', () => {
  const s = open(':memory:')
  require('./fixtureTrust.ts')(s, process.cwd())
  s.set('org', {
    org: crypto.randomUUID(),
    version: 1,
    name: 'Sample',
    person: 'Owner',
    access: 'owner',
    spent: 4,
    policy: { ...defaults, budget: 4 }
  })
  const org = organization({ s, events: () => {} })
  assert.throws(() => org.guard({ root: process.cwd(), provider: 'local' }, {}), /Policy/)
  s.db.close()
})

test('Switching profiles refreshes offline grants and rejects identity changes', async (t) => {
  const db = open(':memory:')
  const id = crypto.randomUUID(),
    self = crypto.randomUUID()
  let response: Record<string, unknown> = {
    org: id,
    self,
    version: 1,
    schema: 2,
    name: 'Example',
    person: 'Example',
    access: 'owner',
    team: '',
    policy: {},
    layers: [],
    rights: ['use'],
    library: []
  }
  const server = require('node:http').createServer((_req: unknown, res: import('node:http').ServerResponse) =>
    res.end(JSON.stringify(response))
  )
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  t.after(() => {
    server.close()
    db.db.close()
  })
  const url = 'http://127.0.0.1:' + server.address().port
  db.set('memberships', {
    [id]: {
      name: 'Example',
      connection: JSON.stringify({ kind: 'Gateway', device: crypto.randomUUID(), url })
    }
  })
  db.set('library:' + id, ['old'])
  const manager = organization({
    s: db,
    events: () => {},
    keys: { seal: (value: string) => value, unseal: (value: string) => value }
  })
  const activate = manager.actions.membership[1]
  await activate({ id })
  assert.deepEqual(db.read('library:' + id), [])
  response = { ...response, self: crypto.randomUUID() }
  await assert.rejects(manager.perform('report'))
  response = { ...response, self, org: crypto.randomUUID() }
  await assert.rejects(manager.perform('report'))
  assert.equal(db.read('org').org, id)
  await activate({ id: null })
  response = { version: 1, revoked: true }
  await assert.rejects(activate({ id }))
  assert.deepEqual(db.read('memberships'), {})
})

test('only verified sync clears a denial and outage grace survives restart', async (t) => {
  const s = open(':memory:')
  require('./fixtureTrust.ts')(s, process.cwd())
  const state = {
    org: crypto.randomUUID(),
    self: crypto.randomUUID(),
    version: 1,
    schema: 2,
    name: 'Orbit',
    person: 'Sky',
    access: 'owner',
    policy: {},
    layers: [],
    rights: ['use'],
    library: []
  }
  let status = 200
  const server = require('node:http').createServer(
    (_req: unknown, res: import('node:http').ServerResponse) => {
      if (!status) res.destroy()
      else res.writeHead(status).end(JSON.stringify(state))
    }
  )
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  t.after(() => {
    server.close()
    s.db.close()
  })
  const start = () =>
    organization({ s, events: () => {}, keys: { seal: (v: string) => v, unseal: (v: string) => v } })
  let manager = start()
  const action = manager.actions.connect
  await action[1](
    action[0].parse({ kind: 'Gateway', url: 'http://127.0.0.1:' + server.address().port, action: 'register' })
  )
  const guard = () => manager.guard({ root: process.cwd(), provider: 'local' }, {})
  const now = Date.now()
  const clock = t.mock.method(Date, 'now', () => now)
  for (const code of [503, 429, 0]) {
    status = code
    await manager.sync()
    assert.doesNotThrow(guard)
  }
  clock.mock.mockImplementation(() => now + 86400001)
  manager = start()
  assert.throws(guard, /Policy/)
  status = 200
  await manager.sync()
  assert.doesNotThrow(guard)
  status = 403
  await manager.sync()
  assert.throws(guard, /Policy/)
  status = 503
  await manager.sync()
  assert.throws(guard, /Policy/)
  status = 200
  await manager.sync()
  assert.doesNotThrow(guard)
})

test('sync isolates unreadable records and applies demotion on the same request', async (t) => {
  const s = open(':memory:')
  require('./fixtureTrust.ts')(s, process.cwd())
  const state = {
    org: crypto.randomUUID(),
    self: crypto.randomUUID(),
    version: 1,
    schema: 2,
    name: 'Orbit',
    person: 'Sky',
    access: 'owner',
    policy: {},
    layers: [],
    rights: ['use'],
    library: []
  }
  const requests: unknown[][] = []
  const server = require('node:http').createServer(
    async (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => {
      let text = ''
      for await (const part of req) text += part
      const { action, p } = JSON.parse(text)
      if (action === 'sync') requests.push(p.events)
      res.end(
        JSON.stringify(
          action === 'sync'
            ? {
                ...state,
                access: 'viewer',
                policy: { instructions: 'Updated' },
                rights: ['read'],
                skipped: p.events.length
              }
            : state
        )
      )
    }
  )
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  t.after(() => {
    server.close()
    s.db.close()
  })
  const manager = organization({
    s,
    events: () => {},
    keys: { seal: (v: string) => v, unseal: (v: string) => v }
  })
  const action = manager.actions.connect
  const join = () =>
    action[1](
      action[0].parse({
        kind: 'Gateway',
        url: 'http://127.0.0.1:' + server.address().port,
        action: 'register'
      })
    )
  // A server of another version is named as the reason, and nobody joins it halfway.
  state.version = 2
  await assert.rejects(join(), /Schema version mismatch/)
  assert.equal(manager.summary().org, null)
  state.version = 1
  await join()
  for (const value of ['{', 'null', JSON.stringify({ id: 'pending', content: { prompt: 'private' } })])
    s.run('insert into outbox values(?,?,?)', crypto.randomUUID(), state.org, value)
  await manager.sync()
  assert.deepEqual(requests, [[{ id: 'pending' }]])
  assert.equal(manager.summary().org.pending, 0)
  assert.equal(manager.summary().org.skipped, 3)
  assert.equal(manager.policyNow().instructions, 'Updated')
  assert.throws(() => manager.guard({ root: process.cwd(), provider: 'local' }, {}), /Policy/)
  await manager.sync()
  assert.equal(manager.summary().org.skipped, 3)
})

test('desktop follows the documented sync responses for queued events and secrets', async (t) => {
  const s = open(':memory:')
  require('./fixtureTrust.ts')(s, process.cwd())
  const state = {
    org: crypto.randomUUID(),
    self: crypto.randomUUID(),
    version: 1,
    schema: 2,
    name: 'Orbit',
    person: 'Sky',
    access: 'owner',
    policy: {},
    layers: [],
    rights: ['use'],
    library: []
  }
  let decision: { status: number; action: string } | undefined
  let probes = 0
  const server = require('node:http').createServer(
    async (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => {
      let text = ''
      for await (const part of req) text += part
      const { p } = JSON.parse(text)
      if (!decision) return res.end(JSON.stringify(state))
      if (!p.events.length) {
        probes++
        return res.end(JSON.stringify({ ...state, policy: { instructions: 'probe' } }))
      }
      res.writeHead(decision.status).end(JSON.stringify({ version: 1, revoked: true }))
    }
  )
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  t.after(() => {
    server.close()
    s.db.close()
  })
  const keys = { seal: (v: string) => v, unseal: (v: string) => v }
  const manager = organization({ s, events: () => {}, keys })
  const action = manager.actions.connect
  await action[1](
    action[0].parse({ kind: 'Gateway', url: 'http://127.0.0.1:' + server.address().port, action: 'register' })
  )
  const links = require('../dist/main/integrations/accounts').connections(s, {
    ...keys,
    unseal: () => {
      throw Error('Credentials accessed')
    }
  })
  const config = require('../dist/shared/integrations/catalog').connection.parse({
    service: 'webhook',
    name: 'Example',
    target: 'Room',
    base: 'https://example.org',
    allowWrite: true
  })
  const add = async (organization: boolean) =>
    (
      await links.configure({
        command: { action: 'save', config, credentials: { key: 'sample', secret: '' }, organization }
      })
    )[0].id
  const personal = await add(false),
    work = await add(true)
  for (const id of [personal, work]) {
    s.set('letters:' + id, [])
    s.set('inbox:' + id + ':history', 'message')
  }
  await manager.actions.membership[1]({ id: null })
  await manager.actions.membership[1]({ id: state.org })
  s.set('toolKey:' + state.org + 'old', 'sample')
  s.set('toolKey:personal' + 'old', 'personal')
  const guard = () => manager.guard({ root: process.cwd(), provider: 'local' }, { job: 1 })
  const blockedIntegration = async () => {
    assert.equal(manager.summary().org.blocked, true)
    assert.throws(() => links.account(work), /Disconnected/)
    await assert.rejects(links.read(work), /Disconnected/)
    await assert.rejects(links.send(work, 'Room', 'Text', 'receipt'), /Disconnected/)
    assert.equal(links.account(personal).id, personal)
    assert.throws(guard, /Policy/)
  }
  s.set('loginChecked:' + state.org, Date.now() - 86400001)
  await blockedIntegration()
  for (const rights of [[], ['read']]) {
    state.rights = rights
    await manager.sync()
    await blockedIntegration()
  }
  state.rights = ['use']
  const cases = require('./syncCases.ts')
  for (const name of ['malformed', 'denied', 'unavailable', 'limited', 'revoked']) {
    decision = undefined
    await manager.sync()
    assert.doesNotThrow(guard)
    s.run('insert into outbox values(?,?,?)', name, state.org, JSON.stringify({ id: name }))
    decision = cases[name] as { status: number; action: string }
    probes = 0
    await manager.sync()
    assert.equal(probes, Number(decision.action === 'probe'), name)
    assert.equal(manager.summary().org.blocked, ['block', 'erase'].includes(decision.action))
    if (probes) assert.equal(manager.policyNow().instructions, 'probe')
    const blocked = ['block', 'erase'].includes(decision.action)
    if (blocked) await blockedIntegration()
    else assert.doesNotThrow(guard)
    assert.equal(
      links.list().some((a: { id: string }) => a.id === work),
      !blocked,
      name
    )
    assert.equal(manager.summary().org.pending, Number(decision.action !== 'erase'))
    assert.equal(!!s.read('memberships')[state.org], decision.action !== 'erase')
    if (decision.action === 'erase') {
      const restarted = organization({ s, events: () => {}, keys })
      assert.throws(() => restarted.guard({ root: process.cwd(), provider: 'local' }, {}), /Policy/)
    }
    for (const key of [
      'connection',
      'grant:' + work,
      'letters:' + work,
      'inbox:' + work + ':history',
      'toolKey:' + state.org + 'old'
    ])
      assert.equal(s.read(key) != null, decision.action !== 'erase', key)
    for (const key of [
      'grant:' + personal,
      'letters:' + personal,
      'inbox:' + personal + ':history',
      'toolKey:personalold'
    ])
      assert.ok(s.read(key) != null, key)
  }
})
