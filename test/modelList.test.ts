const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { readModels } = require('../dist/main/agents/modelList') as typeof import('../main/agents/modelList')
const { keepOffer } = require('../dist/main/storage/choices') as typeof import('../main/storage/choices')
const { modeFor, sortModes } = require('../dist/shared/modes') as typeof import('../shared/modes')

test('a list with names after a tab is read, and efforts are not models', () => {
  const told = readModels(
    'antigravity',
    [
      'Fetching available models...',
      'gemini-4-neon-high\tGemini Neon (High)',
      'gemini-4-neon-xhigh\tGemini Neon (XHigh)',
      'gemini-4-neon-low\tGemini Neon (Low)',
      'gemini-pro-orchestrator\tOrchestrator (Carbon)',
      'claude-opus-5-5-medium\tClaude Opus 5.5 (Medium)',
      ''
    ].join('\n')
  )
  assert.deepEqual(told.models, ['gemini-4-neon', 'gemini-pro-orchestrator', 'claude-opus-5-5'])
  assert.deepEqual(told.names, {
    'gemini-4-neon': 'Gemini Neon',
    'gemini-pro-orchestrator': 'Orchestrator (Carbon)',
    'claude-opus-5-5': 'Claude Opus 5.5'
  })
  assert.deepEqual(told.efforts, {
    'gemini-4-neon': ['low', 'high', 'xhigh'],
    'gemini-pro-orchestrator': [],
    'claude-opus-5-5': ['medium'],
    '': ['low', 'medium', 'high', 'xhigh']
  })
  assert.deepEqual(readModels('opencode', 'opencode/big-pickle\nopencode/beam-free\n\nAn error\n').models, [
    'opencode/big-pickle',
    'opencode/beam-free'
  ])
})
test('an empty answer keeps the list, and one list for all keeps what is known of each', () => {
  const kept: Record<string, unknown> = {}
  const s = {
    load: (key: string) => kept[key] ?? {},
    set: (key: string, value: unknown) => (kept[key] = value)
  } as unknown as Parameters<typeof keepOffer>[0]
  keepOffer(s, 'a', { models: ['x'], names: { x: 'X' }, efforts: { x: ['low'], '': ['low', 'high'] } })
  keepOffer(s, 'a', { models: [], names: {}, efforts: { '': ['high'] } })
  assert.deepEqual(kept, {
    models: { a: ['x'] },
    modelNames: { a: { x: 'X' } },
    efforts: { 'a:x': ['low'], a: ['high'] }
  })
  keepOffer(s, 'a', { efforts: { y: [] } })
  assert.deepEqual(kept.efforts, { 'a:y': [] })
})
test('what an agent asks about follows what the person allowed, and nothing else', () => {
  const all = (...values: string[]) => values.map((value) => ({ value }))
  const agy = all('default', 'accept-edits', 'auto', 'plan')
  assert.deepEqual(sortModes(agy), { plan: 'plan', edits: 'accept-edits', asks: 'default', rest: [] })
  const mode = (options: typeof agy, now: string, wanted: string, access: string) =>
    modeFor(options, { now, wanted, access })
  assert.equal(mode(agy, 'default', '', 'edit'), 'accept-edits')
  assert.equal(mode(agy, 'default', '', 'full'), 'default')
  // A choice from an earlier version must not loosen anything.
  assert.equal(mode(agy, 'default', 'auto', 'edit'), 'accept-edits')
  assert.equal(mode(agy, 'default', 'plan', 'full'), 'plan')
  // Planning that was switched off does not go on with the conversation.
  assert.equal(mode(agy, 'plan', '', 'full'), 'default')
  const own = all('build', 'plan', 'review')
  assert.deepEqual(sortModes(own).rest, all('build', 'review'))
  assert.equal(mode(own, 'plan', '', 'edit'), 'build')
  assert.equal(mode(own, 'build', 'review', 'edit'), 'review')
  const far = ['agent', 'plan', 'autopilot'].map((x) => 'https://example.com/modes#' + x)
  assert.equal(mode(all(...far), far[2], '', 'edit'), far[0])
  assert.equal(mode(all(...far), far[0], 'plan', 'edit'), far[1])
  assert.equal(mode(all('default', 'loud'), 'default', '', 'edit'), 'default')
  assert.equal(sortModes(all('default', 'loud')).rest.length, 2)
})
