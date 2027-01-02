const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { liveMarks, namesAt, writtenParts, changeBetween, lineAfter } =
  require('../dist/core/text/live.js') as typeof import('../core/text/live')
const { applyMark } = require('../dist/core/text/marks.js') as typeof import('../core/text/marks')
const { quotesApart } = require('../dist/core/text/remarks.js') as typeof import('../core/text/remarks')

/** Each look with the words it is about, without the signs. */
const looks = (text: string) =>
  liveMarks(text).map((x) => {
    let words = ''
    for (let at = x.from; at < x.to; at++) if (!x.signs.some(([a, b]) => at >= a && at < b)) words += text[at]
    return x.kind + ':' + words
  })

test('words are shown the way their signs say', () => {
  assert.deepEqual(looks('a **b** *c* ~~d~~ `e` [f](https://example.org/g)'), [
    'code:e',
    'strike:d',
    'bold:b',
    'italic:c',
    'link:f'
  ])
  assert.deepEqual(looks('これは**「太字」**です'), ['bold:「太字」'])
  assert.deepEqual(looks('***both***').sort(), ['bold:both', 'italic:**both**'])
  assert.deepEqual(looks('- one\n1. two\n> three\n## four'), [
    'bullet:- ',
    'number:1. ',
    'quote:three',
    'heading:four'
  ])
  assert.deepEqual(looks('- [x] **done**'), ['bullet:- ', 'bold:done'])
  assert.deepEqual(looks('* star'), ['bullet:* '])
})
test('names, sums and paths are not taken for marks', () => {
  for (const text of [
    'snake_case_name and __init__',
    '2*3*4',
    'a*b*c',
    '2**3**4',
    '**/*.ts and **/*.js',
    'src/*.ts test/*.ts',
    'src/*/lib/*/index.ts',
    '*.ts, *.js',
    'f(*args, **kwargs)',
    '#31 is wrong',
    '-1 and 1.5',
    '[x](javascript:alert(1))',
    '[x](file:///etc/passwd)'
  ])
    assert.deepEqual(looks(text), [], text)
  assert.deepEqual(looks('`**a**` **`b`**'), ['code:**a**', 'code:b', 'bold:`b`'])
  assert.deepEqual(looks('[a](https://example.org/*b*c*)'), ['link:a'])
})
test('nothing inside of code has a look of its own', () => {
  const code = '```ts\nconst a = **b**\n- c\n> d\n```'
  assert.deepEqual(
    liveMarks(code + '\n**e**').map((x) => x.kind),
    ['fence', 'bold']
  )
  assert.deepEqual(
    liveMarks('```\n**open').map((x) => x.kind),
    ['fence']
  )
  assert.deepEqual(
    liveMarks('~~~\n```\n**a**\n~~~').map((x) => x.kind),
    ['fence']
  )
  assert.deepEqual(
    liveMarks('> ```\n> **a**\n> ```\n> **b**').map((x) => x.kind),
    ['quote', 'quote', 'quote', 'quote', 'bold']
  )
  // A part of it knows that it is code without the beginning being asked for.
  const at = code.indexOf('- c')
  assert.deepEqual(
    liveMarks(code, at, at).map((x) => x.kind),
    ['fence']
  )
  assert.deepEqual(
    liveMarks('**a**\n**b**\n**c**', 6, 11).map((x) => x.from),
    [6]
  )
})
test('signs stay inside of what they belong to', () => {
  for (const text of ['**a** `b`\n> - *c*\n```\nd\n```\n1. [e](https://example.org)', '# **a**', '***a* b**'])
    for (const x of liveMarks(text)) {
      assert.ok(x.from >= 0 && x.from < x.to && x.to <= text.length)
      for (const [a, b] of x.signs) assert.ok(a >= x.from && a < b && b <= x.to, text + ' ' + x.kind)
    }
})
test('a mark that is set is shown, and goes away again without a trace', () => {
  const text = 'これは大事です'
  for (const mark of ['bold', 'italic', 'strike', 'code'] as const) {
    const edit = applyMark(text, 3, 5, mark)
    const next = text.slice(0, edit.from) + edit.insert + text.slice(edit.to)
    assert.deepEqual(looks(next), [mark + ':大事'])
    const back = applyMark(next, ...edit.select, mark)
    assert.equal(next.slice(0, back.from) + back.insert + next.slice(back.to), text)
  }
})
test('only names that are known are called', () => {
  const at = (text: string, ...names: string[]) => namesAt(text, names).map((x) => text.slice(x.from, x.to))
  assert.deepEqual(at('See @a.ts and @a.tsx, not x' + '@a.ts', '@a.ts', '@a.tsx'), ['@a.tsx', '@a.ts'])
  assert.deepEqual(at('@src/a.ts を直して', '@src/a.ts'), ['@src/a.ts'])
  assert.deepEqual(at('見て@Nao、お願い', '@Nao'), ['@Nao'])
  assert.deepEqual(at('/review 12', '/review'), ['/review'])
  assert.deepEqual(at('a /review and /reviewer', '/review'), [])
  assert.deepEqual(at('/reviewer', '/review'), [])
  assert.deepEqual(at('@b @', '@'), [])
})
test('only what differs is changed', () => {
  const apply = (old: string, next: string) => {
    const edit = changeBetween(old, next)
    return edit ? old.slice(0, edit.from) + edit.insert + old.slice(edit.to) : old
  }
  for (const [old, next] of [
    ['', 'a'],
    ['a', ''],
    ['Look at @ho', 'Look at @hours.js '],
    ['aa', 'aaa'],
    ['abcabc', 'abc'],
    ['😀', '😁'],
    ['a😀b', 'a🨀b'],
    ['one\ntwo', 'one\n\n> x\n\ntwo']
  ])
    assert.equal(apply(old, next), next)
  assert.equal(changeBetween('same', 'same'), undefined)
  assert.deepEqual(changeBetween('one', 'one two'), { from: 3, to: 3, insert: ' two' })
  assert.deepEqual(changeBetween('😀', '😁'), { from: 0, to: 2, insert: '😁' })
})
test('a list goes on by itself, and ends in an empty item', () => {
  const press = (marked: string) => {
    const at = marked.indexOf('|')
    const text = marked.replace('|', '')
    const edit = lineAfter(text, at, at)
    return text.slice(0, edit.from) + edit.insert + '|' + text.slice(edit.to)
  }
  assert.equal(press('- one|'), '- one\n- |')
  assert.equal(press('- one\n- |'), '- one\n|')
  assert.equal(press('  * one|'), '  * one\n  * |')
  assert.equal(press('9. nine|'), '9. nine\n10. |')
  assert.equal(press('- [x] done|'), '- [x] done\n- [ ] |')
  assert.equal(press('- on|e'), '- on\n- |e')
  assert.equal(press('|- one'), '\n|- one')
  assert.equal(press('plain|'), 'plain\n|')
  assert.equal(press('```\n- code|'), '```\n- code\n|')
  assert.equal(press('```\na\n```\n- one|'), '```\na\n```\n- one\n- |')
})
test('a message falls into words, quotes and code', () => {
  assert.deepEqual(writtenParts('Look:\n```ts\n> a\n**b**\n```\nDone\n> said', quotesApart), [
    { type: 'text', text: 'Look:' },
    { type: 'code', text: '> a\n**b**', language: 'ts' },
    { type: 'text', text: 'Done' },
    { type: 'quote', text: 'said' }
  ])
  assert.deepEqual(writtenParts('a\n\n\nb ', quotesApart), [{ type: 'text', text: 'a\n\n\nb ' }])
  assert.deepEqual(writtenParts('```\nopen', quotesApart), [{ type: 'code', text: 'open', language: '' }])
})
