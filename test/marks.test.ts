const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { applyMark, marksAt } = require('../dist/core/text/marks.js') as typeof import('../core/text/marks')
const { wordParts, sheetParts, slideParts } =
  require('../dist/core/text/parts.js') as typeof import('../core/text/parts')

import type { Edit, Mark } from '../core/text/marks'

function parseSel(marked: string): { body: string; from: number; to: number } {
  const open = marked.indexOf('‹')
  const close = marked.indexOf('›')
  assert.ok(open !== -1 && close > open, `missing ‹› markers in ${JSON.stringify(marked)}`)
  const body = marked.slice(0, open) + marked.slice(open + 1, close) + marked.slice(close + 1)
  return { body, from: open, to: close - 1 }
}

function renderSel(body: string, from: number, to: number): string {
  return body.slice(0, from) + '‹' + body.slice(from, to) + '›' + body.slice(to)
}

function run(marked: string, mark: Mark, names?: string[]): { result: string; edit: Edit } {
  const { body, from, to } = parseSel(marked)
  const edit = applyMark(body, from, to, mark, names)
  assert.ok(edit.from >= 0 && edit.from <= edit.to && edit.to <= body.length, 'edit bounds valid')
  const next = body.slice(0, edit.from) + edit.insert + body.slice(edit.to)
  assert.ok(
    edit.select[0] >= 0 && edit.select[0] <= edit.select[1] && edit.select[1] <= next.length,
    'selection bounds valid'
  )
  return { result: renderSel(next, edit.select[0], edit.select[1]), edit }
}

function marksOf(marked: string): Mark[] {
  const { body, from, to } = parseSel(marked)
  return marksAt(body, from, to)
}

test('inline marks wrap selections, keep edge spaces outside, and toggle both inside and around', () => {
  assert.equal(run('say ‹word› here', 'bold').result, 'say **‹word›** here')
  assert.equal(run('say **‹word›** here', 'bold').result, 'say ‹word› here')
  assert.equal(run('say ‹**word**› here', 'bold').result, 'say ‹word› here')

  assert.equal(run('say‹ word ›here', 'bold').result, 'say **‹word›** here')
  assert.equal(run('say‹ **word** ›here', 'bold').result, 'say ‹word› here')

  assert.equal(run('‹word›', 'italic').result, '*‹word›*')
  assert.equal(run('*‹word›*', 'italic').result, '‹word›')
  assert.equal(run('‹*word*›', 'italic').result, '‹word›')

  assert.equal(run('‹word›', 'strike').result, '~~‹word›~~')
  assert.equal(run('~~‹word›~~', 'strike').result, '‹word›')
  assert.equal(run('‹~~word~~›', 'strike').result, '‹word›')

  assert.equal(run('‹code›', 'code').result, '`‹code›`')
  assert.equal(run('`‹code›`', 'code').result, '‹code›')
  assert.equal(run('‹`code`›', 'code').result, '‹code›')

  // Minimal edit does not rewrite surrounding lines.
  const { edit } = run('first line\nsecond ‹word› line\nthird line', 'bold')
  assert.equal(edit.from, 18)
  assert.equal(edit.to, 22)
  assert.equal(edit.insert, '**word**')
})

test('bold and italic do not confuse * with **, and ***word*** is both', () => {
  assert.deepEqual(marksOf('**‹word›**'), ['bold'])
  assert.deepEqual(marksOf('‹**word**›'), ['bold'])
  assert.deepEqual(marksOf('*‹word›*'), ['italic'])
  assert.deepEqual(marksOf('***‹word›***'), ['bold', 'italic'])
  assert.deepEqual(marksOf('‹***word***›'), ['bold', 'italic'])

  // Applying italic to bold makes ***word***, and taking either away leaves the other.
  assert.equal(run('**‹word›**', 'italic').result, '***‹word›***')
  assert.equal(run('*‹word›*', 'bold').result, '***‹word›***')
  assert.equal(run('***‹word›***', 'bold').result, '*‹word›*')
  assert.equal(run('***‹word›***', 'italic').result, '**‹word›**')
  assert.equal(run('‹***word***›', 'bold').result, '‹*word*›')
  assert.equal(run('‹***word***›', 'italic').result, '‹**word**›')
  assert.equal(run('**‹*word*›**', 'italic').result, '**‹word›**')
  assert.equal(run('**‹*word*›**', 'bold').result, '‹*word*›')
  assert.equal(run('*‹**word**›*', 'bold').result, '*‹word›*')
  assert.equal(run('*‹**word**›*', 'italic').result, '‹**word**›')
})

