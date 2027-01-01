const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict')
import type { Span } from '../core/text/inline'
const { inlineChanges, pairLines } =
  require('../dist/core/text/inline.js') as typeof import('../core/text/inline')

const slices = (text: string, spans: Span[]) => spans.map(([s, e]) => text.slice(s, e))

const strip = (text: string, spans: Span[]) => {
  let out = ''
  let pos = 0
  for (const [s, e] of spans) {
    out += text.slice(pos, s)
    pos = e
  }
  return out + text.slice(pos)
}

const isHigh = (c: number) => c >= 0xd800 && c <= 0xdbff
const isLow = (c: number) => c >= 0xdc00 && c <= 0xdfff

function assertValidSpans(text: string, spans: Span[]) {
  let prev = 0
  for (const [s, e] of spans) {
    assert.ok(Number.isInteger(s) && Number.isInteger(e), `non-integer span [${s}, ${e}]`)
    assert.ok(s >= prev && s < e && e <= text.length, `invalid span [${s}, ${e}] for len ${text.length}`)
    if (s > 0 && s < text.length) {
      assert.ok(
        !(isHigh(text.charCodeAt(s - 1)) && isLow(text.charCodeAt(s))),
        `start ${s} splits surrogate pair`
      )
    }
    if (e > 0 && e < text.length) {
      assert.ok(
        !(isHigh(text.charCodeAt(e - 1)) && isLow(text.charCodeAt(e))),
        `end ${e} splits surrogate pair`
      )
    }
    prev = e
  }
}

test('inlineChanges handles words, numbers, camelCase, snake_case, and kebab-case', () => {
  const cases: { name: string; before: string; after: string; b: string[]; a: string[] }[] = [
    { name: 'identical', before: 'const x = 1', after: 'const x = 1', b: [], a: [] },
    { name: 'both empty', before: '', after: '', b: [], a: [] },
    { name: 'pure insert', before: '', after: 'hello', b: [], a: ['hello'] },
    { name: 'pure delete', before: 'hello', after: '', b: ['hello'], a: [] },
    { name: 'whole word', before: 'the cat sat', after: 'the car sat', b: ['cat'], a: ['car'] },
    { name: 'whole number', before: 'port = 3000', after: 'port = 3005', b: ['3000'], a: ['3005'] },
    { name: 'camelCase hump', before: 'totalCount', after: 'totalSum', b: ['Count'], a: ['Sum'] },
    {
      name: 'camelCase extend',
      before: 'totalCount',
      after: 'totalCounter',
      b: ['Count'],
      a: ['Counter']
    },
    {
      name: 'acronym hump',
      before: 'getHTTPResponse()',
      after: 'getGRPCResponse()',
      b: ['HTTP'],
      a: ['GRPC']
    },
    {
      name: 'leading acronym',
      before: 'XMLHttpRequest',
      after: 'JSONHttpRequest',
      b: ['XML'],
      a: ['JSON']
    },
    { name: 'snake_case', before: 'total_count', after: 'total_sum', b: ['count'], a: ['sum'] },
    { name: 'kebab-case', before: 'total-count', after: 'total-sum', b: ['count'], a: ['sum'] },
    { name: 'digit hump', before: 'item1Name', after: 'item2Name', b: ['1'], a: ['2'] }
  ]

  for (const c of cases) {
    const res = inlineChanges(c.before, c.after)
    assertValidSpans(c.before, res.before)
    assertValidSpans(c.after, res.after)
    assert.deepEqual(slices(c.before, res.before), c.b, `${c.name} (before)`)
    assert.deepEqual(slices(c.after, res.after), c.a, `${c.name} (after)`)
    if (res.before.length > 0 || res.after.length > 0) {
      assert.equal(strip(c.before, res.before), strip(c.after, res.after), `${c.name} (strip)`)
    }
  }
})

