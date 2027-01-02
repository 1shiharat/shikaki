const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const assert: typeof import('node:assert/strict') =
  require('node:assert/strict') as typeof import('node:assert/strict')
const { spawn, execFileSync } = require('node:child_process') as typeof import('node:child_process')
const { _electron } = require('playwright') as typeof import('playwright')
const directory = process.env.TEST_PDO_DIR!
const bootstrap = crypto.randomUUID()
type Registration = {
  preset: null | { source: string; value: { target: string; mapping: string } }
  application: null | { clientId: string; callback: string }
  authorize: string
  exchange: unknown
  library: unknown
  valid: boolean
  shared: { due: number; owner: string; state: string; id: string }[]
  statistics: { rows: { calls: number; active: number }[]; hidden: boolean }
  revoked?: boolean
  created: string
  people: { id: string }[]
  links: string[]
  device: string
  org: string
  self: string
  access: string
  invite: string
  rows: { calls: number; cost: number | null }[]
  devices: unknown[]
  version: number
}
async function contract(base: string, claim: string) {
  let count = 0
  async function rpc(action: string, device: string, p: object = {}, denied = false): Promise<Registration> {
    const response = await fetch(base + '/rpc', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action, p: { device, ...p } })
    })
    assert.equal(response.status, denied ? 403 : 200, action + ' ' + response.status)
    count++
    if (denied) return {} as Registration
    const data = (await response.json()) as Registration
    assert.equal(data.version, 1)
    return { ...data, device }
  }
  const root = crypto.randomUUID()
  await rpc('register', root, { name: 'Orbit', person: 'Owner' }, true)
  const owner = await rpc(
    'register',
    root,
    claim ? { invite: claim } : { name: 'Orbit', person: 'Owner', bootstrap }
  )
  assert.equal(owner.access, 'owner')
  const app = (await rpc('connectorApp', root, { service: 'slack' })).application
  assert.equal(app?.clientId, claim ? 'studio' : undefined)
  if (app) {
    assert.deepEqual(Object.keys(app).sort(), ['base', 'callback', 'clientId', 'read', 'write'])
    assert.equal(app.callback, 'https://example.org/oauth')
    const account = crypto.randomUUID()
    const start = await rpc('grant', root, {
      account,
      service: 'slack',
      port: 49152,
      clientId: app.clientId,
      base: 'https://example.org/api',
      write: false
    })
    const query = new URL(start.authorize).searchParams
    assert.equal(query.get('redirect_uri'), app.callback)
    assert.equal(query.get('user_scope'), 'read')
    assert.equal(query.get('code_challenge_method'), 'S256')
    await rpc('unlink', root, { account })
  }

  const grant = await rpc('invite', root, { person: 'Example 🌱', access: 'member', team: 'Garden' })
  const member = await rpc('register', crypto.randomUUID(), { invite: grant.invite })
  assert.equal(member.org, owner.org)
  await rpc('register', crypto.randomUUID(), { invite: grant.invite }, true)
  await rpc('report', grant.invite, {}, true)
  const id = crypto.randomUUID()
  const offer = {
    id,
    packet: {
      version: 1,
      work: crypto.randomUUID(),
      id,
      from: owner.self,
      goal: 'Test',
      agent: 'local',
      progress: '',
      decisions: '',
      unresolved: '',
      files: ''
    },
    to: member.self,
    approver: owner.self
  }
  for (const extra of [
    { work: 'x'.repeat(36) },
    { extra: 'unknown' },
    { goal: '🙂'.repeat(2001) },
    { evidence: [] },
    { evidence: null },
    { evidence: [{ kind: 'other', value: 'ok' }] },
    { evidence: Array(21).fill({ kind: 'testing', value: 'ok' }) }
  ])
    await rpc('offer', root, { ...offer, packet: { ...offer.packet, ...extra } }, true)
  const handed = [{ kind: 'testing', value: '前の担当\n4 passed' }]
  const offered = await rpc('offer', root, { ...offer, packet: { ...offer.packet, evidence: handed } })
  assert.deepEqual((offered.exchange as any[])[0].packet.evidence, handed)
  assert.deepEqual((offered.exchange as any[])[0].evidence, [])
  await rpc('accept', root, { id, revision: 1 }, true)
  await rpc('accept', member.device, { id, revision: 1 })
  await rpc('accept', member.device, { id, revision: 1 }, true)
  await rpc('deliver', member.device, { id, revision: 2, packet: id, result: 'Done', evidence: [] }, true)
  const delivery = { id, revision: 2, packet: id, result: '確認\n完了' }
  for (const proof of [
    { kind: 'other', value: 'ok' },
    { kind: 'testing', value: '\n' },
    { kind: 'testing', value: 'ok', extra: 'unknown' }
  ])
    await rpc('deliver', member.device, { ...delivery, evidence: [proof] }, true)
  const evidence = [{ kind: 'testing', value: '試験\n' + '🙂'.repeat(1900) }]
  const result = await rpc('deliver', member.device, { ...delivery, evidence })
  const { sharedWork } = require('../../dist/core/work/handoff') as typeof import('../../core/work/handoff')
  const [review] = sharedWork.array().parse(result.exchange)
  assert.deepEqual(review.evidence, evidence)
  assert.equal(review.result, delivery.result)
  await rpc('decide', root, { id, revision: 3, approved: 'true' }, true)
  await rpc('decide', member.device, { id, revision: 3, approved: true }, true)
  await rpc('decide', root, { id, revision: 3, approved: true })
  const event = {
    id: crypto.randomUUID(),
    ts: new Date().toISOString(),
    input: 5,
    output: 2,
    duration: 21,
    provider: 'local',
    model: 'tiny',
    project: 'test',
    content: { prompt: 'private' }
  }
  for (let i = 0; i < 2; i++) await rpc('sync', member.device, { events: [event] })
  const report = await rpc('report', root)
  assert.equal(report.rows.length, 1)
  assert.equal(report.rows[0].calls, 1)
  assert.equal(report.rows[0].cost, null)
  assert.ok(!JSON.stringify(report).includes('private'))
  for (const action of ['policy', 'invite', 'revoke', 'purge', 'outcome', 'unknown'])
    await rpc(action, member.device, { id: owner.self, policy: {}, person: 'Peer', access: 'admin' }, true)
  await rpc('outcome', member.device, { id: event.id, value: 'coding' })
  await rpc('report', crypto.randomUUID(), {}, true)
  if (!claim) {
    const second = await rpc('register', crypto.randomUUID(), { name: 'Other', person: 'Other', bootstrap })
    assert.notEqual(second.org, owner.org)
    assert.equal((await rpc('report', second.device, { org: owner.org })).rows.length, 0)
    await rpc('revoke', second.device, { id: member.self }, true)
    await rpc('outcome', second.device, { id: event.id, value: 'testing' }, true)
  }
  const unit = async (name: string, parent = '') =>
    (await rpc('unit', root, { name, parent, kind: 'department' })).created
  const north = await unit('North'),
    south = await unit('South'),
    nested = await unit('Design', north)
  const custom = (await rpc('role', root, { name: 'Analyst', rights: ['read'] })).created
  async function enroll(access: string, id: string) {
    const invitation = await rpc('invite', root, { person: access, access, units: [id] })
    return rpc('register', crypto.randomUUID(), { invite: invitation.invite })
  }
  const here = await enroll('member', nested),
    there = await enroll('member', south)
  for (const role of ['owner', 'admin', 'lead', 'member', 'auditor', 'viewer', custom]) {
    const user = role === 'owner' ? owner : await enroll(role, north)
    const local = ['owner', 'admin', 'lead'].includes(role)
    const global = ['owner', 'admin'].includes(role)
    for (const [unit, target, can] of [
      [nested, here, local],
      [south, there, global]
    ] as const) {
      await rpc('unit', user.device, { name: 'Squad', parent: unit, kind: 'team' }, !can)
      await rpc('invite', user.device, { person: 'Invitee', units: [unit] }, !can)
      await rpc('assign', user.device, { ids: [target.self], access: 'member', units: [unit] }, !can)
      await rpc('scopeRules', user.device, { unit, rules: { version: 1 }, apply: false }, !can)
      await rpc('preset', user.device, { unit, service: 'slack' }, !can)
      await rpc('allocate', user.device, { unit, budget: 100, warning: 90, stop: false }, !can)
      await rpc('bulk', user.device, { entries: [{ person: 'Guest', units: [unit] }] }, !can)
      const visible = (await rpc('directory', user.device)).people.some((x) => x.id === target.self)
      assert.equal(
        visible,
        can || ['auditor', 'viewer'].includes(role) || (role === custom && unit === nested)
      )
    }
  }
  const date = new Date().toISOString().slice(0, 10)
  const query = { from: date, until: date, axis: 'org', mine: false, filters: {} }
  assert.equal((await rpc('statistics', root, query)).statistics.rows[0].calls, 1)
  await rpc('privacy', root, { minimum: 3 })
  assert.equal((await rpc('statistics', root, query)).statistics.hidden, true)
  assert.equal((await rpc('report', root)).rows.length, 0)
  assert.equal((await rpc('statistics', member.device, { ...query, mine: true })).statistics.rows.length, 1)
  await rpc('privacy', root, { minimum: 1 })
  const artifact = {
    name: 'Review',
    version: 1,
    kind: 'skill',
    description: 'Sample',
    body: 'Read the tests',
    permissions: ['instructions'],
    work: ''
  }
  const hash = require('node:crypto')
    .createHash('sha256')
    .update(JSON.stringify(Object.values(artifact)))
    .digest('hex')
  const publication = { hash, mode: 'recommended', audience: 'all', target: '', rollout: 100, stop: false }
  await rpc('propose', here.device, { artifact, hash })
  const outsider = await enroll('lead', south)
  assert.deepEqual((await rpc('library', outsider.device)).library, [])
  await rpc('publish', outsider.device, { ...publication, audience: 'department', target: south }, true)
  await rpc('publish', root, { ...publication, rollout: 0 })
  await rpc('feedback', here.device, { hash, rating: 0 }, true)
  await rpc('publish', here.device, publication, true)
  const { release } =
    require('../../dist/core/playbooks/library') as typeof import('../../core/playbooks/library')
  const published = release.array().parse((await rpc('publish', root, publication)).library)
  assert.equal(published[0].digest, hash)
  const enabled = release.array().parse((await rpc('feedback', here.device, { hash, rating: 0 })).library)
  assert.equal(enabled[0].installs, 1)
  await rpc('feedback', here.device, { hash, rating: 1 })
  await rpc('publish', root, { ...publication, stop: true })
  await rpc('feedback', here.device, { hash, rating: 1 }, true)
  const message = {
    scope: 'department',
    kind: 'inbox',
    unit: nested,
    owner: here.self,
    notify: here.self,
    due: 1,
    body: 'Example'
  }
  const shared = await rpc('share', here.device, message)
  assert.equal(shared.shared.length, 1)
  assert.equal((await rpc('shared', there.device)).shared.length, 0)
  await rpc('share', there.device, message, true)
  await rpc(
    'resolve',
    there.device,
    { schedule: false, id: shared.shared[0].id, revision: 1, state: 'done' },
    true
  )
  const colleague = await enroll('member', nested)
  const ticket = { schedule: false, id: shared.shared[0].id, revision: 1, state: 'done' }
  await rpc('resolve', here.device, { ...ticket, owner: there.self }, true)
  const moved = await rpc('resolve', here.device, { ...ticket, owner: colleague.self })
  assert.equal(moved.shared[0].owner, colleague.self)
  assert.equal(moved.shared[0].due, message.due)
  await rpc('resolve', colleague.device, ticket, true)
  await rpc('resolve', here.device, { ...ticket, revision: 2 }, true)
  const closed = await rpc('resolve', colleague.device, { ...ticket, revision: 2 })
  assert.equal(closed.shared[0].state, 'done')
  await rpc('history', here.device, {}, true)
  assert.ok((await rpc('history', root)).valid)
  const lead = await enroll('lead', north)
  const preset = { service: 'github', unit: '', value: { target: 'public', days: 10, mapping: '' } }
  const fields = JSON.stringify(['', 'id', 'user.login', 'issue_url', 'body', 'created_at'])
  await rpc('preset', root, { ...preset, value: { ...preset.value, mapping: fields } })
  assert.equal((await rpc('preset', member.device, { service: 'github' })).preset?.value.mapping, fields)
  await rpc(
    'preset',
    root,
    { ...preset, value: { ...preset.value, mapping: fields.replace('user.login', 'bad..key') } },
    true
  )
  await rpc('preset', root, preset)
  await rpc('preset', lead.device, preset, true)
  await rpc('preset', lead.device, { ...preset, unit: south }, true)
  await rpc('preset', here.device, { ...preset, unit: north }, true)
  await rpc('preset', root, { ...preset, value: { ...preset.value, key: 'test' } }, true)
  await rpc('preset', lead.device, { ...preset, unit: north, value: { ...preset.value, target: 'local' } })
  const read = async (device: string) =>
    (await rpc('preset', device, { service: 'github' })).preset?.value.target
  assert.equal(await read(here.device), 'local')
  assert.equal(await read(there.device), 'public')
  await rpc('preset', lead.device, { service: 'github', unit: north, value: null })
  assert.equal(await read(here.device), 'public')
  const restrict = { rules: { version: 1, models: ['tiny'] }, unit: nested, apply: true }
  await rpc('scopeRules', lead.device, { ...restrict, rules: { version: 1, budget: 'bad' } }, true)
  await rpc('scopeRules', lead.device, { ...restrict, rules: { version: 1, allow: true } }, true)
  // Both servers know every rule the app does.
  const every = { version: 1, network: false, personal: false, full: false, browser: false, budget: 5 }
  await rpc('scopeRules', lead.device, { ...restrict, rules: { ...every, browser: 'no' } }, true)
  await rpc('scopeRules', lead.device, { ...restrict, rules: every, apply: false })
  await rpc('scopeRules', lead.device, restrict)
  await rpc('scopeRules', lead.device, { ...restrict, unit: south }, true)
  await rpc('assign', lead.device, { ids: [here.self], access: 'member', units: [south] }, true)
  await rpc(
    'bulk',
    lead.device,
    {
      entries: [
        { person: 'One', units: [nested] },
        { person: 'Two', units: [south] }
      ]
    },
    true
  )
  const bundle = await rpc('bulk', root, {
    entries: [
      { person: 'A', units: [north] },
      { person: 'B', units: [south] }
    ]
  })
  assert.equal(bundle.links.length, 2)
  await rpc('retire', lead.device, { id: here.self, successor: lead.self })
  await rpc('report', here.device, {}, true)
  await rpc('revoke', root, { id: member.self })
  assert.equal((await rpc('sync', member.device, { events: [] })).revoked, true)
  console.log(count, 'API checks')
}

