const { test, after } = require('node:test') as typeof import('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')
const { double, served, text } = require('./mcpDouble.ts') as {
  double: (dir: string) => Double
  served: (dir: string) => Promise<Double & { url: string; stop: () => void }>
  text: (value: unknown) => object
}
type Double = {
  file: string
  set: (scene: import('./mcpDouble').Scene) => void
  log: () => Record<string, unknown>[]
  called: (tool: string) => { args: Record<string, unknown> }[]
}
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'linking-'))
// The settings of this computer are only ever looked for in a made-up home.
const home = path.join(root, 'home')
fs.mkdirSync(home)
Object.assign(process.env, { HOME: home, CLAUDE_CONFIG_DIR: home, CODEX_HOME: path.join(home, 'codex') })

const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
const { serverBook } = require('../dist/main/agents/servers') as typeof import('../main/agents/servers')
const { origins } =
  require('../dist/main/integrations/mcp/origins') as typeof import('../main/integrations/mcp/origins')
const { linking } =
  require('../dist/main/integrations/mcp/linking') as typeof import('../main/integrations/mcp/linking')
const { connections } =
  require('../dist/main/integrations/accounts') as typeof import('../main/integrations/accounts')
type Command = import('../shared/integrations/mcp').FeedCommand

const ends: (() => unknown)[] = []
after(async () => {
  for (const end of ends) await end()
  fs.rmSync(root, { recursive: true, force: true })
})
let count = 0
const place = () => path.join(root, String(++count))
const vault = { seal: (x: string) => 'sealed:' + x, unseal: (x: string) => x.slice(7) }
const reads = { annotations: { readOnlyHint: true } }
const asks = (name: string) => ({ inputSchema: { type: 'object', properties: { [name]: {} } } })
const tools = [
  { name: 'list_messages', ...asks('since'), ...reads },
  { name: 'get_message', ...asks('id'), ...reads },
  { name: 'search', ...asks('query') },
  { name: 'send_message', ...asks('text'), annotations: { readOnlyHint: false } }
]
const rows = [
  { id: 7, from: 'Aoi', subject: 'Plan', date: '2026-07-01T10:00:00Z' },
  { id: 8, from: 'River', subject: 'Draft', date: '2026-07-01T11:00:00Z' }
]
const answers = {
  list_messages: text({ messages: rows }),
  get_message: { by: 'id', each: { 7: text({ body: 'All of it' }), 8: text({ body: 'The other' }) } },
  search: text(rows)
}
function studio() {
  const s = open(':memory:')
  const book = serverBook(s, vault, () => undefined)
  const never = async () => {
    throw Error('No AI here')
  }
  const sources = origins(s, book, connections(s, vault), never, { limits: { answer: 4000, start: 10000 } })
  ends.push(() => sources.servers.stop())
  const links = linking(book, sources, async (id) => (await sources.links.read(id)).length)
  const act = (command: Command) => links.actions.feeds[1]({ command })
  return { s, book, act, sources }
}
/** What another app of this computer knows. */
const settings = (servers: object) =>
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: servers }))

test('What is found on this computer starts only after its whole command was agreed to', async () => {
  const made = double(place())
  made.set({ tools, answers })
  settings({ post: { command: made.file, args: ['--quiet'], env: { SERVER_KEY: 'hidden-value' } } })
  const { act } = studio()
  const [found] = (await act({ do: 'seen' })).seen!
  assert.equal(found.place, made.file + ' --quiet')
  assert.deepEqual([found.keys, found.known, found.from], [['SERVER_KEY'], false, 'claude'])
  assert.ok(!JSON.stringify(found).includes('hidden-value'))
  assert.equal(made.log().length, 0)
  const { name, file } = found
  // It changed after it was shown.
  settings({ post: { command: made.file, args: ['--loud'] } })
  await assert.rejects(act({ do: 'bring', name, file, print: found.print }), { message: 'File changed' })
  assert.deepEqual((await act({ do: 'servers' })).servers, [])
  const [now] = (await act({ do: 'seen' })).seen!
  const { server, servers } = await act({ do: 'bring', name, file, print: now.print })
  assert.deepEqual([servers![0].id, servers![0].agreed], [server, true])
  assert.equal(made.log().length, 0)
  const offered = (await act({ do: 'tools', server: server! })).tools!
  assert.deepEqual(
    offered.map((x) => [x.name, x.mark]),
    [
      ['list_messages', 'reads'],
      ['get_message', 'reads'],
      ['search', 'unmarked'],
      ['send_message', 'writes']
    ]
  )
  assert.equal(made.log().length, 1)
  assert.equal((await act({ do: 'seen' })).seen![0].known, true)
})

