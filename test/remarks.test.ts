const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { test } = require('node:test') as typeof import('node:test')
const { lastWords, readNextWords } =
  require('../dist/core/text/nextWords.js') as typeof import('../core/text/nextWords')
const { plainLine, thinned } =
  require('../dist/core/text/outline.js') as typeof import('../core/text/outline')
const { quotesApart, withRemarks } =
  require('../dist/core/text/remarks.js') as typeof import('../core/text/remarks')

const said = (role: string, body: string) => ({ role, body })
const answer = 'The hours are rounded to the half now, and the export follows them.'

test('comments come before the message, each below its words', () => {
  const list = [
    { id: 1, message: 4, quote: 'one\ntwo', note: ' shorter ' },
    { id: 2, message: 4, quote: 'three', note: '' }
  ]
  assert.equal(withRemarks(list, ' go on '), '> one\n> two\n\nshorter\n\n> three\n\ngo on')
  assert.equal(withRemarks(list.slice(1), ''), '> three')
  assert.equal(withRemarks([], 'as it is'), 'as it is')
})
test('a command stays in front, and a path is not a command', () => {
  const list = [{ id: 1, message: 4, quote: 'three', note: 'why' }]
  assert.equal(withRemarks(list, '/review now'), '/review now\n\n> three\n\nwhy')
  assert.equal(withRemarks(list, '/tmp/x is full'), '> three\n\nwhy\n\n/tmp/x is full')
})
test('a comment on a file names its lines, and still brings the words', () => {
  const about = { id: 1, message: 0, quote: 'let x', note: 'const', file: 'main/a.ts', from: 3, to: 3 }
  assert.equal(withRemarks([about], ''), '`main/a.ts:3`\n\n> let x\n\nconst')
  assert.match(withRemarks([{ ...about, to: 9 }], ''), /^`main\/a\.ts:3-9`/)
})
test('a request is shown in the parts it was written in', () => {
  assert.deepEqual(quotesApart('> one\n> two\n\nshorter\n\n> three'), [
    { quote: true, text: 'one\ntwo' },
    { quote: false, text: 'shorter' },
    { quote: true, text: 'three' }
  ])
  const plain = '  indented\n\na -> b'
  assert.deepEqual(quotesApart(plain), [{ quote: false, text: plain }])
})
test('a long conversation keeps its first, last and current mark', () => {
  const list = Array.from({ length: 300 }, (_, i) => ({ id: i + 1 }))
  const marks = thinned(list, 77, 44).map((x) => x.id)
  assert.ok(marks.length <= 45)
  for (const id of [1, 77, 300]) assert.ok(marks.includes(id))
  assert.deepEqual(
    [...marks].sort((a, b) => a - b),
    marks
  )
  assert.equal(thinned(list.slice(0, 5), 2, 44).length, 5)
  assert.equal(plainLine('**Done**\n\n- `a` first\n📎 x.png'), 'Done a first')
})
test('only a finished answer has something that follows', () => {
  assert.equal(lastWords([said('user', 'x'), said('assistant', 'ok')]), undefined)
  assert.equal(lastWords([said('assistant', answer), said('user', 'x')]), undefined)
  assert.equal(lastWords([said('assistant', answer)]), undefined)
  const found = lastWords([said('user', 'a'.repeat(3000)), said('assistant', answer)])!
  assert.equal(found.ai, answer)
  assert.ok(found.person.length < 1300)
})
test('a proposal is one plain line, and never a command, a call or a secret', () => {
  assert.equal(readNextWords('Sure: {"next":" Write a\\n test "}'), 'Write a test')
  for (const next of [
    '/clear',
    '@Ann do it',
    '!ls',
    'x'.repeat(121),
    'use sk-ant-api03-' + 'a'.repeat(40),
    7
  ])
    assert.equal(readNextWords(JSON.stringify({ next })), '')
  for (const text of ['', 'nothing', '{"next":', '{}']) assert.equal(readNextWords(text), '')
})
