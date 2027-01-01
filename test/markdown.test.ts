const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict')
import type { Block, Inline } from '../core/text/markdown'
const { parseMarkdown, parseInline, splitBlocks } =
  require('../dist/core/text/markdown.js') as typeof import('../core/text/markdown')

function maxBlockDepth(blocks: Block[]): number {
  let max = 0
  for (const b of blocks) {
    if (b.type === 'quote') max = Math.max(max, 1 + maxBlockDepth(b.blocks))
    else if (b.type === 'list') {
      for (const item of b.items) max = Math.max(max, 1 + maxBlockDepth(item.blocks))
    }
  }
  return max
}

function maxInlineDepth(nodes: Inline[]): number {
  let max = 0
  for (const n of nodes) {
    if (n.type === 'strong' || n.type === 'em' || n.type === 'del' || n.type === 'link') {
      max = Math.max(max, 1 + maxInlineDepth(n.children))
    }
  }
  return max
}

test('ATX headings, thematic breaks, and soft/hard paragraph breaks', () => {
  const md = [
    '# Title ##',
    '###### Level 6',
    '#NotAHeading',
    '---',
    '***',
    '- - -',
    'line one',
    'line two  ',
    'line three\\',
    'line four\\\\',
    'line five'
  ].join('\n')
  assert.deepEqual(parseMarkdown(md), [
    { type: 'heading', level: 1, children: [{ type: 'text', text: 'Title' }] },
    { type: 'heading', level: 6, children: [{ type: 'text', text: 'Level 6' }] },
    { type: 'paragraph', children: [{ type: 'text', text: '#NotAHeading' }] },
    { type: 'rule' },
    { type: 'rule' },
    { type: 'rule' },
    {
      type: 'paragraph',
      children: [
        { type: 'text', text: 'line one' },
        { type: 'break' },
        { type: 'text', text: 'line two' },
        { type: 'break' },
        { type: 'text', text: 'line three' },
        { type: 'break' },
        { type: 'text', text: 'line four\\' },
        { type: 'break' },
        { type: 'text', text: 'line five' }
      ]
    }
  ])
})

test('fenced code blocks with backticks, tildes, longer closing fences, info strings, and unclosed state', () => {
  const closed = [
    '```ts title="app.ts"',
    'const x = 1',
    '````',
    '',
    '~~~~c\\+\\+',
    '~~~',
    'int main() {}',
    '~~~~',
    '',
    '  ```py',
    '  def f():',
    '      return 1',
    '  ```'
  ].join('\n')
  assert.deepEqual(parseMarkdown(closed), [
    { type: 'code', language: 'ts title="app.ts"', text: 'const x = 1', open: false },
    { type: 'code', language: 'c++', text: '~~~\nint main() {}', open: false },
    { type: 'code', language: 'py', text: 'def f():\n    return 1', open: false }
  ])

  const openFence = '```json\n{"a": 1}\n```not-closing\n{"b": 2}'
  assert.deepEqual(parseMarkdown(openFence), [
    { type: 'code', language: 'json', text: '{"a": 1}\n```not-closing\n{"b": 2}', open: true }
  ])

  // Backticks in a backtick info string make it an inline code span, not a fence.
  assert.deepEqual(parseMarkdown('```inline```'), [
    { type: 'paragraph', children: [{ type: 'code', text: 'inline' }] }
  ])
})