test('code uses CommonMark longer fences and padding spaces for backticks', () => {
  assert.equal(run('‹a`b›', 'code').result, '``‹a`b›``')
  assert.deepEqual(marksOf('``‹a`b›``'), ['code'])
  assert.equal(run('``‹a`b›``', 'code').result, '‹a`b›')
  assert.equal(run('‹``a`b``›', 'code').result, '‹a`b›')

  assert.equal(run('‹`a` and `b`›', 'code').result, '`` ‹`a` and `b`› ``')
  assert.deepEqual(marksOf('`` ‹`a` and `b`› ``'), ['code'])
  assert.equal(run('`` ‹`a` and `b`› ``', 'code').result, '‹`a` and `b`›')
  assert.equal(run('‹`` `a` and `b` ``›', 'code').result, '‹`a` and `b`›')

  assert.equal(run('‹`a›', 'code').result, '`` ‹`a› ``')
  assert.equal(run('`` ‹`a› ``', 'code').result, '‹`a›')

  assert.equal(run('‹a`›', 'code').result, '`` ‹a`› ``')
  assert.equal(run('`` ‹a`› ``', 'code').result, '‹a`›')

  assert.equal(run('‹``a`b›', 'code').result, '``` ‹``a`b› ```')
  assert.equal(run('``` ‹``a`b› ```', 'code').result, '‹``a`b›')
})

test('inline marks without selection wrap spaced-script words, skip CJK runs, and toggle empty pairs', () => {
  // Inside and at edges of a word, cursor stays at the same offset in the word.
  assert.equal(run('he‹›llo world', 'bold').result, '**he‹›llo** world')
  assert.equal(run('**he‹›llo** world', 'bold').result, 'he‹›llo world')
  assert.equal(run('‹›hello world', 'italic').result, '*‹›hello* world')
  assert.equal(run('hello‹› world', 'strike').result, '~~hello‹›~~ world')
  assert.equal(run('foo_bar_123‹›', 'code').result, '`foo_bar_123‹›`')
  assert.equal(run('ca‹›fé', 'bold').result, '**ca‹›fé**')

  // Hangul uses spaces, so it wraps as a word.
  assert.equal(run('한‹›국어 문장', 'bold').result, '**한‹›국어** 문장')
  assert.equal(run('**한‹›국어** 문장', 'bold').result, '한‹›국어 문장')

  // Hiragana, Katakana, and Han do not grab the whole run; they insert an empty pair.
  assert.equal(run('日本‹›語の文', 'bold').result, '日本**‹›**語の文')
  assert.equal(run('日本**‹›**語の文', 'bold').result, '日本‹›語の文')
  assert.equal(run('ひら‹›がな', 'italic').result, 'ひら*‹›*がな')
  assert.equal(run('カタ‹›カナ', 'strike').result, 'カタ~~‹›~~カナ')
  assert.equal(run('abc‹›漢字', 'code').result, 'abc`‹›`漢字')

  // Japanese selected explicitly still wraps and toggles cleanly, including around punctuation.
  assert.equal(run('これは‹「日本語」›です', 'bold').result, 'これは**‹「日本語」›**です')
  assert.deepEqual(marksOf('これは**‹「日本語」›**です'), ['bold'])
  assert.equal(run('これは**‹「日本語」›**です', 'bold').result, 'これは‹「日本語」›です')
  assert.deepEqual(marksOf('これは**日‹›本語**です'), ['bold'])
  assert.equal(run('これは**日‹›本語**です', 'bold').result, 'これは日‹›本語です')

  // No word around cursor inserts and removes empty pairs, including stacked bold+italic.
  assert.equal(run('a, ‹› b', 'bold').result, 'a, **‹›** b')
  assert.deepEqual(marksOf('a, **‹›** b'), ['bold'])
  assert.equal(run('a, **‹›** b', 'bold').result, 'a, ‹› b')
  assert.equal(run('a, **‹›** b', 'italic').result, 'a, ***‹›*** b')
  assert.deepEqual(marksOf('a, ***‹›*** b'), ['bold', 'italic'])
  assert.equal(run('a, ***‹›*** b', 'bold').result, 'a, *‹›* b')
  assert.equal(run('a, *‹›* b', 'italic').result, 'a, ‹› b')
  assert.equal(run('‹›', 'code').result, '`‹›`')
  assert.deepEqual(marksOf('`‹›`'), ['code'])
  assert.equal(run('`‹›`', 'code').result, '‹›')
  assert.equal(run('~~‹›~~ ~~other~~', 'strike').result, '‹› ~~other~~')
})

