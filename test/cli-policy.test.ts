const { test } = require('node:test')
const assert = require('node:assert/strict')
const { evaluate } = require('../dist/main/policy/evaluate')
const { commands } = require('../dist/shared/catalog')
const { agent } = require('../dist/main/agents/agents')
test('read and review policies treat every unrestricted CLI as a writer', () => {
  for (const permissions of ['read', 'review']) {
    const store = {
      load: () => ({
        name: 'Group',
        policy: {},
        layers: [{ name: 'Team', rules: { version: 1, permissions } }]
      }),
      read: () => null
    }
    for (const provider of [...Object.keys(commands), 'ACP', 'MCP']) {
      const result = evaluate(store, '', provider, '', false)
      assert.equal(result.allowed, ['codex', 'claude'].includes(provider), provider + ' ' + permissions)
    }
    assert.equal(evaluate(store, '', 'local', '', false).allowed, true)
  }
})
test('a background run or missing permission refuses before resolving any executable', async () => {
  for (const provider of ['ACP', 'MCP', 'pi', 'amp', 'aider', 'gemini'])
    for (const scheduled of [true, false]) {
      await assert.rejects(
        agent({
          thread: { provider },
          body: '',
          files: [],
          access: scheduled ? 'edit' : 'read',
          scheduled,
          config: () => {
            throw Error('resolved')
          }
        }),
        /CLI.*(write|scheduled)/
      )
    }
})
