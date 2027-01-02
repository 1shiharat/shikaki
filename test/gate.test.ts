const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { createHash, randomUUID } = require('node:crypto') as typeof import('node:crypto')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')
const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
const { organization, defaults } =
  require('../dist/main/organization/org') as typeof import('../main/organization/org')
const { pendingThread } =
  require('../dist/main/organization/gate') as typeof import('../main/organization/gate')
const { gateCodes } = require('../dist/shared/model') as typeof import('../shared/model')
const { editKey } = require('../dist/shared/catalog') as typeof import('../shared/catalog')
const approveFixture = require('./fixtureTrust.ts') as (
  db: import('../main/context').Store,
  root: string
) => void

type Store = ReturnType<typeof open>
type GateCode = (typeof gateCodes)[number]
type Shell = import('../main/context').Shell

function createOrg(s: Store) {
  return organization({
    s,
    events: () => {},
    win: {} as Shell['win'],
    dialog: {} as Shell['dialog'],
    keys: { seal: (v: string) => v, unseal: (v: string) => v }
  })
}

function makeMembership(overrides: Record<string, unknown> = {}) {
  const orgId = randomUUID()
  return {
    org: orgId,
    version: 1 as const,
    name: 'Sample',
    person: 'Owner',
    access: 'owner',
    spent: 0,
    layers: [],
    policy: { ...defaults },
    ...overrides
  }
}

function makeRelease(name: string, overrides: Record<string, unknown> = {}) {
  const entry = {
    name,
    version: 1,
    kind: 'skill' as const,
    description: 'Required check',
    body: 'Check every change before sending.',
    permissions: ['instructions'],
    work: ''
  }
  const digest = createHash('sha256')
    .update(
      JSON.stringify([
        entry.name,
        entry.version,
        entry.kind,
        entry.description,
        entry.body,
        entry.permissions,
        entry.work
      ])
    )
    .digest('hex')
  return {
    ...entry,
    digest,
    eligible: true,
    author: 'Admin',
    state: 'published' as const,
    mode: 'required' as const,
    rollout: 100,
    audience: 'all' as const,
    target: '',
    installs: 0,
    rating: null,
    ...overrides
  }
}

function makeRepo(t: import('node:test').TestContext, policyContent?: string) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'shikaki-gate-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  if (policyContent !== undefined) {
    fs.mkdirSync(path.join(root, '.shikaki'), { recursive: true })
    fs.writeFileSync(path.join(root, '.shikaki', 'policy.json'), policyContent)
  }
  return root
}

/** The default provider depends on whether the on-device model is installed, so tests name one. */
function localThread(s: Store, root: string) {
  const sid = Number(s.project(root))
  s.run("update threads set provider='local' where id=?", sid)
  return sid
}

function runGuard(
  org: ReturnType<typeof organization>,
  thread: import('../shared/model').Thread,
  task: import('../main/sessions/runner').RunPolicy = {}
) {
  try {
    org.guard(thread, task)
    return { threw: false, message: '' }
  } catch (err) {
    return { threw: true, message: err instanceof Error ? err.message : String(err) }
  }
}