test('inlineChanges handles Japanese, Chinese, Thai, emoji, and combining sequences', () => {
  const cases: { name: string; before: string; after: string; b: string[]; a: string[] }[] = [
    {
      name: 'Japanese sentence',
      before: '今日は良い天気です',
      after: '今日は悪い天気です',
      b: ['良い'],
      a: ['悪い']
    },
    {
      name: 'Japanese katakana with prolonged mark',
      before: 'サーバーを起動する',
      after: 'サーバーを停止する',
      b: ['起動'],
      a: ['停止']
    },
    {
      name: 'Chinese sentence',
      before: '中文测试字符串',
      after: '中文检查字符串',
      b: ['测试'],
      a: ['检查']
    },
    {
      name: 'Thai sentence',
      before: 'ภาษาไทยทดสอบ',
      after: 'ภาษาไทยใช้งาน',
      b: ['ทดสอบ'],
      a: ['ใช้งาน']
    },
    {
      name: 'emoji ZWJ family',
      before: 'hi 👨‍👩‍👧‍👦 ok',
      after: 'hi 👩‍👩‍👧‍👦 ok',
      b: ['👨‍👩‍👧‍👦'],
      a: ['👩‍👩‍👧‍👦']
    },
    {
      name: 'emoji ZWJ vs single',
      before: 'ok 👨‍👩‍👧‍👦!',
      after: 'ok 👨!',
      b: ['👨‍👩‍👧‍👦'],
      a: ['👨']
    },
    {
      name: 'skin tone modifier',
      before: 'ok 👍🏽!',
      after: 'ok 👍🏿!',
      b: ['👍🏽'],
      a: ['👍🏿']
    },
    {
      name: 'skin tone removed without splitting',
      before: 'ok 👍🏽!',
      after: 'ok 👍!',
      b: ['👍🏽'],
      a: ['👍']
    },
    {
      name: 'flag regional indicators',
      before: 'flag 🇯🇵 done',
      after: 'flag 🇺🇸 done',
      b: ['🇯🇵'],
      a: ['🇺🇸']
    },
    {
      name: 'combining sequence NFD',
      before: 'visit cafe\u0301 now',
      after: 'visit cafe now',
      b: ['cafe\u0301'],
      a: ['cafe']
    },
    {
      name: 'stacked combining marks',
      before: 'ok a\u0301!',
      after: 'ok a\u0301\u0327!',
      b: ['a\u0301'],
      a: ['a\u0301\u0327']
    },
    {
      name: 'keycap emoji sequence',
      before: 'step 1\ufe0f\u20e3 go',
      after: 'step 2\ufe0f\u20e3 go',
      b: ['1\ufe0f\u20e3'],
      a: ['2\ufe0f\u20e3']
    }
  ]

  for (const c of cases) {
    const res = inlineChanges(c.before, c.after)
    assertValidSpans(c.before, res.before)
    assertValidSpans(c.after, res.after)
    assert.deepEqual(slices(c.before, res.before), c.b, `${c.name} (before)`)
    assert.deepEqual(slices(c.after, res.after), c.a, `${c.name} (after)`)
    assert.equal(strip(c.before, res.before), strip(c.after, res.after), `${c.name} (strip)`)
  }
})

test('inlineChanges merges across whitespace or short single punctuation and respects 65% rewrite limit', () => {
  const mergeCases: { name: string; before: string; after: string; b: string[]; a: string[] }[] = [
    {
      name: 'merge across whitespace',
      before: 'return foo bar;',
      after: 'return baz qux;',
      b: ['foo bar'],
      a: ['baz qux']
    },
    {
      name: 'merge across single dot',
      before: 'return obj.old;',
      after: 'return res.new;',
      b: ['obj.old'],
      a: ['res.new']
    },
    {
      name: 'merge across underscore when both halves change',
      before: 'let old_count = 1;',
      after: 'let new_sum = 1;',
      b: ['old_count'],
      a: ['new_sum']
    },
    {
      name: 'do not merge across comma plus space',
      before: 'call(alpha, beta)',
      after: 'call(gamma, delta)',
      b: ['alpha', 'beta'],
      a: ['gamma', 'delta']
    },
    {
      name: 'do not merge across two punctuation tokens',
      before: 'return a..b;',
      after: 'return x..y;',
      b: ['a', 'b'],
      a: ['x', 'y']
    },
    {
      name: 'do not merge across 2-unit emoji',
      before: 'return foo😀bar;',
      after: 'return baz😀qux;',
      b: ['foo', 'bar'],
      a: ['baz', 'qux']
    },
    {
      name: 'do not merge across single-char word',
      before: 'return foo 1 bar;',
      after: 'return baz 1 qux;',
      b: ['foo', 'bar'],
      a: ['baz', 'qux']
    }
  ]

  for (const c of mergeCases) {
    const res = inlineChanges(c.before, c.after)
    assertValidSpans(c.before, res.before)
    assertValidSpans(c.after, res.after)
    assert.deepEqual(slices(c.before, res.before), c.b, `${c.name} (before)`)
    assert.deepEqual(slices(c.after, res.after), c.a, `${c.name} (after)`)
    assert.equal(strip(c.before, res.before), strip(c.after, res.after), `${c.name} (strip)`)
  }

  // Full rewrite (> 65% of non-space chars of BOTH lines changed).
  assert.deepEqual(inlineChanges('const alpha = 1', 'return beta + 2'), { before: [], after: [] })
  assert.deepEqual(inlineChanges('apple', 'orange'), { before: [], after: [] })

  // Exactly 65% changed (13 of 20 non-space chars) is still reported.
  const keep7 = 'abcdefg'
  const exact65 = inlineChanges(`${keep7} ${'x'.repeat(13)}`, `${keep7} ${'y'.repeat(13)}`)
  assert.deepEqual(slices(`${keep7} ${'x'.repeat(13)}`, exact65.before), ['x'.repeat(13)])
  assert.deepEqual(slices(`${keep7} ${'y'.repeat(13)}`, exact65.after), ['y'.repeat(13)])

  // 66% changed on both lines (66 of 100) returns empty spans.
  const over65 = inlineChanges(`${'a'.repeat(34)} ${'x'.repeat(66)}`, `${'a'.repeat(34)} ${'y'.repeat(66)}`)
  assert.deepEqual(over65, { before: [], after: [] })

  // > 65% on only ONE line (pure append) is still reported.
  const appended = inlineChanges('foo', 'foo bar baz qux quux')
  assert.deepEqual(appended.before, [])
  assert.deepEqual(slices('foo bar baz qux quux', appended.after), [' bar baz qux quux'])
})