test('A server of the ledger that nobody agreed to is not started, and one that changed waits again', async () => {
  const made = double(place())
  made.set({ tools, answers })
  const { act, book } = studio()
  const plan = { kind: 'program' as const, command: made.file, args: [], env: {} }
  const server = book.bring('post', plan)
  const question = { server, tool: 'list_messages', args: {} }
  assert.equal((await act({ do: 'tools', server })).snag?.problem, 'serverChanged')
  assert.equal((await act({ do: 'try', question })).snag?.problem, 'serverChanged')
  assert.equal(made.log().length, 0)
  const [row] = (await act({ do: 'servers' })).servers!
  await assert.rejects(act({ do: 'agree', server, print: 'a'.repeat(64) }))
  await act({ do: 'agree', server, print: row.print })
  assert.ok((await act({ do: 'try', question })).trial)
  assert.equal(made.called('list_messages').length, 1)
})

test('A trial asks once, a writing tool never, and only what was tried can be connected', async () => {
  const made = double(place())
  made.set({ tools, answers })
  const { act, book } = studio()
  const server = book.bring('post', { kind: 'program', command: made.file, args: [], env: {} })
  book.agree(server, book.pick(server)!.whole)
  const refused = await act({ do: 'try', question: { server, tool: 'send_message', args: { text: 'x' } } })
  assert.equal(refused.snag?.problem, 'toolWrites')
  assert.equal(made.called('send_message').length, 0)
  const bad = {
    server,
    tool: 'list_messages',
    args: {},
    detail: { tool: 'send_message', args: { text: { $item: ['id'] } } }
  }
  assert.equal((await act({ do: 'try', question: bad })).snag?.problem, 'toolWrites')
  assert.equal(made.called('list_messages').length, 0)

  const unknown = { trial: crypto.randomUUID(), name: 'Post', fields: { list: [] }, every: 5 }
  await assert.rejects(act({ do: 'connect', ...unknown }), { message: 'File changed' })
  const { trial } = await act({
    do: 'try',
    question: {
      server,
      tool: 'list_messages',
      args: { since: 'monday' },
      detail: { tool: 'get_message', args: { id: { $item: ['id'] } } }
    }
  })
  assert.deepEqual(
    made.log().flatMap((x) => (x.tool ? [[x.tool, x.args]] : [])),
    [
      ['list_messages', { since: 'monday' }],
      ['get_message', { id: 7 }],
      ['get_message', { id: 8 }]
    ]
  )
  assert.deepEqual(trial!.fields.body, ['$detail', 'body'])
  const { linked, feeds } = await act({
    do: 'connect',
    trial: trial!.trial,
    name: 'Post',
    fields: trial!.fields,
    every: 15
  })
  assert.equal(linked!.count, 2)
  assert.deepEqual([feeds![0].id, feeds![0].every, feeds![0].tool], [linked!.id, 15, 'list_messages'])
  assert.deepEqual(feeds![0].feed.tool.args, { since: 'monday' })
  // Another interval or name needs no new look.
  const calls = made.log().length
  const after = (await act({ do: 'change', id: linked!.id, name: 'Letters', every: 60 })).feeds!
  assert.deepEqual([after[0].name, after[0].every], ['Letters', 60])
  assert.equal(made.log().length, calls)
  assert.deepEqual((await act({ do: 'remove', id: linked!.id })).feeds, [])
})

test('A key goes into the vault, and what waited for it goes on', async () => {
  const made = await served(place())
  ends.push(made.stop)
  made.set({ tools, answers, key: 'right-one' })
  const { act, book, s } = studio()
  const server = book.bring('post', { kind: 'url', url: made.url, transport: 'http', headers: {} })
  book.agree(server, book.pick(server)!.whole)
  assert.equal((await act({ do: 'tools', server })).snag?.problem, 'needsKey')
  const reply = await act({ do: 'key', server, name: 'Authorization', value: 'right-one' })
  assert.deepEqual([reply.servers![0].keys, reply.servers![0].agreed], [['Authorization'], true])
  assert.ok(!JSON.stringify(reply).includes('right-one'))
  assert.equal((await act({ do: 'tools', server })).tools!.length, 4)
  // A list without any messages is an answer as well.
  made.set({ tools, answers: { list_messages: text({ messages: [] }) }, key: 'right-one' })
  const { trial } = await act({ do: 'try', question: { server, tool: 'list_messages', args: {} } })
  assert.deepEqual(trial!.value, { messages: [] })
  made.set({
    tools,
    answers: { list_messages: { isError: true, content: [{ type: 'text', text: 'key right-one is odd' }] } },
    key: 'right-one'
  })
  const { snag } = await act({ do: 'try', question: { server, tool: 'list_messages', args: {} } })
  assert.equal(snag!.problem, 'toolFailed')
  assert.ok(!snag!.detail.includes('right-one'))
  assert.ok(!JSON.stringify(s.db.prepare('SELECT * FROM settings').all()).includes('"right-one'))
})