test('table-driven parity across every gateCode', (t) => {
  type Scenario = {
    name: string
    code: GateCode
    detail?: string
    errorPattern: RegExp
    setup: (ctx: { s: Store; root: string; sid: number }) => {
      provider?: string
      model?: string
      trust?: boolean
    } | void
  }

  const scenarios: Scenario[] = [
    {
      name: 'halted organization',
      code: 'halted',
      errorPattern: /^Policy$/,
      setup: ({ s }) => {
        s.set('org', makeMembership({ halt: true }))
      }
    },
    {
      name: 'role without AI use',
      code: 'role',
      errorPattern: /^Policy$/,
      setup: ({ s }) => {
        s.set('org', makeMembership({ access: 'viewer' }))
      }
    },
    {
      name: 'membership that was not confirmed lately',
      code: 'login',
      errorPattern: /^Policy$/,
      setup: ({ s }) => {
        s.set('org', makeMembership({ schema: 2, rights: ['use'] }))
      }
    },
    {
      name: 'usage blocked by budget',
      code: 'usage',
      errorPattern: /Policy/,
      setup: ({ s }) => {
        s.set('org', makeMembership({ spent: 50, policy: { ...defaults, budget: 50 } }))
      }
    },
    {
      name: 'missing required package',
      code: 'package',
      detail: 'Security Guide',
      errorPattern: /^Policy$/,
      setup: ({ s }) => {
        const state = makeMembership({ schema: 2, rights: ['use'] })
        s.set('org', state)
        s.set('loginChecked:' + state.org, Date.now())
        s.set('library:' + state.org, [makeRelease('Security Guide')])
      }
    },
    {
      name: 'provider disallowed by organization itself (no detail)',
      code: 'provider',
      detail: undefined,
      errorPattern: /^Policy · /,
      setup: ({ s }) => {
        s.set('org', makeMembership({ policy: { ...defaults, providers: ['local'] } }))
        return { provider: 'OpenAI' }
      }
    },
    {
      name: 'provider disallowed by department layer (detail is source name)',
      code: 'provider',
      detail: 'Engineering',
      errorPattern: /^Policy · /,
      setup: ({ s }) => {
        s.set(
          'org',
          makeMembership({
            layers: [{ name: 'Engineering', rules: { version: 1, providers: ['local'] } }]
          })
        )
        return { provider: 'OpenAI' }
      }
    },
    {
      name: 'model disallowed by organization',
      code: 'model',
      detail: 'gpt-4o',
      errorPattern: /^Policy · /,
      setup: ({ s }) => {
        s.set('org', makeMembership({ policy: { ...defaults, models: ['gpt-4o-mini'] } }))
        return { provider: 'OpenAI', model: 'gpt-4o' }
      }
    },
    {
      name: 'uncontrolled CLI with write switch off',
      code: 'cli',
      errorPattern: /^CLI requires write access$/,
      setup: ({ s }) => {
        s.set('org', makeMembership())
        return { provider: 'gemini' }
      }
    },
    {
      name: 'uncontrolled CLI disallowed by review rule',
      code: 'cli',
      errorPattern: /^CLI requires write access · /,
      setup: ({ s, sid }) => {
        s.set(
          'org',
          makeMembership({
            layers: [{ name: 'Team', rules: { version: 1, permissions: 'review' } }]
          })
        )
        s.set(editKey(sid, 'gemini'), true)
        return { provider: 'gemini' }
      }
    },
    {
      name: 'write disallowed by read rule while switch is on',
      code: 'write',
      errorPattern: /^Policy · /,
      setup: ({ s, sid }) => {
        s.set(
          'org',
          makeMembership({
            layers: [{ name: 'Team', rules: { version: 1, permissions: 'read' } }]
          })
        )
        s.set(editKey(sid, 'local'), true)
        return { provider: 'local' }
      }
    },
    {
      name: 'allowing everything disallowed by a rule',
      code: 'full',
      errorPattern: /^Policy · Team \/ full$/,
      setup: ({ s, sid }) => {
        s.set('org', makeMembership({ layers: [{ name: 'Team', rules: { version: 1, full: false } }] }))
        s.set(editKey(sid, 'claude'), 'full')
        return { provider: 'claude' }
      }
    },
    {
      name: 'plugin disallowed by organization setting',
      code: 'plugin',
      errorPattern: /^Policy$/,
      setup: ({ s }) => {
        s.set('org', makeMembership({ policy: { ...defaults, plugins: false } }))
        return { provider: '@Count' }
      }
    },
    {
      name: 'tool disallowed by rules layer',
      code: 'plugin',
      errorPattern: /^Policy · /,
      setup: ({ s }) => {
        s.set(
          'org',
          makeMembership({
            layers: [{ name: 'Team', rules: { version: 1, tools: ['@Allowed'] } }]
          })
        )
        return { provider: '@Count' }
      }
    },
    {
      name: 'account kind disallowed by organization',
      code: 'account',
      errorPattern: /^Policy$/,
      setup: ({ s }) => {
        s.set('org', makeMembership({ policy: { ...defaults, accountKinds: ['work'] } }))
        return { provider: 'OpenAI' }
      }
    },
    {
      name: 'personal account forbidden in work-only folder',
      code: 'account',
      errorPattern: /^Policy$/,
      setup: ({ s, root, sid }) => {
        const id = randomUUID()
        s.set('ai.registrations', [
          { id, provider: 'claude', name: 'Personal', color: '#168770', kind: 'personal', removed: false }
        ])
        s.set('ai.thread:claude:' + sid, id)
        s.set('ai.work:' + root, true)
        return { provider: 'claude' }
      }
    },
    {
      name: 'removed AI account',
      code: 'account',
      errorPattern: /^Choose account$/,
      setup: ({ s, sid }) => {
        const id = randomUUID()
        s.set('ai.registrations', [
          { id, provider: 'claude', name: 'Old', color: '#168770', kind: 'work', removed: true }
        ])
        s.set('ai.thread:claude:' + sid, id)
        return { provider: 'claude' }
      }
    },
    {
      name: 'network disabled by policy',
      code: 'rule',
      detail: 'network',
      errorPattern: /^Policy · /,
      setup: ({ s }) => {
        s.set(
          'org',
          makeMembership({
            layers: [{ name: 'Security', rules: { version: 1, network: false } }]
          })
        )
        return { provider: 'OpenAI' }
      }
    },
    {
      name: 'untrusted folder',
      code: 'rule',
      detail: 'trust',
      errorPattern: /^Folder trust required$/,
      setup: () => ({ trust: false })
    }
  ]

  const covered = new Set(scenarios.map((item) => item.code))
  // Having no AI at all is not a rule. The screens without one are in introduction.ts.
  assert.deepEqual([...covered].sort(), gateCodes.filter((x) => x !== 'ai').sort())

  for (const scenario of scenarios) {
    const s = open(':memory:')
    const root = makeRepo(t)
    const sid = localThread(s, root)
    const cfg = scenario.setup({ s, root, sid }) || {}
    if (cfg.trust !== false) approveFixture(s, root)
    if (cfg.provider || cfg.model !== undefined) {
      s.run(
        'update threads set provider=?, model=? where id=?',
        cfg.provider || 'local',
        cfg.model ?? '',
        sid
      )
    }
    const org = createOrg(s)
    const thread = s.thread(sid)
    const gate = org.gate(thread)
    const guarded = runGuard(org, thread, {})

    assert.equal(gate.allowed, !guarded.threw, scenario.name + ': parity failed')
    assert.equal(gate.allowed, false, scenario.name + ': expected blocked')
    assert.equal(gate.approval, false, scenario.name + ': blocked run cannot need approval')
    assert.match(guarded.message, scenario.errorPattern, scenario.name + ': guard message mismatch')

    const match = gate.reasons.find((r) => r.code === scenario.code)
    assert.ok(match, scenario.name + ': missing code ' + scenario.code)
    if ('detail' in scenario) assert.equal(match.detail, scenario.detail, scenario.name + ': detail mismatch')
    if (scenario.code === 'rule') {
      assert.ok(match.detail && !match.detail.includes('\n'), scenario.name + ': detail must be single line')
      assert.ok(!match.detail.includes(root), scenario.name + ': detail must not contain absolute path')
    }
    s.db.close()
  }
})