async function verify(onboard = false) {
  assert.ok(directory)
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'contract-'))
  try {
    for (const name of onboard ? ['mysql', 'pg'] : ['mysql', 'maria', 'pg']) {
      const file = path.join(directory, name + '.json')
      const config = JSON.parse(fs.readFileSync(file, 'utf8')) as {
        dsn: string
        user: string
        password: string
      }
      const { host, port: databasePort } = JSON.parse(
        execFileSync('php', ['test/hosting/fixture.php', name], { encoding: 'utf8' })
      ) as { host: string; port: string }
      for (const kind of ['php', 'node']) {
        if (onboard && (kind === 'php') !== (name === 'mysql')) continue
        console.log(name, kind)
        const port = 42000 + Math.floor(Math.random() * 9000)
        const base = 'http://127.0.0.1:' + port
        const home = path.join(tmp, name)
        if (kind === 'php') execFileSync(process.execPath, ['scripts/hosting.mjs', home])
        const child =
          kind === 'php'
            ? spawn(
                'php',
                [
                  '-d',
                  'memory_limit=64M',
                  '-d',
                  'max_execution_time=10',
                  '-S',
                  '127.0.0.1:' + port,
                  '-t',
                  home + '/public',
                  home + '/public/index.php'
                ],
                {
                  env: { ...process.env, SHIKAKI_CLI_PATH: '', SHIKAKI_TEST_AI: '1', PGPORT: databasePort },
                  stdio: 'ignore'
                }
              )
            : spawn(process.execPath, ['dist/server/index.js'], {
                env: {
                  ...process.env,
                  SHIKAKI_CLI_PATH: '',
                  SHIKAKI_TEST_AI: '1',
                  PORT: String(port),
                  SHIKAKI_BIND: '127.0.0.1',
                  SHIKAKI_CONFIG: file,
                  SHIKAKI_BOOTSTRAP: bootstrap
                },
                stdio: 'ignore'
              })
        try {
          for (let i = 0; i < 80; i++) {
            try {
              await fetch(base)
              break
            } catch {
              await new Promise((r) => setTimeout(r, 80))
            }
          }
          let claim = ''
          if (kind === 'php') {
            assert.ok(!fs.existsSync(home + '/operator.txt'))
            const code = fs.readFileSync(home + '.operator.txt', 'utf8')
            const app = await _electron.launch({
              args: [
                'test/hosting/window.ts',
                '--user-data-dir=' + home + '/profile',
                '--disable-background-networking'
              ]
            })
            try {
              const page = await app.firstWindow()
              page.setDefaultTimeout(20000)
              await page.goto(base)
              for (const [key, value] of Object.entries({
                host,
                user: config.user,
                password: config.password,
                code,
                name: 'Orbit',
                person: 'Owner',
                database: 'shikaki_test'
              }))
                await page.locator('[name=' + key + ']').fill(value)
              await page.locator('select').selectOption(name === 'pg' ? 'pgsql' : 'mysql')
              await page.locator('button').click()
              claim = await page.locator('output').innerText()
              for (const route of ['/', '/private/connection.json', '/connection.json'])
                assert.equal((await fetch(base + route)).status, 403)
              await page.goto(base + '/maintain')
              await page.locator('[name=code]').fill(code)
              await page.locator('[value=upgrade]').click()
              await page.getByRole('status').waitFor()
              await page.locator('[name=code]').fill(code)
              await page.locator('summary').click()
              const secret = crypto.randomUUID()
              for (const [field, value] of Object.entries({
                clientId: 'studio',
                clientSecret: secret,
                base: 'https://example.org/api',
                authorize: 'https://example.org/authorize',
                token: 'https://example.org/token',
                callback: 'https://example.org/oauth',
                read: 'read',
                write: 'write'
              }))
                await page.locator('[name=' + field + ']').fill(value)
              await page.locator('[value=application]').click()
              await page.getByRole('status').waitFor()
              assert.ok(!(await page.content()).includes(secret))
              await page.locator('[name=code]').fill(code)
              await page.locator('[name=confirm]').fill('RESTORE')
              await page.locator('[value=restore]').click()
              await page.getByRole('status').waitFor()
            } finally {
              await app.close()
            }
          }
          if (onboard) await require('./onboard.ts').onboard(base, claim, bootstrap, tmp)
          else await contract(base, claim)
        } finally {
          child.kill()
        }
      }
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}
verify(true)
  .then(() => (process.env.TEST_SETUP_ONLY ? undefined : verify()))
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
