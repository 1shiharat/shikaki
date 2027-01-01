const { test } = require('node:test') as typeof import('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const { plugin, capabilities } = require('../dist/shared/ipc') as typeof import('../shared/ipc')
const { rules } = require('../dist/core/policy/rules') as typeof import('../core/policy/rules')
test('Version one accepts historical manifests and refuses undeclared capabilities', () => {
  assert.deepEqual(capabilities, ['panel', 'command', 'tool', 'provider', 'theme', 'schedule'])
  for (const file of fs.readdirSync('examples').filter((f) => f.endsWith('.json'))) {
    const fixture = JSON.parse(fs.readFileSync('examples/' + file, 'utf8'))
    assert.deepEqual(plugin.parse(fixture), fixture)
    plugin.parse({ ...fixture, apiVersion: 1 })
    assert.throws(() => plugin.parse({ ...fixture, apiVersion: 2 }))
    assert.throws(() => plugin.parse({ ...fixture, permissions: [] }))
  }
})
test('Policy version one preserves the reviewed repository fields', () => {
  assert.deepEqual(Object.keys(rules.shape).sort(), [
    'approvals',
    'browser',
    'budget',
    'full',
    'models',
    'network',
    'permissions',
    'personal',
    'providers',
    'tools',
    'version'
  ])
  assert.throws(() => rules.parse({}))
})