test('reasons are deduplicated per (code, detail) and ordered by gateCodes', (t) => {
  const s = open(':memory:')
  t.after(() => s.db.close())
  const root = makeRepo(t)
  approveFixture(s, root)
  const sid = localThread(s, root)
  const state = makeMembership({
    halt: true,
    spent: 100,
    known: 100,
    layers: [
      { name: 'Security', rules: { version: 1, network: false, providers: ['local'], budget: 10 } },
      { name: 'Engineering', rules: { version: 1, providers: ['local'], models: ['safe'] } }
    ],
    policy: { ...defaults, providers: ['local'], models: ['safe'], budget: 10, accountKinds: ['work'] }
  })
  s.set('org', state)
  s.run("update threads set provider='gemini', model='exp' where id=?", sid)
  const org = createOrg(s)
  const gate = org.gate(s.thread(sid))

  assert.equal(gate.allowed, false)
  assert.deepEqual(gate.reasons, [
    { code: 'halted' },
    { code: 'usage' },
    { code: 'provider', detail: 'Security' },
    { code: 'provider', detail: 'Engineering' },
    { code: 'provider' },
    { code: 'model', detail: 'exp' },
    { code: 'cli' },
    { code: 'account' },
    { code: 'rule', detail: 'network' }
  ])
})