test('inline marks over multiple lines wrap each non-empty line after its marker', () => {
  const input = '‹- alpha\n\n1. beta\n- [ ] gamma\n> delta\n## eps›'
  const wrapped = run(input, 'bold')
  assert.equal(wrapped.result, '‹- **alpha**\n\n1. **beta**\n- [ ] **gamma**\n> **delta**\n## **eps›**')
  assert.deepEqual(marksOf(wrapped.result), ['bold'])
  assert.equal(run(wrapped.result, 'bold').result, input)

  // Mixed lines: first already bold, second plain -> adds bold to second, then next call removes from both.
  const mixed = run('‹**one**\ntwo›', 'bold')
  assert.equal(mixed.result, '‹**one**\n**two›**')
  assert.equal(run(mixed.result, 'bold').result, '‹one\ntwo›')

  // Selection ending at the very start of line 2 only affects line 1 without swallowing \n.
  assert.equal(run('‹hello\n›world', 'bold').result, '**‹hello›**\nworld')
  assert.deepEqual(marksOf('‹**hello**\n›world'), ['bold'])
  assert.equal(run('‹**hello**\n›world', 'bold').result, '‹hello›\nworld')
})

test('link creates, detects URLs, handles empty cursor, and unwraps existing links', () => {
  assert.equal(run('see ‹docs› now', 'link').result, 'see [docs](‹url›) now')
  assert.equal(run('see‹ docs ›now', 'link').result, 'see [docs](‹url›) now')
  assert.equal(
    run('visit ‹https://example.com/a_(b)›', 'link').result,
    'visit [‹›](https://example.com/a_(b))'
  )
  assert.equal(run('visit ‹http://example.com›', 'link').result, 'visit [‹›](http://example.com)')
  assert.equal(run('here ‹›', 'link').result, 'here [‹›](url)')

  // Inside or around an existing link removes it and leaves words selected.
  assert.deepEqual(marksOf('see [‹docs›](https://example.com) now'), ['link'])
  assert.deepEqual(marksOf('see [do‹›cs](https://example.com) now'), ['link'])
  assert.deepEqual(marksOf('see [docs](‹url›) now'), ['link'])
  assert.deepEqual(marksOf('see ‹[docs](https://example.com)› now'), ['link'])
  assert.equal(run('see [‹docs›](https://example.com) now', 'link').result, 'see ‹docs› now')
  assert.equal(run('see [docs](‹url›) now', 'link').result, 'see ‹docs› now')
  assert.equal(run('see ‹[docs](https://example.com)› now', 'link').result, 'see ‹docs› now')
  assert.equal(run('see [do‹›cs](https://example.com/a_(b)) now', 'link').result, 'see ‹docs› now')
  assert.equal(run('here [‹›](url)', 'link').result, 'here ‹›')
})