test('What it is set to is shown, and nothing that changed since then starts', async () => {
  const made = double(place())
  made.set({ tools, answers })
  const env = (more: object) =>
    settings({
      post: {
        command: made.file,
        args: ['a\u202eb'],
        env: { NODE_OPTIONS: '--no-warnings', SERVER_KEY: 'hidden-value', ...more }
      }
    })
  env({})
  const { act } = studio()
  const [found] = (await act({ do: 'seen' })).seen!
  assert.deepEqual(found.settings, [{ name: 'NODE_OPTIONS', value: '--no-warnings' }])
  assert.ok(!JSON.stringify(found).includes('hidden-value'))
  // Signs that turn the order of what is read are written out.
  assert.ok(found.place.endsWith('"a\\u{202e}b"'), found.place)
  const { name, file, print } = found
  for (const more of [{ NODE_OPTIONS: '--title=other' }, { SERVER_KEY: 'another-value' }]) {
    env(more)
    await assert.rejects(act({ do: 'bring', name, file, print }), { message: 'File changed' })
  }
  assert.equal(made.log().length, 0)
})
test('A change that cannot be read at once is taken back, and an item without a value does not stop a trial', async () => {
  const made = double(place())
  made.set({ tools, answers })
  const { act, book, sources, s } = studio()
  const server = book.bring('post', { kind: 'program', command: made.file, args: [], env: {} })
  book.agree(server, book.pick(server)!.whole)
  const look = async (args: object, more = {}) =>
    act({ do: 'try', question: { server, tool: 'list_messages', args: args as never, ...more } })
  const first = (await look({})).trial!
  const { linked } = await act({
    do: 'connect',
    trial: first.trial,
    name: 'Post',
    fields: first.fields,
    every: 5
  })
  const id = linked!.id
  s.set('letters:' + id, [
    { id: '7', sender: 'Aoi', subject: 'Plan', body: '', at: 1, unread: true, link: '', recipient: '' }
  ])
  const before = JSON.stringify(sources.feeds.account(id))
  const next = (await look({ since: 'monday' })).trial!
  made.set({
    tools,
    answers: { list_messages: { isError: true, content: [{ type: 'text', text: 'down' }] } }
  })
  const reply = await act({
    do: 'connect',
    id,
    trial: next.trial,
    name: 'Other',
    fields: next.fields,
    every: 5
  })
  assert.equal(reply.snag?.problem, 'toolFailed')
  assert.equal(JSON.stringify(sources.feeds.account(id)), before)
  assert.equal(sources.feeds.count(id), 1)
  const detail = { tool: 'get_message', args: { id: { $item: ['id'] } } }
  const some = (...messages: object[]) =>
    made.set({ tools, answers: { ...answers, list_messages: text({ messages }) } })
  some({ from: 'Ren', subject: 'No number' }, rows[0])
  assert.ok((await look({}, { detail })).trial)
  some({ from: 'Ren', subject: 'No number' })
  assert.equal((await look({}, { detail })).snag?.problem, 'valueMissing')
  made.set({ tools, answers: { list_messages: text({ ok: false, error: 'invalid_auth' }) } })
  assert.deepEqual((await look({})).snag, { problem: 'toolFailed', detail: 'invalid_auth' })
})
test('An answer that is cut off in the middle has a name as well', async () => {
  const http = require('node:http') as typeof import('node:http')
  const web = http.createServer(async (req, res) => {
    let sent = ''
    for await (const part of req) sent += part
    const { id, method } = JSON.parse(sent || '{}') as { id?: number; method?: string }
    if (id === undefined) return void res.writeHead(202).end()
    const result = method === 'initialize' ? { protocolVersion: '2025-06-18', capabilities: {} } : { tools }
    const said = JSON.stringify({ jsonrpc: '2.0', id, result })
    res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': said.length })
    if (method !== 'tools/call') return void res.end(said)
    res.write(said.slice(0, 20))
    setTimeout(() => res.destroy(), 30)
  })
  await new Promise<void>((ok) => web.listen(0, '127.0.0.1', ok))
  ends.push(() => web.close())
  const { port } = web.address() as import('node:net').AddressInfo
  const { act, book } = studio()
  const url = `http://127.0.0.1:${port}/mcp`
  const server = book.bring('web', { kind: 'url', url, transport: 'http', headers: {} })
  book.agree(server, book.pick(server)!.whole)
  const { snag } = await act({ do: 'try', question: { server, tool: 'list_messages', args: {} } })
  assert.equal(snag?.problem, 'network')
})
