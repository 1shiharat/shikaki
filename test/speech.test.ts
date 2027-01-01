const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict')
const { isFiller, pauseAfter, sentences, speechPlan, spokenLimit } =
  require('../dist/shared/speech.js') as typeof import('../shared/speech')

test('marks, code, tables and addresses are not said', () => {
  const text = [
    '## Result',
    '',
    '**3 files** are fixed. See [the guide](https://example.org/a) for more.',
    '',
    '```ts',
    'const a = 1;',
    '```',
    '| a | b |',
    '| --- | --- |',
    '- [x] checked `src/lib/chat/a.ts:12`',
    '1. go on',
    'https://example.org/x',
    '---',
    '終わりました。次は「検索。」です ✅'
  ].join('\n')
  assert.deepEqual(sentences(text, true), [
    'Result',
    '3 files are fixed.',
    'See the guide for more.',
    'checked a.ts',
    'go on',
    '終わりました。',
    '次は「検索。',
    'です'
  ])
})
test('a growing answer is said once, in order, and only in whole sentences', () => {
  const answer = 'Yes. Yes.\n\n1. One thing\n2. 二つ目「良い。」です。\n\n```\nx. y\n```\nDone! ok'
  const plan = speechPlan()
  const said: string[] = []
  for (let i = 1; i <= answer.length; i++) said.push(...plan.next(answer.slice(0, i), false))
  assert.ok(!said.includes('ok'))
  said.push(...plan.next(answer, true))
  assert.deepEqual(said, ['Yes.', 'Yes.', 'One thing', '二つ目「良い。', 'です。', 'Done!', 'ok'])
})
test('code that is not closed yet stays silent, and a replaced text is not repeated', () => {
  assert.deepEqual(sentences('For example.\n```js\nfoo. bar\n', false), ['For example.'])
  const plan = speechPlan()
  assert.equal(plan.next('調べます。見つかりました。', false).length, 2)
  assert.deepEqual(plan.next('', false), [])
  assert.deepEqual(plan.next('見つかりました。3 件です。', true), ['3 件です。'])
})
test('long sentences are cut at commas, and long answers end with the eyes', () => {
  const a = 'あ'.repeat(70)
  assert.deepEqual(sentences(`${a}、${a}。`, true), [a + '、', a + '。'])
  const words = 'word '.repeat(16).trim()
  assert.deepEqual(sentences(`${words}, ${words}.`, true), [words + ',', words + '.'])
  const plan = speechPlan()
  const lines = plan.next(
    Array.from({ length: 200 }, (_, i) => `${i} 番目の説明をしています。`).join(''),
    true
  )
  assert.ok(plan.full() && lines.join('').length < spokenLimit + 200)
  assert.deepEqual(plan.next('More to say. ', true), [])
})
test('sounds of thinking are nothing to send, in several languages', () => {
  for (const text of ['えーと', 'あの、', 'んー', 'Um…', 'uh', '음', '嗯', 'Ähm', ''])
    assert.ok(isFiller(text), text)
  for (const text of ['いいえ', '駅', 'はい', 'no', 'Error', 'an', '네']) assert.ok(!isFiller(text), text)
})
test('it waits longer for a sentence that is plainly not over', () => {
  assert.ok(pauseAfter('テストを直して。') < pauseAfter('テストを直した'))
  for (const text of ['テストを', '直したいんだけど', 'Fix the test and', 'Please open the', 'まず、'])
    assert.ok(pauseAfter(text) > pauseAfter('テストを直した'), text)
})