test('headings and plain toggle, switch levels, and strip all line markers', () => {
  assert.equal(run('‹Title›', 'h1').result, '# ‹Title›')
  assert.deepEqual(marksOf('# ‹Title›'), ['h1'])
  assert.equal(run('# ‹Title›', 'h2').result, '## ‹Title›')
  assert.deepEqual(marksOf('## ‹Title›'), ['h2'])
  assert.equal(run('## ‹Title›', 'h2').result, '‹Title›')
  assert.equal(run('#### Ti‹›tle', 'h3').result, '### Ti‹›tle')
  assert.deepEqual(marksOf('#### Ti‹›tle'), [])

  // Multi-line mixed heading levels: sets all to h2, then toggles off.
  const mixed = run('‹# One\nTwo›', 'h2')
  assert.equal(mixed.result, '## ‹One\n## Two›')
  assert.deepEqual(marksOf(mixed.result), ['h2'])
  assert.equal(run(mixed.result, 'h2').result, '‹One\nTwo›')

  // Plain removes headings, lists, checkboxes, and quotes while keeping leading indent.
  assert.equal(
    run('‹> ## Heading\n  - [x] Done\n1) First\n* Bul›', 'plain').result,
    '‹Heading\n  Done\nFirst\nBul›'
  )
})

test('lists and quotes replace other list kinds, keep leading spaces, skip empty lines, and preserve selection', () => {
  assert.equal(run('‹one\n\ntwo\nthree›', 'numbers').result, '1. ‹one\n\n2. two\n3. three›')
  assert.deepEqual(marksOf('1. ‹one\n\n2. two\n3. three›'), ['numbers'])
  assert.equal(run('1. ‹one\n\n2. two\n3. three›', 'numbers').result, '‹one\n\ntwo\nthree›')

  // Replacing list markers of other kinds (*, +, 1), - [x]).
  assert.equal(run('‹* a\n+ b›', 'checks').result, '- [ ] ‹a\n- [ ] b›')
  assert.deepEqual(marksOf('‹* a\n+ b›'), ['bullets'])
  assert.equal(run('‹* a\n+ b›', 'bullets').result, '‹a\nb›')

  assert.deepEqual(marksOf('‹1) a\n2) b›'), ['numbers'])
  assert.equal(run('‹1) a\n2) b›', 'bullets').result, '- ‹a\n- b›')
  assert.deepEqual(marksOf('‹- [x] a\n- [X] b\n- [ ] c›'), ['checks'])
  assert.equal(run('‹- [x] a\n- [ ] b›', 'checks').result, '‹a\nb›')
  assert.equal(run('‹- [x] a\n- [ ] b›', 'numbers').result, '1. ‹a\n2. b›')

  // Leading spaces are kept before list markers and quotes.
  assert.equal(run('  ‹item›', 'bullets').result, '  - ‹item›')
  assert.equal(run('  - ‹item›', 'numbers').result, '  1. ‹item›')
  assert.equal(run('  1. ‹item›', 'quote').result, '  > 1. ‹item›')
  assert.deepEqual(marksOf('  > 1. ‹item›'), ['numbers', 'quote'])
  assert.equal(run('  > 1. ‹item›', 'quote').result, '  1. ‹item›')
  assert.equal(run('  > 1. ‹item›', 'numbers').result, '  > ‹item›')

  // Single empty line gets the marker with cursor after it, and toggles back.
  assert.equal(run('‹›', 'bullets').result, '- ‹›')
  assert.deepEqual(marksOf('- ‹›'), ['bullets'])
  assert.equal(run('- ‹›', 'bullets').result, '‹›')
  assert.equal(run('a\n‹›\nb', 'checks').result, 'a\n- [ ] ‹›\nb')
  assert.equal(run('a\n‹›\nb', 'quote').result, 'a\n> ‹›\nb')

  // Selection ending at the very start of line 2 does not touch line 2.
  assert.equal(run('‹first\n›second', 'bullets').result, '- ‹first\n›second')
  assert.equal(run('- ‹first\n›second', 'bullets').result, '‹first\n›second')
})