test('distinct missing required packages each appear with their name', (t) => {
  const s = open(':memory:')
  t.after(() => s.db.close())
  const root = makeRepo(t)
  approveFixture(s, root)
  const sid = localThread(s, root)
  const state = makeMembership({ schema: 2, rights: ['use'] })
  s.set('org', state)
  s.set('loginChecked:' + state.org, Date.now())
  s.set('library:' + state.org, [makeRelease('Alpha'), makeRelease('Beta'), makeRelease('Alpha')])
  const org = createOrg(s)
  const gate = org.gate(s.thread(sid))

  assert.equal(gate.allowed, false)
  assert.deepEqual(gate.reasons, [
    { code: 'package', detail: 'Alpha' },
    { code: 'package', detail: 'Beta' }
  ])
  assert.equal(runGuard(org, s.thread(sid)).threw, true)

  const [alpha, beta] = s.read('library:' + state.org) as { digest: string }[]
  s.set('installed:' + state.org, [alpha.digest, beta.digest])
  assert.deepEqual(org.gate(s.thread(sid)), { allowed: true, approval: false, reasons: [] })
  assert.equal(runGuard(org, s.thread(sid)).threw, false)
})

test('approval mirrors task.review for review permissions', (t) => {
  const s = open(':memory:')
  t.after(() => s.db.close())
  const root = makeRepo(t)
  approveFixture(s, root)
  const sid = localThread(s, root)
  s.set(
    'org',
    makeMembership({
      layers: [{ name: 'Team', rules: { version: 1, permissions: 'review' } }]
    })
  )
  const org = createOrg(s)
  const thread = s.thread(sid)

  const readOnlyGate = org.gate(thread)
  const readOnlyTask: import('../main/sessions/runner').RunPolicy = {}
  assert.equal(runGuard(org, thread, readOnlyTask).threw, false)
  assert.deepEqual(readOnlyGate, { allowed: true, approval: false, reasons: [] })
  assert.equal(readOnlyTask.review, false)

  s.set(editKey(sid, thread.provider), true)
  const writeGate = org.gate(thread)
  const writeTask: import('../main/sessions/runner').RunPolicy = {}
  assert.equal(runGuard(org, thread, writeTask).threw, false)
  assert.deepEqual(writeGate, { allowed: true, approval: true, reasons: [] })
  assert.equal(writeTask.review, true)
})

test('pending model overrides current thread provider and model', (t) => {
  const s = open(':memory:')
  t.after(() => s.db.close())
  const root = makeRepo(t)
  approveFixture(s, root)
  const sid = localThread(s, root)
  s.set(
    'org',
    makeMembership({
      policy: { ...defaults, providers: ['local'], models: ['default'] }
    })
  )
  const org = createOrg(s)
  const thread = s.thread(sid)

  const blockedPending = { provider: 'OpenAI', model: 'gpt-4o', effort: '' }
  const blockedGate = org.gate(thread, { pendingModel: blockedPending })
  const blockedGuard = runGuard(org, pendingThread(thread, blockedPending))
  assert.equal(blockedGate.allowed, false)
  assert.equal(blockedGuard.threw, true)
  assert.deepEqual(blockedGate.reasons, [{ code: 'provider' }, { code: 'model', detail: 'gpt-4o' }])

  s.run("update threads set provider='OpenAI', model='gpt-4o' where id=?", sid)
  const switched = s.thread(sid)
  const allowedPending = { provider: 'local', model: '', effort: '' }
  const allowedGate = org.gate(switched, { pendingModel: allowedPending })
  const allowedGuard = runGuard(org, pendingThread(switched, allowedPending))
  assert.deepEqual(allowedGate, { allowed: true, approval: false, reasons: [] })
  assert.equal(allowedGuard.threw, false)
})

