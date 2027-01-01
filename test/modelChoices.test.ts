const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const {
  pickerModels,
  displayModel
}: typeof import('../shared/modelChoices') = require('../dist/shared/modelChoices')
const { validate }: typeof import('../shared/ipc') = require('../dist/shared/ipc')

test('manual picks take precedence over recent models and discovery', () => {
  assert.equal(displayModel('claude', 'claude-opus-5-6'), 'Claude Opus 5.6')
  assert.equal(displayModel('claude', 'private-v1'), 'private-v1')
  const data = { models: { claude: ['found'] }, recentModels: { claude: ['recent', 'found'] } }
  assert.deepEqual(pickerModels(data, 'claude'), ['recent', 'found'])
  assert.deepEqual(pickerModels({ ...data, modelPicks: { claude: ['custom'] } }, 'claude'), ['custom'])
})
test('CLI and API accept distinct single IDs and reject CSV', () => {
  for (const action of ['cliModels', 'configure'] as const) {
    const data = action === 'configure' ? { provider: 'OpenAI', url: '', key: '' } : { provider: 'claude' }
    assert.deepEqual(validate(action, { ...data, models: [' custom ', 'custom'] }).models, ['custom'])
    for (const models of ['a,b', ['a,b'], ['-x'], ['']])
      assert.throws(() => validate(action, { ...data, models }))
  }
})
