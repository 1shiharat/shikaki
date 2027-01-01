const { test } = require('node:test') as typeof import('node:test')
const assert = require('node:assert/strict')
const { decide, rules } = require('../dist/core/policy/rules') as typeof import('../core/policy/rules')
const { compareVersions } =
  require('../dist/core/playbooks/library') as typeof import('../core/playbooks/library')
test('Lower-level grants cannot relax a department ban or increase a budget', () => {
  const result = decide(
    [
      { name: 'personal', rules: { version: 1, network: true, tools: ['search'], budget: 200 } },
      {
        name: 'department',
        rules: { version: 1, network: false, tools: [], budget: 30, approvals: ['owner'] }
      },
      { name: 'organization', rules: { version: 1, budget: 100, approvals: ['admin'] } }
    ],
    { provider: 'external', tool: 'search', model: 'tiny', network: true, write: false, spent: 40 }
  )
  assert.deepEqual(result.approvals, ['owner', 'admin'])
  assert.equal(result.budget, 30)
  assert.equal(result.conflicts.length, 3)
  assert.equal(result.allowed, false)
  assert.throws(() => rules.parse({ version: 2 }))
  assert.throws(() => rules.parse({ version: 1, approve: true }))
})
test('Version comparisons withhold sparse or unpriced data', () => {
  const samples = Array.from({ length: 4 }, () => ({ ok: true, redo: false, cost: null }))
  assert.equal(compareVersions(samples), null)
  samples.push(samples[0])
  assert.equal(compareVersions(samples)?.cost, null)
})

test('The approved body is immutable even when delivered from the offline cache', async () => {
  const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
  const { library, installed } =
    require('../dist/main/playbooks/library') as typeof import('../main/playbooks/library')
  const db = open(':memory:')
  const sid = db.project(process.cwd())
  require('./fixtureTrust.ts')(db, process.cwd())
  const ask = library({ s: db } as import('../main/context').Shell, async () => {
    throw Error('must remain offline')
  })
  const artifact = {
    kind: 'skill' as const,
    description: 'Draft',
    name: 'Check',
    version: 1,
    permissions: [],
    body: 'Review changes',
    work: ''
  }
  const list = await ask({ sid, command: { action: 'save', artifact } })
  const hash = list.entries[0].digest
  await ask({ sid, command: { action: 'enable', hash } })
  assert.equal(installed(db)[0].permissions[0], 'instructions')
  db.set('personalPolicy', { version: 1, personal: false })
  assert.equal(installed(db).length, 0)
  await assert.rejects(ask({ sid, command: { action: 'use', hash, input: '' } }))
  db.set('personalPolicy', null)
  assert.equal(installed(db).length, 1)
  const used = await ask({ sid, command: { action: 'use', hash, input: '' } })
  assert.equal(used.output, artifact.body)
  await assert.rejects(ask({ sid, command: { action: 'save', artifact } }))
  db.set('myLibrary', [{ ...list.entries[0], body: 'Changed' }])
  assert.deepEqual(installed(db), [])
  assert.equal((await ask({ sid, command: { action: 'list' } })).damaged, 1)
  await assert.rejects(ask({ sid, command: { action: 'use', hash, input: '' } }))
  db.set('myLibrary', [{ ...list.entries[0], permissions: [] }])
  assert.deepEqual(installed(db), [])
  db.set('myLibrary', list.entries)
  assert.equal(installed(db).length, 1)
  const left = await ask({ sid, command: { action: 'forget', hash } })
  assert.deepEqual([left.entries, left.local, left.active], [[], [], []])
  assert.deepEqual(installed(db), [])
  await assert.rejects(ask({ sid, command: { action: 'forget', hash } }))
  db.db.close()
})