test('block wraps with safe fence length, inserts empty block, and removes fence inside or around', () => {
  assert.equal(run('‹const x = 1›', 'block').result, '```\n‹const x = 1›\n```')
  assert.deepEqual(marksOf('```\n‹const x = 1›\n```'), ['block'])
  assert.equal(run('```\n‹const x = 1›\n```', 'block').result, '‹const x = 1›')
  assert.equal(run('‹```\nconst x = 1\n```›', 'block').result, '‹const x = 1›')
  assert.equal(
    run('before\n```ts\ncon‹›st x = 1\n```\nafter', 'block').result,
    'before\ncon‹›st x = 1\nafter'
  )

  // Selection containing triple backticks gets a 4-backtick fence.
  const nested = run('‹example:\n```\nhi\n```›', 'block')
  assert.equal(nested.result, '````\n‹example:\n```\nhi\n```›\n````')
  assert.equal(run(nested.result, 'block').result, '‹example:\n```\nhi\n```›')

  // Inline selection puts the fenced block on lines of its own.
  assert.equal(run('before ‹code› after', 'block').result, 'before \n```\n‹code›\n```\n after')

  // Without selection: empty block with cursor on empty line inside; second call removes it.
  assert.equal(run('‹›', 'block').result, '```\n‹›\n```')
  assert.deepEqual(marksOf('```\n‹›\n```'), ['block'])
  assert.equal(run('```\n‹›\n```', 'block').result, '‹›')
  assert.equal(run('hello‹›', 'block').result, 'hello\n```\n‹›\n```')

  // Outside after a closed fenced block is not marked as block.
  assert.deepEqual(marksOf('```\ncode\n```\n‹outside›'), [])
})

test('table and rule insert with proper blank lines and selection', () => {
  const expectedTable = '| ‹Column 1› | Column 2 | Column 3 |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |'
  assert.equal(run('‹›', 'table').result, expectedTable)
  assert.equal(run('before‹›after', 'table').result, `before\n\n${expectedTable}\n\nafter`)
  assert.equal(run('before\n‹›\nafter', 'table').result, `before\n\n${expectedTable}\n\nafter`)
  assert.equal(run('before\n\n‹›\n\nafter', 'table').result, `before\n\n${expectedTable}\n\nafter`)
  assert.equal(run('before‹›', 'table').result, `before\n\n${expectedTable}`)

  // Custom column names (e.g. localized Japanese headers).
  assert.equal(
    run('‹›', 'table', ['項目', '説明', '備考']).result,
    '| ‹項目› | 説明 | 備考 |\n| --- | --- | --- |\n|  |  |  |\n|  |  |  |'
  )

  // Rule has an empty line before (not Setext heading) and after, with cursor behind it.
  assert.equal(run('‹›', 'rule').result, '---\n\n‹›')
  assert.equal(run('heading‹›', 'rule').result, 'heading\n\n---\n\n‹›')
  assert.equal(run('first‹›\nsecond', 'rule').result, 'first\n\n---\n\n‹›second')
  assert.equal(run('first\n‹›second', 'rule').result, 'first\n\n---\n\n‹›second')
  assert.equal(run('first\n\n‹›second', 'rule').result, 'first\n\n---\n\n‹›second')
})

test('stays fast on a 2 MB document and produces minimal edits', () => {
  const chunk = '## Section\n- plain text with **bold** and 日本語の文章\n\n```\nconst a = 1\n```\n\n'
  const repeats = Math.ceil((2 * 1024 * 1024) / chunk.length)
  const body = chunk.repeat(repeats) + 'tail target word'
  assert.ok(body.length >= 2 * 1024 * 1024)

  const targetStart = body.length - 4
  const targetEnd = body.length
  const t0 = performance.now()
  const edit = applyMark(body, targetStart, targetEnd, 'bold')
  const marks = marksAt(body, targetStart, targetEnd)
  const blockEdit = applyMark(body, targetStart, targetEnd, 'block')
  const elapsed = performance.now() - t0

  assert.ok(elapsed < 200, `expected < 200ms on 2 MB body, got ${elapsed.toFixed(1)}ms`)
  assert.equal(edit.from, targetStart)
  assert.equal(edit.to, targetEnd)
  assert.equal(edit.insert, '**word**')
  assert.deepEqual(marks, [])
  assert.equal(blockEdit.from, targetStart)
  assert.equal(blockEdit.to, targetEnd)
})