test('indented lists with nesting, start numbers, tight/loose detection, and task items', () => {
  const md = [
    '- [x] done task',
    '- [ ] pending task',
    '  - nested a',
    '  - nested b',
    '- [X] upper x',
    '',
    '3. third',
    '',
    '4. fourth',
    '',
    '   second paragraph',
    '',
    '1) paren one',
    '2) paren two'
  ].join('\n')
  assert.deepEqual(parseMarkdown(md), [
    {
      type: 'list',
      ordered: false,
      start: 1,
      tight: true,
      items: [
        { checked: true, blocks: [{ type: 'paragraph', children: [{ type: 'text', text: 'done task' }] }] },
        {
          checked: false,
          blocks: [
            { type: 'paragraph', children: [{ type: 'text', text: 'pending task' }] },
            {
              type: 'list',
              ordered: false,
              start: 1,
              tight: true,
              items: [
                { blocks: [{ type: 'paragraph', children: [{ type: 'text', text: 'nested a' }] }] },
                { blocks: [{ type: 'paragraph', children: [{ type: 'text', text: 'nested b' }] }] }
              ]
            }
          ]
        },
        { checked: true, blocks: [{ type: 'paragraph', children: [{ type: 'text', text: 'upper x' }] }] }
      ]
    },
    {
      type: 'list',
      ordered: true,
      start: 3,
      tight: false,
      items: [
        { blocks: [{ type: 'paragraph', children: [{ type: 'text', text: 'third' }] }] },
        {
          blocks: [
            { type: 'paragraph', children: [{ type: 'text', text: 'fourth' }] },
            { type: 'paragraph', children: [{ type: 'text', text: 'second paragraph' }] }
          ]
        }
      ]
    },
    {
      type: 'list',
      ordered: true,
      start: 1,
      tight: true,
      items: [
        { blocks: [{ type: 'paragraph', children: [{ type: 'text', text: 'paren one' }] }] },
        { blocks: [{ type: 'paragraph', children: [{ type: 'text', text: 'paren two' }] }] }
      ]
    }
  ])

  // Task syntax requires space after ]; link syntax inside a list item is not a task.
  assert.deepEqual(parseMarkdown('- [x](https://example.org)\n- [x]nospace'), [
    {
      type: 'list',
      ordered: false,
      start: 1,
      tight: true,
      items: [
        {
          blocks: [
            {
              type: 'paragraph',
              children: [
                { type: 'link', href: 'https://example.org', children: [{ type: 'text', text: 'x' }] }
              ]
            }
          ]
        },
        { blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '[x]nospace' }] }] }
      ]
    }
  ])

  // Blank line inside a nested list or fenced code does not make the outer list loose.
  const nestedLoose = ['- a', '  - sub 1', '', '  - sub 2', '- b'].join('\n')
  const parsed = parseMarkdown(nestedLoose)
  assert.equal(parsed.length, 1)
  assert.equal(parsed[0].type, 'list')
  if (parsed[0].type === 'list') {
    assert.equal(parsed[0].tight, true)
    const nested = parsed[0].items[0].blocks[1]
    assert.equal(nested.type, 'list')
    if (nested.type === 'list') assert.equal(nested.tight, false)
  }
})

test('block quotes with nesting and inner blocks', () => {
  const md = ['> outer line', '>', '> > inner quote', '> > - item'].join('\n')
  assert.deepEqual(parseMarkdown(md), [
    {
      type: 'quote',
      blocks: [
        { type: 'paragraph', children: [{ type: 'text', text: 'outer line' }] },
        {
          type: 'quote',
          blocks: [
            { type: 'paragraph', children: [{ type: 'text', text: 'inner quote' }] },
            {
              type: 'list',
              ordered: false,
              start: 1,
              tight: true,
              items: [{ blocks: [{ type: 'paragraph', children: [{ type: 'text', text: 'item' }] }] }]
            }
          ]
        }
      ]
    }
  ])
})

test('tables with alignment, escaped pipes, pipes in code spans, and incomplete streaming state', () => {
  const md = [
    '| Name | Expr | Code | Align |',
    '| :--- | :---: | ---: | --- |',
    '| union | a \\| b | `A | B` | ok |',
    '| multi | x\\\\ | `` `p | q` `` | extra | ignored |',
    '| short |'
  ].join('\n')
  assert.deepEqual(parseMarkdown(md), [
    {
      type: 'table',
      align: ['left', 'center', 'right', null],
      head: [
        [{ type: 'text', text: 'Name' }],
        [{ type: 'text', text: 'Expr' }],
        [{ type: 'text', text: 'Code' }],
        [{ type: 'text', text: 'Align' }]
      ],
      rows: [
        [
          [{ type: 'text', text: 'union' }],
          [{ type: 'text', text: 'a | b' }],
          [{ type: 'code', text: 'A | B' }],
          [{ type: 'text', text: 'ok' }]
        ],
        [
          [{ type: 'text', text: 'multi' }],
          [{ type: 'text', text: 'x\\' }],
          [{ type: 'code', text: '`p | q`' }],
          [{ type: 'text', text: 'extra' }]
        ],
        [[{ type: 'text', text: 'short' }], [], [], []]
      ]
    }
  ])

  // Without delimiter row, table-like header stays a paragraph.
  assert.deepEqual(parseMarkdown('| a | b |'), [
    { type: 'paragraph', children: [{ type: 'text', text: '| a | b |' }] }
  ])
  assert.deepEqual(parseMarkdown('| a | b |\n| ---'), [
    {
      type: 'paragraph',
      children: [{ type: 'text', text: '| a | b |' }, { type: 'break' }, { type: 'text', text: '| ---' }]
    }
  ])
  assert.deepEqual(parseMarkdown('| a | b |\n| --- | --- |'), [
    {
      type: 'table',
      align: [null, null],
      head: [[{ type: 'text', text: 'a' }], [{ type: 'text', text: 'b' }]],
      rows: []
    }
  ])
})