test('personal use without an organization still evaluates personal and repository rules', (t) => {
  const s = open(':memory:')
  t.after(() => s.db.close())
  const root = makeRepo(t)
  approveFixture(s, root)
  const sid = localThread(s, root)
  const org = createOrg(s)
  const thread = s.thread(sid)

  assert.deepEqual(org.gate(thread), { allowed: true, approval: false, reasons: [] })
  assert.equal(runGuard(org, thread).threw, false)

  s.set('personalPolicy', { version: 1, providers: ['claude'] })
  const personalBlocked = org.gate(thread)
  const personalGuard = runGuard(org, thread)
  assert.equal(personalBlocked.allowed, false)
  assert.equal(personalGuard.threw, true)
  assert.deepEqual(personalBlocked.reasons, [{ code: 'provider', detail: 'personal' }])
  assert.match(personalGuard.message, /^Policy · personal \/ providers$/)

  s.set('personalPolicy', null)
  fs.mkdirSync(path.join(root, '.shikaki'), { recursive: true })
  fs.writeFileSync(
    path.join(root, '.shikaki', 'policy.json'),
    JSON.stringify({ version: 1, providers: ['claude'] })
  )
  const repoBlocked = org.gate(thread)
  const repoGuard = runGuard(org, thread)
  assert.equal(repoBlocked.allowed, false)
  assert.equal(repoGuard.threw, true)
  assert.deepEqual(repoBlocked.reasons, [{ code: 'provider', detail: '.shikaki/policy.json' }])
  assert.match(repoGuard.message, /^Policy · \.shikaki\/policy\.json \/ providers$/)
})

test('broken repository policy file becomes reason rule without throwing or leaking paths', (t) => {
  for (const [label, content] of [
    ['malformed JSON', '{broken'],
    ['invalid schema', JSON.stringify({ version: 2 })],
    ['unknown field', JSON.stringify({ version: 1, extra: true })]
  ] as const) {
    const s = open(':memory:')
    const root = makeRepo(t, content)
    approveFixture(s, root)
    const sid = localThread(s, root)
    const org = createOrg(s)
    const thread = s.thread(sid)

    const gate = org.gate(thread)
    const guarded = runGuard(org, thread)
    assert.equal(gate.allowed, false, label)
    assert.equal(guarded.threw, true, label)
    assert.equal(gate.reasons.length, 1, label)
    assert.equal(gate.reasons[0].code, 'rule', label)
    assert.equal(gate.reasons[0].detail, '.shikaki/policy.json', label)
    assert.ok(!gate.reasons[0].detail.includes('\n'), label)
    assert.ok(!gate.reasons[0].detail.includes(root), label)
    s.db.close()
  }
})

test('a file named .shikaki is not a policy and must not stop work', (t) => {
  const s = open(':memory:')
  t.after(() => s.db.close())
  const root = makeRepo(t)
  fs.writeFileSync(path.join(root, '.shikaki'), 'notes')
  approveFixture(s, root)
  const sid = localThread(s, root)
  const org = createOrg(s)
  assert.deepEqual(org.gate(s.thread(sid)), { allowed: true, approval: false, reasons: [] })
  assert.equal(runGuard(org, s.thread(sid)).threw, false)
})