test('wordParts splits office document text into headings, paragraphs, and padded tables', () => {
  const text = [
    '# Rules',
    '',
    'Fast & plain',
    'Second paragraph',
    '',
    'Chapter 1\t12',
    '',
    'Name \t Note',
    'Alpha\tFirst line second line\tExtra',
    '',
    'A\tB\tC',
    '',
    '## 日本語の見出し',
    '####### Not a heading',
    '#NoSpace'
  ].join('\n')

  assert.deepEqual(wordParts(text), [
    { kind: 'heading', level: 1, text: 'Rules' },
    { kind: 'text', text: 'Fast & plain' },
    { kind: 'text', text: 'Second paragraph' },
    { kind: 'text', text: 'Chapter 1\t12' },
    {
      kind: 'table',
      rows: [
        ['Name', 'Note', ''],
        ['Alpha', 'First line second line', 'Extra']
      ]
    },
    { kind: 'table', rows: [['A', 'B', 'C']] },
    { kind: 'heading', level: 2, text: '日本語の見出し' },
    { kind: 'text', text: '####### Not a heading' },
    { kind: 'text', text: '#NoSpace' }
  ])

  // Empty lines separate two tables and never become parts.
  assert.deepEqual(wordParts('\n\na\tb\nc\td\n\ne\tf\ng\th\n\n'), [
    {
      kind: 'table',
      rows: [
        ['a', 'b'],
        ['c', 'd']
      ]
    },
    {
      kind: 'table',
      rows: [
        ['e', 'f'],
        ['g', 'h']
      ]
    }
  ])
  assert.deepEqual(wordParts('   \n\n  '), [])
})

test('sheetParts parses workbook sheets, keeps ragged row lengths, and tolerates ## in content', () => {
  const text = [
    '## 時間',
    '作業\t\thalf hour',
    '2026-01-01\t1.5',
    '',
    '## Empty',
    '',
    '## Notes',
    'row1\tval1',
    '## embedded heading',
    'row2\tval2\tval3'
  ].join('\n')

  const parsed = sheetParts(text)
  assert.deepEqual(parsed.slice(0, 3), [
    {
      name: '時間',
      rows: [
        ['作業', '', 'half hour'],
        ['2026-01-01', '1.5']
      ]
    },
    { name: 'Empty', rows: [] },
    { name: 'Notes', rows: [['row1', 'val1']] }
  ])
  // Text starting with ## may begin a new part without corrupting earlier sheets.
  assert.deepEqual(parsed[3], { name: 'embedded heading', rows: [['row2', 'val2', 'val3']] })
  assert.deepEqual(sheetParts(''), [])
})

test('slideParts parses numbered slides, keeps empty slides, and tolerates ## in slide text', () => {
  const text = [
    '## 2',
    'First Slide',
    'Bullet one',
    '',
    '## Heading inside slide',
    'Bullet two',
    '',
    '## 5',
    '',
    '## 10',
    '最終スライド',
    '## 99',
    'After numeric heading'
  ].join('\n')

  const parsed = slideParts(text)
  assert.deepEqual(parsed.slice(0, 3), [
    { number: 2, title: 'First Slide', lines: ['Bullet one', '## Heading inside slide', 'Bullet two'] },
    { number: 5, title: '', lines: [] },
    { number: 10, title: '最終スライド', lines: [] }
  ])
  assert.deepEqual(parsed[3], { number: 99, title: 'After numeric heading', lines: [] })
  assert.deepEqual(slideParts(''), [])
})

test('a table and a line leave what is selected where it is', () => {
  for (const mark of ['table', 'rule'] as const) {
    const { from, to, insert } = applyMark('keep this', 0, 9, mark)
    assert.equal(from, 9)
    assert.equal(to, 9)
    assert.ok(insert.startsWith('\n\n'))
  }
})