test('emphasis, strikethrough, snake_case, Japanese text without spaces, and unclosed tails', () => {
  assert.deepEqual(parseInline('snake_case_name and foo__bar__baz and 1_000_000'), [
    { type: 'text', text: 'snake_case_name and foo__bar__baz and 1_000_000' }
  ])
  assert.deepEqual(parseInline('*em* _em2_ **strong** __strong2__ ***both*** ~~del~~'), [
    { type: 'em', children: [{ type: 'text', text: 'em' }] },
    { type: 'text', text: ' ' },
    { type: 'em', children: [{ type: 'text', text: 'em2' }] },
    { type: 'text', text: ' ' },
    { type: 'strong', children: [{ type: 'text', text: 'strong' }] },
    { type: 'text', text: ' ' },
    { type: 'strong', children: [{ type: 'text', text: 'strong2' }] },
    { type: 'text', text: ' ' },
    { type: 'em', children: [{ type: 'strong', children: [{ type: 'text', text: 'both' }] }] },
    { type: 'text', text: ' ' },
    { type: 'del', children: [{ type: 'text', text: 'del' }] }
  ])

  // Japanese directly adjacent to emphasis and full-width punctuation without spaces.
  assert.deepEqual(parseInline('日本語**太字**です'), [
    { type: 'text', text: '日本語' },
    { type: 'strong', children: [{ type: 'text', text: '太字' }] },
    { type: 'text', text: 'です' }
  ])
  assert.deepEqual(parseInline('日本語**「重要」**です'), [
    { type: 'text', text: '日本語' },
    { type: 'strong', children: [{ type: 'text', text: '「重要」' }] },
    { type: 'text', text: 'です' }
  ])
  assert.deepEqual(parseInline('**「重要」**ですと*「斜体」*や~~「削除」~~と_強調_確認'), [
    { type: 'strong', children: [{ type: 'text', text: '「重要」' }] },
    { type: 'text', text: 'ですと' },
    { type: 'em', children: [{ type: 'text', text: '「斜体」' }] },
    { type: 'text', text: 'や' },
    { type: 'del', children: [{ type: 'text', text: '「削除」' }] },
    { type: 'text', text: 'と' },
    { type: 'em', children: [{ type: 'text', text: '強調' }] },
    { type: 'text', text: '確認' }
  ])

  // Single tilde ranges stay text; unclosed bold stays text; backslash escapes work.
  assert.deepEqual(parseInline('10~20円、30~40円'), [{ type: 'text', text: '10~20円、30~40円' }])
  assert.deepEqual(parseInline('prefix **unclosed bold'), [{ type: 'text', text: 'prefix **unclosed bold' }])
  assert.deepEqual(parseInline('\\*not em\\* and \\`not code\\` and \\a'), [
    { type: 'text', text: '*not em* and `not code` and \\a' }
  ])
})

test('code spans with multiple backticks and repository paths staying code', () => {
  assert.deepEqual(parseInline('`` `a` `` and `src/a/b.ts:42` and `  ` and `a\nb`'), [
    { type: 'code', text: '`a`' },
    { type: 'text', text: ' and ' },
    { type: 'code', text: 'src/a/b.ts:42' },
    { type: 'text', text: ' and ' },
    { type: 'code', text: '  ' },
    { type: 'text', text: ' and ' },
    { type: 'code', text: 'a b' }
  ])
})