test('inlineChanges reports whitespace-only and leading/trailing whitespace differences', () => {
  const cases: { before: string; after: string; b: Span[]; a: Span[] }[] = [
    { before: 'foo', after: '  foo', b: [], a: [[0, 2]] },
    { before: '  foo', after: 'foo', b: [[0, 2]], a: [] },
    { before: '  foo', after: '    foo', b: [[0, 2]], a: [[0, 4]] },
    { before: 'foo  ', after: 'foo', b: [[3, 5]], a: [] },
    { before: 'foo', after: 'foo\t', b: [], a: [[3, 4]] },
    {
      before: '  foo  ',
      after: '    foo ',
      b: [
        [0, 2],
        [5, 7]
      ],
      a: [
        [0, 4],
        [7, 8]
      ]
    },
    { before: '  ', after: '    ', b: [[0, 2]], a: [[0, 4]] },
    { before: '\t', after: '  ', b: [[0, 1]], a: [[0, 2]] },
    { before: 'foo  bar', after: 'foo bar', b: [[3, 5]], a: [[3, 4]] }
  ]

  for (const c of cases) {
    const res = inlineChanges(c.before, c.after)
    assert.deepEqual(res.before, c.b, `before for ${JSON.stringify(c.before)} -> ${JSON.stringify(c.after)}`)
    assert.deepEqual(res.after, c.a, `after for ${JSON.stringify(c.before)} -> ${JSON.stringify(c.after)}`)
    assert.equal(strip(c.before, res.before), strip(c.after, res.after))
  }
})

test('inlineChanges bounds work at 40000 token product and finishes 100k-char lines under 20 ms', () => {
  // Large shared prefix + >200 differing tokens on each side (>40000 product) returns trimmed middle.
  const prefix = 'keep '.repeat(600)
  const suffix = ' tail'
  const midB = Array.from({ length: 220 }, (_, i) => `old${i}a`).join(' ')
  const midA = Array.from({ length: 220 }, (_, i) => `new${i}b`).join(' ')
  const bLine = prefix + midB + suffix
  const aLine = prefix + midA + suffix
  const bounded = inlineChanges(bLine, aLine)
  assert.deepEqual(bounded.before, [[prefix.length, prefix.length + midB.length]])
  assert.deepEqual(bounded.after, [[prefix.length, prefix.length + midA.length]])
  assert.equal(strip(bLine, bounded.before), strip(aLine, bounded.after))

  // Warm up JIT once before measuring 100k-char lines.
  inlineChanges('warm up line one', 'warm up line two')

  const inputs: [string, string, string][] = [
    ['100k identical', 'a '.repeat(50000), 'a '.repeat(50000)],
    [
      '100k ascii single change',
      'word '.repeat(10000) + 'before ' + 'word '.repeat(10000),
      'word '.repeat(10000) + 'after ' + 'word '.repeat(10000)
    ],
    ['100k ascii full rewrite', 'alpha '.repeat(17000), 'omega '.repeat(17000)],
    [
      '100k ascii 60/40 fallback',
      'same '.repeat(12000) + 'old '.repeat(10000),
      'same '.repeat(12000) + 'new '.repeat(10000)
    ],
    [
      '100k Japanese single change',
      '日本語テスト。'.repeat(7200) + '古い' + '日本語テスト。'.repeat(7200),
      '日本語テスト。'.repeat(7200) + '新しい' + '日本語テスト。'.repeat(7200)
    ],
    [
      '100k Japanese full rewrite',
      '今日は良い天気です。'.repeat(10000),
      '明日は雨が降ります。'.repeat(10000)
    ],
    [
      '100k contiguous Han single change',
      '漢'.repeat(50000) + '字' + '漢'.repeat(50000),
      '漢'.repeat(50000) + '文' + '漢'.repeat(50000)
    ],
    [
      '100k single identifier',
      'a'.repeat(50000) + 'x' + 'a'.repeat(50000),
      'a'.repeat(50000) + 'y' + 'a'.repeat(50000)
    ],
    ['100k emoji lines', '👨‍👩‍👧‍👦 '.repeat(9000) + '👍🏽', '👨‍👩‍👧‍👦 '.repeat(9000) + '👍🏿'],
    ['100k Thai full rewrite', 'ภาษาไทยทดสอบ'.repeat(8500), 'ภาษาไทยใช้งาน'.repeat(8500)],
    ['100k Han vs single char', '漢'.repeat(100000), 'あ']
  ]

  for (const [label, b, a] of inputs) {
    const start = performance.now()
    const res = inlineChanges(b, a)
    const elapsed = performance.now() - start
    assert.ok(elapsed < 20, `${label} took ${elapsed.toFixed(2)} ms (>= 20 ms)`)
    assertValidSpans(b, res.before)
    assertValidSpans(a, res.after)
    if (res.before.length > 0 || res.after.length > 0) {
      assert.equal(strip(b, res.before), strip(a, res.after), `${label} strip mismatch`)
    }
  }
})