test('write switch on/off with a read rule', (t) => {
  const s = open(':memory:')
  t.after(() => s.db.close())
  const root = makeRepo(t, JSON.stringify({ version: 1, permissions: 'read' }))
  approveFixture(s, root)
  const sid = localThread(s, root)
  s.run("update threads set provider='claude' where id=?", sid)
  const org = createOrg(s)
  const thread = s.thread(sid)

  assert.deepEqual(org.gate(thread), { allowed: true, approval: false, reasons: [] })
  assert.equal(runGuard(org, thread).threw, false)

  s.set(editKey(sid, 'claude'), true)
  const blocked = org.gate(thread)
  const guarded = runGuard(org, thread)
  assert.equal(blocked.allowed, false)
  assert.equal(guarded.threw, true)
  assert.deepEqual(blocked.reasons, [{ code: 'write' }])
  assert.match(guarded.message, /^Policy · \.shikaki\/policy\.json \/ permissions$/)
})

test('allowing everything needs a rule that lets people write without a check', (t) => {
  const s = open(':memory:')
  t.after(() => s.db.close())
  const root = makeRepo(t, JSON.stringify({ version: 1, permissions: 'review' }))
  approveFixture(s, root)
  const sid = localThread(s, root)
  s.run("update threads set provider='claude' where id=?", sid)
  const org = createOrg(s)
  const thread = s.thread(sid)
  s.set(editKey(sid, 'claude'), 'full')
  assert.deepEqual(org.gate(thread).reasons, [{ code: 'full' }])
  assert.equal(runGuard(org, thread).threw, true)
  // A scheduled run only reads, whatever the conversation may do while a person watches.
  assert.equal(runGuard(org, thread, { job: 1 }).threw, false)
  s.set(editKey(sid, 'claude'), 'edit')
  assert.deepEqual(org.gate(thread), { allowed: true, approval: true, reasons: [] })
})

test('CLI provider with write switch off and on', (t) => {
  const s = open(':memory:')
  t.after(() => s.db.close())
  const root = makeRepo(t)
  approveFixture(s, root)
  const sid = localThread(s, root)
  s.run("update threads set provider='aider' where id=?", sid)
  const org = createOrg(s)
  const thread = s.thread(sid)

  const offGate = org.gate(thread)
  const offGuard = runGuard(org, thread)
  assert.equal(offGate.allowed, false)
  assert.equal(offGuard.threw, true)
  assert.deepEqual(offGate.reasons, [{ code: 'cli' }])
  assert.equal(offGuard.message, 'CLI requires write access')

  s.set(editKey(sid, 'aider'), true)
  const onGate = org.gate(thread)
  const onGuard = runGuard(org, thread)
  assert.deepEqual(onGate, { allowed: true, approval: false, reasons: [] })
  assert.equal(onGuard.threw, false)

  const jobGuard = runGuard(org, thread, { job: 1 })
  assert.equal(jobGuard.threw, true)
  assert.equal(jobGuard.message, 'CLI cannot run scheduled tasks without read-only isolation')

  fs.mkdirSync(path.join(root, '.shikaki'), { recursive: true })
  fs.writeFileSync(
    path.join(root, '.shikaki', 'policy.json'),
    JSON.stringify({ version: 1, permissions: 'read' })
  )
  const readRuleGate = org.gate(thread)
  const readRuleGuard = runGuard(org, thread)
  assert.equal(readRuleGate.allowed, false)
  assert.equal(readRuleGuard.threw, true)
  assert.deepEqual(readRuleGate.reasons, [{ code: 'cli' }])
  assert.match(readRuleGuard.message, /^CLI requires write access · /)
})

test('a CLI that can be held to reading may read and begin by itself, and no more', (t) => {
  const s = open(':memory:')
  t.after(() => s.db.close())
  const root = makeRepo(t)
  approveFixture(s, root)
  const sid = localThread(s, root)
  const org = createOrg(s)
  for (const [provider, reads] of [
    ['opencode', true],
    ['copilot', false],
    ['ACP', false]
  ] as const) {
    s.run('update threads set provider=? where id=?', provider, sid)
    const thread = s.thread(sid)
    for (const access of ['read', 'edit']) {
      s.set(editKey(sid, provider), access)
      assert.equal(org.gate(thread).allowed, reads || access === 'edit', provider + access)
      assert.equal(runGuard(org, thread, { job: 1 }).threw, !reads, provider + access)
      // Not even then may it do by itself what the person allowed while they are there.
      assert.equal(runGuard(org, thread, { job: 1, act: true }).threw, true, provider + access)
      assert.equal(runGuard(org, thread, { job: 1, terminal: true }).threw, true, provider + access)
    }
  }
})