test('links, file links, disallowed schemes, raw HTML, and autolinks incl. Japanese punctuation', () => {
  assert.deepEqual(
    parseInline('[**docs**](https://example.org/a_(b)) and [mail](mailto:dev@example.invalid)'),
    [
      {
        type: 'link',
        href: 'https://example.org/a_(b)',
        children: [{ type: 'strong', children: [{ type: 'text', text: 'docs' }] }]
      },
      { type: 'text', text: ' and ' },
      {
        type: 'link',
        href: 'mailto:dev@example.invalid',
        children: [{ type: 'text', text: 'mail' }]
      }
    ]
  )

  assert.deepEqual(
    parseInline(
      '[rel](src/a/b.ts:42) [`hash`](./c.ts#L12) [abs](/etc/hosts) [uri](file:///tmp/my%20file.ts#L7) [readme](README.md:5) [win](C:/src/app.ts:9)'
    ),
    [
      { type: 'file', path: 'src/a/b.ts', line: 42, text: 'rel' },
      { type: 'text', text: ' ' },
      { type: 'file', path: './c.ts', line: 12, text: 'hash' },
      { type: 'text', text: ' ' },
      { type: 'file', path: '/etc/hosts', text: 'abs' },
      { type: 'text', text: ' ' },
      { type: 'file', path: '/tmp/my file.ts', line: 7, text: 'uri' },
      { type: 'text', text: ' ' },
      { type: 'file', path: 'README.md', line: 5, text: 'readme' },
      { type: 'text', text: ' ' },
      { type: 'file', path: 'C:/src/app.ts', line: 9, text: 'win' }
    ]
  )

  // Disallowed schemes and raw HTML stay plain text.
  const unsafe =
    '[x](javascript:alert(1)) [y](data:text/html,<b>hi</b>) [z](ftp://example.org) [w](custom:foo) [p](//example.org) [h](#top) <script>alert(1)</script>'
  assert.deepEqual(parseInline(unsafe), [{ type: 'text', text: unsafe }])

  // Autolinks with balanced parentheses and Japanese punctuation.
  assert.deepEqual(
    parseInline(
      '参照: https://example.org/path。次、（https://example.org/wiki/Markdown_(markup)）と「https://example.org/a」、(https://example.org/x_(y)).'
    ),
    [
      { type: 'text', text: '参照: ' },
      {
        type: 'link',
        href: 'https://example.org/path',
        children: [{ type: 'text', text: 'https://example.org/path' }]
      },
      { type: 'text', text: '。次、（' },
      {
        type: 'link',
        href: 'https://example.org/wiki/Markdown_(markup)',
        children: [{ type: 'text', text: 'https://example.org/wiki/Markdown_(markup)' }]
      },
      { type: 'text', text: '）と「' },
      {
        type: 'link',
        href: 'https://example.org/a',
        children: [{ type: 'text', text: 'https://example.org/a' }]
      },
      { type: 'text', text: '」、(' },
      {
        type: 'link',
        href: 'https://example.org/x_(y)',
        children: [{ type: 'text', text: 'https://example.org/x_(y)' }]
      },
      { type: 'text', text: ').' }
    ]
  )

  // Angle-bracket autolinks and unwrapped autolink inside explicit markdown link.
  assert.deepEqual(
    parseInline(
      '<https://example.org> [https://example.org/a](https://example.org/b) **https://example.org/c**'
    ),
    [
      {
        type: 'link',
        href: 'https://example.org',
        children: [{ type: 'text', text: 'https://example.org' }]
      },
      { type: 'text', text: ' ' },
      {
        type: 'link',
        href: 'https://example.org/b',
        children: [{ type: 'text', text: 'https://example.org/a' }]
      },
      { type: 'text', text: ' ' },
      {
        type: 'strong',
        children: [
          {
            type: 'link',
            href: 'https://example.org/c',
            children: [{ type: 'text', text: 'https://example.org/c' }]
          }
        ]
      }
    ]
  )
})

test('nesting depth is capped at 12 for quotes, lists, and inline formatting', () => {
  const deepQuote = parseMarkdown('> '.repeat(20) + 'deep')
  assert.equal(maxBlockDepth(deepQuote), 12)

  const deepListLines = Array.from({ length: 20 }, (_, i) => '  '.repeat(i) + `- item ${i}`)
  const deepList = parseMarkdown(deepListLines.join('\n'))
  assert.equal(maxBlockDepth(deepList), 12)

  const deepInline = parseInline('**a '.repeat(20) + 'core' + ' a**'.repeat(20))
  assert.equal(maxInlineDepth(deepInline), 12)
})

