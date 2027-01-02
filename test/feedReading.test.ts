const { test } = require('node:test') as typeof import('node:test')
const assert = require('node:assert/strict')
const { held, rowsOf, guess, guessList, sample, timeOf, nothing, refusal, pruned, linkOf } =
  require('../dist/core/inbox/reading') as typeof import('../core/inbox/reading')
const { fill, listArgs, itemArgs } =
  require('../dist/core/inbox/slots') as typeof import('../core/inbox/slots')
const { markOf, shapeText, asksOf } =
  require('../dist/core/agents/tools') as typeof import('../core/agents/tools')
const { secretsOf, hide, unkeyed } =
  require('../dist/core/agents/masks') as typeof import('../core/agents/masks')

const text = (value: string) => ({ content: [{ type: 'text', text: value }] })
test('Data is found in every form a reply may have', () => {
  const list = [{ id: 1 }, { id: 2 }]
  assert.deepEqual(held({ structuredContent: { items: list }, ...text('two items') }).value, { items: list })
  assert.deepEqual(held({ structuredContent: { result: JSON.stringify(list) } }).value, list)
  assert.deepEqual(held(text(JSON.stringify({ items: list }))).value, { items: list })
  assert.deepEqual(
    held(text('Here it is:\n```json\n' + JSON.stringify(list, null, 2) + '\n```\nDone.')).value,
    list
  )
  assert.deepEqual(held(text('Found 2 items: ' + JSON.stringify(list) + ' (end)')).value, list)
  const apart = { content: list.map((x) => ({ type: 'text', text: JSON.stringify(x) })) }
  assert.deepEqual(held(apart).value, list)
  assert.equal(held(text('[1] Aoi: ready\n[2] Ren: late')).value, undefined)
  const words = held(text('Aoi: The plan [draft] is ready'))
  assert.equal(words.value, undefined)
  assert.equal(words.words, 'Aoi: The plan [draft] is ready')
  // A box that only repeats the words adds nothing to them.
  assert.equal(held({ structuredContent: { result: 'just words' }, ...text('just words') }).value, undefined)
})
test('An empty answer is not the same as one that cannot be read', () => {
  assert.deepEqual(rowsOf([], []), [])
  assert.deepEqual(rowsOf({ count: 0 }, ['items']), [])
  assert.equal(rowsOf('text', ['items']), undefined)
  assert.deepEqual(rowsOf({ id: 7 }, []), [{ id: 7 }])
  assert.ok(nothing('No messages found.'))
  assert.ok(nothing(' '))
  assert.ok(!nothing('Nobody: answers\nNo: really'))
})
test('No text a stranger wrote takes long to read', () => {
  const many = 100000
  for (const [name, value] of Object.entries({
    fenced: '```\n' + '\n'.repeat(many) + 'x',
    spaced: '```\n' + ' \n'.repeat(many) + 'x',
    lines: 'Hello' + '\n'.repeat(many) + 'x',
    fences: 'Hi ' + '```'.repeat(many),
    opened: '```\n'.repeat(many),
    brackets: 'Hi\n' + '[\n'.repeat(many),
    spaces: 'Hi ' + ' '.repeat(many) + 'x',
    signed: 'eyJ-'.repeat(many),
    dots: ('eyJ' + 'a'.repeat(12) + '.').repeat(many / 10),
    words: 'No '.repeat(many)
  })) {
    const before = performance.now()
    const { words } = held(text(value))
    nothing(words)
    hide(words, [])
    sample({ body: words, subject: words, at: words }, { body: ['body'], subject: ['subject'], at: ['at'] })
    assert.ok(performance.now() - before < 1000, name + ' took ' + (performance.now() - before))
  }
})
test('What went wrong is not taken for an empty list', () => {
  for (const x of [
    'No results',
    'There are no new messages.',
    '0 items',
    'None',
    'No issues match your search.'
  ])
    assert.ok(nothing(x), x)
  for (const x of [
    'No valid token. Sign in again.',
    'No access to these messages',
    'Not authorized',
    'No messages could be loaded',
    'No connection'
  ])
    assert.ok(!nothing(x), x)
  assert.equal(refusal({ ok: false, error: 'invalid_auth' }), 'invalid_auth')
  assert.equal(refusal({ messages: null, error: { message: 'Slow down', text: 'Slow down' } }), 'Slow down')
  assert.equal(refusal({ status: 401, message: 'Unauthorized' }), 'Unauthorized · 401')
  for (const x of [{ ok: true, messages: [] }, { error: null }, { errors: [], count: 0 }, [], 'x'])
    assert.equal(refusal(x), undefined)
})
test('The fields are guessed from common names, and the outermost list is taken', () => {
  const chat = {
    ok: true,
    messages: [
      {
        ts: '1767225600.000200',
        user: { id: 'U1', name: 'Aoi' },
        text: 'The plan is ready',
        permalink: 'https://chat.example.org/p1',
        reactions: [{ name: 'eyes', count: 2 }]
      }
    ]
  }
  assert.deepEqual(guessList(chat), ['messages'])
  const fields = guess(chat)
  assert.deepEqual(sample(chat.messages[0], fields), {
    key: '1767225600.000200',
    sender: 'Aoi',
    subject: '',
    body: 'The plan is ready',
    at: 1767225600000,
    link: 'https://chat.example.org/p1'
  })
  const mail = {
    messages: [
      {
        id: 'm1',
        threadId: 't1',
        from: 'Ren <ren@example.org>',
        subject: 'Hours',
        snippet: 'Please look',
        date: 'Mon, 29 Dec 2026 09:00:00 +0900'
      }
    ]
  }
  const read = sample(mail.messages[0], guess(mail))
  assert.deepEqual(
    [read.key, read.sender, read.subject, read.body],
    ['m1', 'Ren <ren@example.org>', 'Hours', 'Please look']
  )
  assert.equal(read.at, Date.parse('2026-12-29T00:00:00Z'))
  const events = [
    {
      id: 'e1',
      summary: 'Review',
      start: { dateTime: '2027-01-03T10:00:00+09:00' },
      organizer: { email: 'a@example.org' }
    }
  ]
  const event = sample(events[0], guess(events))
  assert.deepEqual(
    [event.subject, event.sender, event.at],
    ['Review', 'a@example.org', Date.parse('2027-01-03T01:00:00Z')]
  )
  const issues = {
    issue: {
      number: 4,
      comments: [{ id: 9, createdUser: { name: 'Mio' }, content: 'Done', created: '2026-12-30T00:00:00Z' }]
    }
  }
  const issue = guess(issues)
  assert.deepEqual(issue.list, ['issue', 'comments'])
  assert.deepEqual(sample(issues.issue.comments[0], issue).sender, 'Mio')
})
test('Times and links are only taken when they are ones', () => {
  const at = Date.UTC(2026, 0, 1)
  for (const x of [at, at / 1000, String(at / 1000), at * 1000, '2026-01-01T00:00:00Z', at / 1000 + '.0001'])
    assert.equal(timeOf(x), at, String(x))
  // Where the person is, a day begins at midnight.
  assert.equal(timeOf('2027-01-10'), new Date(2027, 0, 10).getTime())
  for (const x of ['soon', '12', 7, '', null, {}]) assert.equal(timeOf(x), undefined)
  assert.equal(linkOf('https://example.org/a'), 'https://example.org/a')
  for (const x of [
    'javascript:alert(1)',
    'http://example.org',
    'file:///etc/passwd',
    'https://' + 'a:b@' + 'example.org'
  ])
    assert.equal(linkOf(x), '')
})
test('Arguments change only at the known words', () => {
  const now = new Date(2027, 0, 2, 9, 30).getTime()
  const schema = {
    properties: { since: { type: 'string' }, oldest: { type: 'string' }, newest: { type: 'number' } }
  }
  const args = listArgs.parse({
    since: { $slot: 'ago', form: 'day', days: 3 },
    oldest: { $slot: 'last', form: 'seconds' },
    newest: { $slot: 'now', form: 'seconds' },
    filter: { day: { $slot: 'today', form: 'day' }, words: ['{{now}}', '$(date)'] }
  })
  assert.deepEqual(fill(args, { now, last: now - 60000 }, schema), {
    since: '2026-12-30',
    oldest: String(now / 1000 - 360),
    newest: now / 1000,
    filter: { day: '2027-01-02', words: ['{{now}}', '$(date)'] }
  })
  assert.equal(fill(args, { now }, schema).oldest, String(new Date(2026, 11, 26).getTime() / 1000))
  for (const wrong of [
    { a: { $slot: 'yesterday' } },
    { a: { $slot: 'now', form: 'iso', plus: 1 } },
    { a: { $item: ['id'] } },
    { a: [{ $slot: 'now(); exit' }] }
  ])
    assert.ok(!listArgs.safeParse(wrong).success, JSON.stringify(wrong))
  assert.ok(!itemArgs.safeParse({ id: 4 }).success)
  const one = itemArgs.parse({ id: { $item: ['key', 'id'] }, full: true })
  assert.deepEqual(fill(one, { now }, { properties: { id: { type: 'integer' } } }, { key: { id: '12' } }), {
    id: 12,
    full: true
  })
  assert.throws(() => fill(one, { now }, {}, { key: {} }))
})
test('What speaks for changing something always wins', () => {
  assert.equal(markOf({ annotations: { readOnlyHint: true } }), 'reads')
  assert.equal(markOf({ annotations: { readOnlyHint: true, destructiveHint: true } }), 'writes')
  assert.equal(markOf({ annotations: { readOnlyHint: false } }), 'writes')
  assert.equal(markOf({ annotations: {} }), 'unmarked')
  assert.equal(markOf({}), 'unmarked')
})
test('The form of a tool is the same in another order and with other explanations', () => {
  const one = {
    type: 'object',
    properties: { title: { type: 'string', description: 'One' }, n: { type: 'number' } },
    required: ['n']
  }
  const same = {
    required: ['n'],
    properties: { n: { type: 'number' }, title: { description: 'Two', type: 'string' } },
    type: 'object'
  }
  assert.equal(shapeText(one), shapeText(same))
  assert.notEqual(shapeText(one), shapeText({ ...one, required: [] }))
  assert.notEqual(shapeText(one), shapeText({ ...one, properties: { n: { type: 'number' } } }))
  const asks = asksOf({
    inputSchema: {
      properties: {
        q: { anyOf: [{ type: 'null' }, { type: 'string' }] },
        kind: { enum: ['a', 'b'] },
        n: { type: 'integer' }
      },
      required: ['n']
    }
  })
  assert.deepEqual(
    asks.map((x) => [x.name, x.kind, x.required]),
    [
      ['n', 'number', true],
      ['q', 'text', false],
      ['kind', 'choice', false]
    ]
  )
})
test('Secrets of a server are found again wherever they are repeated', () => {
  const secrets = secretsOf({
    kind: 'program',
    command: 'server',
    args: [
      '--token',
      'tok-abcdef',
      '--api-key=zzz999zzz',
      'https://example.org/x?key=inquery1',
      '--verbose',
      'plain'
    ],
    env: { SERVER_KEY: 'from env "1"', DEBUG: 'true' }
  })
  const said = hide(
    'plain tok-abcdef zzz999zzz inquery1 from env "1" ' +
      JSON.stringify('from env "1"') +
      ' true ' +
      'ghp' +
      '_abcdefghij0123456789',
    secrets
  )
  assert.equal(said, 'plain ••• ••• ••• ••• "•••" true •••')
  const web = secretsOf({
    kind: 'url',
    url: 'https://example.org/u/Abcdefgh0123456789Abcdefgh/mcp?k=alpha%20beta',
    transport: 'http',
    headers: { Authorization: 'Bearer very-secret' }
  })
  assert.equal(
    hide('very-secret alpha beta alpha%20beta Abcdefgh0123456789Abcdefgh example.org', web),
    '••• ••• ••• ••• example.org'
  )
  // Parts of a value are found as well, and words that are no secret stay as they are.
  const parts = { kind: 'program' as const, command: 'x', args: [] }
  const told = (env: Record<string, string>, words: string) => unkeyed({ ...parts, env }, words)
  assert.equal(
    told({ DATABASE_URL: 'postgres://' + 'app:pw-Secret9' + '@db.example/x' }, 'for app: pw-Secret9'),
    'for app: •••'
  )
  assert.equal(
    told({ GITHUB_TOOLSETS: 'issues', API_TOKEN: 'issue-key' }, 'list_issues issue-key'),
    'list_issues •••'
  )
  const basic = { Authorization: 'Basic ' + btoa('me:pw-Secret9') }
  const site = {
    kind: 'url' as const,
    url: 'https://a.example/mcp',
    transport: 'http' as const,
    headers: basic
  }
  assert.equal(unkeyed(site, 'user me pw-Secret9'), 'user me •••')
  // A key at the edge of what is cut does not leave its first half.
  const clean = (x: string) => told({ TOK: 'Zq9-long-secret-value-77' }, x)
  assert.ok(
    !JSON.stringify(pruned({ t: 'a'.repeat(1985) + 'Zq9-long-secret-value-77' }, clean)).includes('Zq9')
  )
  const token = ['eyJhbGciOiJIUzI1', 'eyJzdWIiOiIxMjM0', 'c2lnbmF0dXJlMTIz'].join('.')
  assert.equal(hide('a ' + token + ' b', []), 'a ••• b')
})