test('rules against writing do not stop an AI that has nothing to write with', (t) => {
  for (const permissions of ['read', 'review'] as const) {
    const s = open(':memory:')
    const root = makeRepo(t, JSON.stringify({ version: 1, permissions }))
    approveFixture(s, root)
    const sid = localThread(s, root)
    const org = createOrg(s)
    for (const provider of ['OpenAI', 'Ollama']) {
      s.run("update threads set provider=?,model='m' where id=?", provider, sid)
      for (const saved of ['read', 'edit', 'full']) {
        s.set(editKey(sid, provider), saved)
        assert.deepEqual(org.gate(s.thread(sid)), { allowed: true, approval: false, reasons: [] })
      }
    }
    // The ones with hands are still held to them.
    s.run("update threads set provider='claude' where id=?", sid)
    s.set(editKey(sid, 'claude'), 'full')
    assert.equal(org.gate(s.thread(sid)).allowed, false)
    s.db.close()
  }
})
test('guard preserves task mutations and gate never writes to the store', (t) => {
  const s = open(':memory:')
  t.after(() => s.db.close())
  const root = makeRepo(t)
  approveFixture(s, root)
  const sid = localThread(s, root)
  const state = makeMembership()
  s.set('org', state)
  s.set('playbook:' + state.org + ':' + sid, 'Deploy@1')
  const org = createOrg(s)
  const thread = s.thread(sid)

  const before = s.all('select k, v from settings order by k')
  const gate = org.gate(thread)
  const after = s.all('select k, v from settings order by k')
  assert.deepEqual(gate, { allowed: true, approval: false, reasons: [] })
  assert.deepEqual(after, before)

  const task: import('../main/sessions/runner').RunPolicy = {}
  org.guard(thread, task)
  assert.equal(task.org, state.org)
  assert.equal(task.playbook, 'Deploy@1')
  assert.equal(task.review, false)
  assert.equal(task.include, false)
  assert.equal(typeof task.epoch, 'number')
  assert.ok(Array.isArray(task.rules))
})

test('1000 gate evaluations stay under 2 ms mean and read policy file once per call', (t) => {
  const s = open(':memory:')
  t.after(() => s.db.close())
  const root = makeRepo(t, JSON.stringify({ version: 1, permissions: 'review' }))
  approveFixture(s, root)
  const sid = localThread(s, root)
  s.set(
    'org',
    makeMembership({
      layers: [{ name: 'Team', rules: { version: 1, providers: ['local', 'claude'] } }],
      policy: { ...defaults, providers: ['local', 'claude'] }
    })
  )
  s.set(editKey(sid, 'local'), true)
  const org = createOrg(s)
  const thread = s.thread(sid)

  let reads = 0
  const original = fs.readFileSync
  t.mock.method(fs, 'readFileSync', (...args: Parameters<typeof fs.readFileSync>) => {
    if (String(args[0]).endsWith(path.join('.shikaki', 'policy.json'))) reads++
    return original(...args)
  })

  const single = org.gate(thread, { trustedPath: root })
  assert.deepEqual(single, { allowed: true, approval: true, reasons: [] })
  assert.equal(reads, 1)

  reads = 0
  const start = performance.now()
  for (let i = 0; i < 1000; i++) {
    const result = org.gate(thread, { trustedPath: root })
    assert.equal(result.allowed, true)
  }
  const elapsed = performance.now() - start
  const meanMs = elapsed / 1000
  assert.equal(reads, 1000)
  assert.ok(meanMs < 2, `mean gate evaluation took ${meanMs.toFixed(3)} ms (>= 2 ms)`)
})