test('splitBlocks keeps fences, lists, and tables intact and satisfies properties across every streaming prefix', () => {
  const richSample = [
    '# 設計の概要',
    '',
    '日本語の**「重要」**な説明と[ファイル](core/text/markdown.ts:12)やhttps://example.org/docs。',
    '次の行はソフト改行  ',
    'ハード改行\\',
    '続き',
    '',
    '```ts',
    'function greet(name: string) {',
    '',
    '  return `hi ${name}`',
    '}',
    '```',
    '',
    '- [x] 項目 1',
    '  - 入れ子 1',
    '  - 入れ子 2',
    '',
    '- [ ] 項目 2',
    '',
    '  2つ目の段落',
    '',
    '| 項目 | 式 | コード |',
    '| :--- | :---: | ---: |',
    '| A | a \\| b | `x | y` |',
    '| B | ok | `src/a.ts:10` |',
    '',
    '> 引用の1行目',
    '> > ネスト引用',
    '',
    '---',
    '',
    '3. 開始番号付き',
    '4. 続き',
    '',
    '最後の段落 ~~削除~~ と `snake_case_name` と <raw>html</raw>.'
  ].join('\n')

  // Verify well-formed document splits without breaking inside fences, lists, or tables.
  const fullPieces = splitBlocks(richSample)
  assert.equal(fullPieces.join(''), richSample)
  assert.deepEqual(fullPieces.flatMap(parseMarkdown), parseMarkdown(richSample))
  assert.ok(
    fullPieces.some((p) => p.includes('```ts') && p.includes('return `hi ${name}`') && p.includes('\n```\n'))
  )
  assert.ok(fullPieces.some((p) => p.includes('- [x] 項目 1') && p.includes('2つ目の段落')))
  assert.ok(fullPieces.some((p) => p.includes('| 項目 |') && p.includes('| B |')))

  // Property tests over EVERY single prefix of the rich sample.
  let prevPieces: string[] = []
  for (let len = 0; len <= richSample.length; len++) {
    const prefix = richSample.slice(0, len)
    const pieces = splitBlocks(prefix)
    const parsed = parseMarkdown(prefix)
    assert.equal(pieces.join(''), prefix, `concat mismatch at prefix ${len}`)
    assert.deepEqual(pieces.flatMap(parseMarkdown), parsed, `parse mismatch at prefix ${len}`)

    const stableCount = Math.max(0, prevPieces.length - 2)
    for (let i = 0; i < stableCount; i++) {
      assert.equal(pieces[i], prevPieces[i], `piece ${i} mutated when advancing from ${len - 1} to ${len}`)
    }
    prevPieces = pieces
  }

  // Exact CRLF preservation in splitBlocks.
  const crlf = '# Title\r\n\r\nFirst\r\nSecond\r\n\r\n- a\r\n- b\r\n'
  const crlfPieces = splitBlocks(crlf)
  assert.equal(crlfPieces.join(''), crlf)
  assert.deepEqual(crlfPieces.flatMap(parseMarkdown), parseMarkdown(crlf))
})

test('200 KB adversarial inputs parse in under 200 ms each', () => {
  const cases: [string, string][] = [
    ['nested [', '['.repeat(200_000)],
    ['balanced []', '['.repeat(100_000) + ']'.repeat(100_000)],
    ['unclosed link dest', '[a]('.repeat(50_000)],
    ['repeated *', '*'.repeat(200_000)],
    ['nested **a', '**a '.repeat(25_000) + 'x' + ' a**'.repeat(25_000)],
    ['unmatched *a', '*a '.repeat(66_000)],
    ['nested >', '>'.repeat(200_000)],
    ['nested > space', '> '.repeat(100_000)],
    ['backticks single', '`'.repeat(200_000)],
    ['backticks unmatched', '`a '.repeat(66_000)],
    ['pipes line', '|'.repeat(200_000)],
    ['wide table', '|a'.repeat(30_000) + '\n' + '|-'.repeat(30_000) + '\n' + '|1'.repeat(30_000)]
  ]
  for (const [label, input] of cases) {
    const start = performance.now()
    const blocks = parseMarkdown(input)
    const elapsed = performance.now() - start
    assert.ok(Array.isArray(blocks), label)
    assert.ok(elapsed < 200, `${label} took ${elapsed.toFixed(1)} ms (limit 200 ms)`)
  }
})

test('a one-line summary keeps the words and drops the marks', () => {
  const { plainLine } = require('../dist/core/text/markdown.js') as typeof import('../core/text/markdown')
  assert.equal(plainLine('`a.ts` の **値** を [直した](https://example.org)'), 'a.ts の 値 を 直した')
  assert.equal(plainLine('## Done\n\n- one\n- two\n\n> three'), 'Done one two three')
  assert.equal(plainLine('```ts\nconst a = 1'), 'const a = 1')
  assert.equal(plainLine(''), '')
})