test('pairLines pairs consecutive remove/add blocks bidirectionally', () => {
  const mk = (kinds: ('add' | 'remove' | 'same')[]) => kinds.map((kind) => ({ kind }))

  // Equal counts: pair i with i in both directions.
  const eq = pairLines(mk(['same', 'remove', 'remove', 'add', 'add', 'same']))
  assert.deepEqual(
    [...eq.entries()].sort((a, b) => a[0] - b[0]),
    [
      [1, 3],
      [2, 4],
      [3, 1],
      [4, 2]
    ]
  )

  // Unequal counts: pair first min(n, m).
  const moreAdds = pairLines(mk(['remove', 'add', 'add', 'add']))
  assert.deepEqual(
    [...moreAdds.entries()],
    [
      [0, 1],
      [1, 0]
    ]
  )

  const moreRemoves = pairLines(mk(['remove', 'remove', 'remove', 'add']))
  assert.deepEqual(
    [...moreRemoves.entries()],
    [
      [0, 3],
      [3, 0]
    ]
  )

  // Adds followed by removes or separated by same are not paired.
  assert.equal(pairLines(mk(['add', 'remove'])).size, 0)
  assert.equal(pairLines(mk(['remove', 'same', 'add'])).size, 0)
  assert.equal(pairLines(mk(['same', 'add', 'add'])).size, 0)
  assert.equal(pairLines([]).size, 0)

  // Multiple blocks including back-to-back remove/add runs.
  const multi = pairLines(mk(['remove', 'add', 'remove', 'remove', 'add', 'same', 'remove', 'add']))
  assert.deepEqual(
    [...multi.entries()].sort((a, b) => a[0] - b[0]),
    [
      [0, 1],
      [1, 0],
      [2, 4],
      [4, 2],
      [6, 7],
      [7, 6]
    ]
  )
})

test('inlineChanges satisfies randomized property invariants (seeded)', () => {
  let state = 0x5eed1234
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state
  }
  const pick = <T>(arr: readonly T[]): T => arr[next() % arr.length]

  const pieces = [
    'foo',
    'bar',
    'totalCount',
    'totalSum',
    'HTTPServer',
    'snake_case',
    'kebab-case',
    '123',
    '456',
    ' ',
    '  ',
    '\t',
    '.',
    ',',
    '_',
    '-',
    '(',
    ')',
    ';',
    '日本語',
    'テスト',
    '漢字',
    '中文',
    'ภาษาไทย',
    '😀',
    '👨‍👩‍👧‍👦',
    '🇯🇵',
    '🇺🇸',
    '👍🏽',
    '👍🏿',
    'e\u0301',
    '1\ufe0f\u20e3',
    '。',
    '「',
    '」',
    'café'
  ] as const

  for (let trial = 0; trial < 500; trial++) {
    const len = next() % 18
    const base: string[] = []
    for (let i = 0; i < len; i++) base.push(pick(pieces))
    const edited = base.slice()
    const edits = 1 + (next() % 4)
    for (let e = 0; e < edits; e++) {
      const op = next() % 3
      const idx = edited.length ? next() % edited.length : 0
      if (op === 0) edited.splice(idx, 0, pick(pieces))
      else if (op === 1 && edited.length) edited.splice(idx, 1)
      else if (edited.length) edited[idx] = pick(pieces)
    }
    const before = base.join('')
    const after = edited.join('')
    const res = inlineChanges(before, after)

    assertValidSpans(before, res.before)
    assertValidSpans(after, res.after)
    if (res.before.length > 0 || res.after.length > 0) {
      assert.equal(
        strip(before, res.before),
        strip(after, res.after),
        `trial ${trial} failed for ${JSON.stringify(before)} -> ${JSON.stringify(after)}`
      )
    }
  }
})
