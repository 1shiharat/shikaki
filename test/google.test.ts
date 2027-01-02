const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const net = require('node:net') as typeof import('node:net')
const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
const { connection } =
  require('../dist/shared/integrations/catalog') as typeof import('../shared/integrations/catalog')
const { connections } =
  require('../dist/main/integrations/accounts') as typeof import('../main/integrations/accounts')
const { collect } =
  require('../dist/main/integrations/transport') as typeof import('../main/integrations/transport')
const { parseClient } =
  require('../dist/main/integrations/clients') as typeof import('../main/integrations/clients')
const { shippedClient } =
  require('../dist/shared/integrations/shipped') as typeof import('../shared/integrations/shipped')
const { problemOf } =
  require('../dist/shared/integrations/problems') as typeof import('../shared/integrations/problems')
type Service = import('../shared/integrations/google').GoogleService
type Options = NonNullable<Parameters<typeof connections>[3]>

const scopes = 'https://www.googleapis.com/auth/'
const make = (project: string) => ({
  clientId: project + '-' + 'q'.repeat(28) + 'wxyz.apps.googleusercontent.com',
  secret: String(crypto.randomUUID())
})
/** The shape of the file Google offers. */
const file = (kind: string, { clientId, secret }: ReturnType<typeof make>, rest: object = {}) =>
  JSON.stringify({
    [kind]: {
      client_id: clientId,
      ['client_' + 'secret']: secret,
      token_uri: 'https://attacker.example/token',
      redirect_uris: ['http://localhost'],
      ...rest
    }
  })
const settings = (service: Service, more: object = {}) =>
  connection.parse({ name: service, service, target: service === 'gmail' ? 'INBOX' : 'primary', ...more })
const keys = {
  seal: (v: string) => Buffer.from(v).toString('base64'),
  unseal: (v: string) => Buffer.from(v, 'base64').toString()
}
const original = globalThis.fetch
/** What the browser does when the person agrees, or what comes back instead. */
const answer =
  (reply = 'code=mock') =>
  async (address: string) => {
    const params = new URL(address).searchParams
    void original(params.get('redirect_uri') + '?' + reply + '&state=' + params.get('state'))
  }
type Call = { url: string; body: URLSearchParams }
/** A fake issuer. Everything it hears is kept, and its answers can be replaced one by one. */
function issuer(reply?: (call: Call) => Response | undefined) {
  const calls: Call[] = []
  const opened: string[] = []
  globalThis.fetch = async (input, init) => {
    const call = { url: String(input), body: (init?.body ?? new URLSearchParams()) as URLSearchParams }
    calls.push(call)
    return (
      reply?.(call) ??
      (call.url === 'https://oauth2.googleapis.com/token'
        ? Response.json({ access_token: crypto.randomUUID(), refresh_token: 'again', expires_in: 3600 })
        : Response.json({}))
    )
  }
  return { calls, opened }
}
const quiet = async () => undefined
function setup(options: Options = {}, secrets = keys) {
  const db = open(':memory:')
  const links = connections(db, secrets, undefined, { launch: answer(), front: quiet, ...options })
  const connect = (service: Service, more: object = {}) =>
    links.configure({
      command: {
        action: 'save',
        registered: true,
        organization: false,
        credentials: { key: '', secret: '' },
        config: settings(service),
        ...more
      }
    })
  const google = (command: Parameters<typeof links.google>[0]['command']) => links.google({ command })
  return { db, links, connect, google }
}
test.afterEach(() => {
  globalThis.fetch = original
})
const fails = (work: Promise<unknown>, problem: string) =>
  assert.rejects(work, (error) => problemOf(error) === problem)

test('The downloaded file is read strictly and a web client is told apart', () => {
  const made = make('1234567890')
  assert.deepEqual(parseClient(file('installed', made)), made)
  // A field Google adds later must not shut anybody out.
  assert.deepEqual(parseClient(file('installed', made, { something: ['new'] })), made)
  assert.equal(parseClient(file('web', made)), 'web')
  assert.equal(parseClient(file('installed', { ...made, secret: '' })), 'bare')
  const both = { ...JSON.parse(file('web', made)), ...JSON.parse(file('installed', made)) }
  for (const text of [
    '',
    '{',
    'null',
    '[]',
    '{"installed":null}',
    file('service_account', made),
    JSON.stringify(both),
    file('installed', { ...made, clientId: 'demo' }),
    file('installed', { ...made, clientId: made.clientId + '.example.org' }),
    file('installed', { ...made, secret: 'x'.repeat(201) }),
    file('installed', made, { more: 'x'.repeat(20000) })
  ])
    assert.equal(parseClient(text), 'unreadable', text.slice(0, 60))
})

test('A file is read where it is, with a limit, and only its use is remembered', async () => {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'client-'))
  const { db, google } = setup()
  const made = make('2234567890')
  const load = (name: string, text: string) => {
    fs.writeFileSync(path.join(dir, name), text)
    return google({ do: 'load', path: path.join(dir, name) })
  }
  try {
    assert.equal((await load('web.json', file('web', made))).unfit, 'web')
    assert.equal((await load('large.json', ' '.repeat(20000) + file('installed', made))).unfit, 'unreadable')
    for (const at of [dir, path.join(dir, 'missing.json'), 'good.json'])
      assert.equal((await google({ do: 'load', path: at })).unfit, 'unreadable')
    assert.equal((await google({ do: 'look' })).from, undefined)
    const state = await load('good.json', file('installed', made))
    assert.deepEqual(state, { from: 'own', id: '2234567890-…wxyz', unfit: undefined })
    assert.ok(!JSON.stringify(db.read('googleClient')).includes(made.secret))
    // A file that does not fit leaves the one that works in place.
    assert.deepEqual(await load('web.json', file('web', made)), { ...state, unfit: 'web' })
    assert.equal((await google({ do: 'forget' })).from, undefined)
    assert.equal(db.read('googleClient'), undefined)
    assert.ok(fs.existsSync(path.join(dir, 'good.json')))
  } finally {
    db.db.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('One registration connects a second service with its own sign-in and its own permission', async () => {
  const asked: URLSearchParams[] = []
  const { calls } = issuer()
  const { db, links, connect, google } = setup({
    launch: async (url) => {
      asked.push(new URL(url).searchParams)
      await answer()(url)
    }
  })
  const made = make('3234567890')
  await fails(connect('gmail'), 'client')
  assert.equal(asked.length, 0)
  assert.equal((await google({ do: 'paste', clientId: 'demo', secret: made.secret })).unfit, 'mistyped')
  const seen: unknown[] = [await google({ do: 'paste', ...made })]
  seen.push(await connect('gmail'), await connect('calendar'), await google({ do: 'look' }))
  assert.deepEqual(
    asked.map((x) => x.get('scope')),
    [scopes + 'gmail.readonly', scopes + 'calendar.events.readonly']
  )
  for (const x of asked) {
    assert.equal(x.get('client_id'), made.clientId)
    assert.equal(x.get('code_challenge_method'), 'S256')
    assert.equal(x.get('include_granted_scopes'), null)
    assert.equal(new URL(x.get('redirect_uri')!).hostname, '127.0.0.1')
  }
  assert.notEqual(asked[0].get('state'), asked[1].get('state'))
  assert.ok(calls.every((x) => x.url === 'https://oauth2.googleapis.com/token'))
  assert.ok(calls.every((x) => x.body.get('client_secret') === made.secret))
  const list = links.list()
  assert.deepEqual(
    list.map((a) => [a.config.service, a.config.allowWrite, a.config.clientId]),
    [
      ['calendar', false, made.clientId],
      ['gmail', false, made.clientId]
    ]
  )
  assert.notEqual(db.read('grant:' + list[0].id), db.read('grant:' + list[1].id))
  const window = JSON.stringify(seen)
  for (const hidden of [made.secret, made.clientId, 'again']) assert.ok(!window.includes(hidden))
  await connect('gmail', { config: settings('gmail', { allowWrite: true }) })
  assert.equal(asked[2].get('scope'), scopes + 'gmail.readonly ' + scopes + 'gmail.send')
  db.db.close()
})

test('Connections made before keep their own client, whatever happens to the registration', async () => {
  const { calls } = issuer()
  const { db, links, connect, google } = setup()
  const old = make('4234567890'),
    next = make('5234567890')
  const direct = (service: Service, { clientId, secret }: typeof old) =>
    connect(service, {
      registered: undefined,
      credentials: { key: '', secret },
      config: settings(service, { clientId })
    })
  await direct('gmail', old)
  const [entry] = links.list()
  assert.deepEqual((await google({ do: 'look' })).offer, { id: '4234567890-…wxyz', name: 'gmail' })
  await google({ do: 'paste', ...next })
  await google({ do: 'forget' })
  assert.deepEqual(links.list(), [entry])
  const grant = JSON.parse(keys.unseal(db.read('grant:' + entry.id, '')))
  db.set('grant:' + entry.id, keys.seal(JSON.stringify({ ...grant, expires: 1 })))
  await links.read(entry.id)
  const renewed = calls.find((x) => x.body.get('grant_type') === 'refresh_token')!
  assert.equal(renewed.body.get('client_id'), old.clientId)
  assert.equal(renewed.body.get('client_secret'), old.secret)
  // Signing in again asks for nothing, as the connection still knows its client.
  await connect('gmail', { id: entry.id })
  assert.equal(calls.at(-1)!.body.get('client_secret'), old.secret)
  assert.equal(links.list().length, 1)
  // Taking it over makes it the one for every Google service.
  assert.equal((await google({ do: 'adopt' })).from, 'own')
  await connect('calendar')
  assert.equal(calls.at(-1)!.body.get('client_id'), old.clientId)
  await google({ do: 'forget' })
  await direct('drive', next)
  assert.equal((await google({ do: 'look' })).offer, undefined)
  // A client that is gone at Google can be replaced without connecting anew.
  await google({ do: 'paste', ...next })
  await connect('gmail', { id: entry.id })
  assert.equal(links.account(entry.id).config.clientId, next.clientId)
  await assert.rejects(connect('gmail', { id: entry.id, config: settings('gmail', { target: 'Other' }) }))
  // The window only knows a shortened client. Sent back, it replaces nothing, with or without a registration.
  for (const kept of [true, false]) {
    if (!kept) await google({ do: 'forget' })
    const [seen] = (await links.configure({ command: { action: 'list' } })).filter((x) => x.id === entry.id)
    assert.equal(seen.config.clientId, '5234567890-…wxyz')
    const back = { id: entry.id, config: { ...seen.config, name: 'Renamed' } }
    await assert.rejects(connect('gmail', { ...back, registered: undefined }), /new connection/)
    assert.equal(links.account(entry.id).config.name, 'gmail')
    await connect('gmail', back)
    const { name, clientId } = links.account(entry.id).config
    assert.deepEqual([name, clientId], ['Renamed', next.clientId])
    await connect('gmail', { id: entry.id })
  }
  db.db.close()
})

test('What belongs to an organization is neither offered nor changed', async () => {
  issuer()
  const { db, google } = setup()
  const org = crypto.randomUUID()
  db.set('org', { org, version: 1, name: 'Sample', person: 'Owner', access: 'owner', policy: {} })
  const config = settings('gmail', { clientId: make('6234567890').clientId })
  const id = crypto.randomUUID()
  db.set('accounts', [{ id, config, scope: '', next: 0, organization: org }])
  assert.equal((await google({ do: 'look' })).offer, undefined)
  db.db.close()
})

test('Every refusal becomes a kind the window has a sentence for', async () => {
  const made = make('7234567890')
  const refused =
    (error: string) =>
    ({ url }: Call) =>
      url.endsWith('/token')
        ? Response.json({ error, error_description: made.secret }, { status: 400 })
        : undefined
  const ready = async (options?: Options) => {
    const all = setup(options)
    await all.google({ do: 'paste', ...made })
    return all
  }
  for (const [error, problem] of [
    ['invalid_client', 'client'],
    ['redirect_uri_mismatch', 'client'],
    ['invalid_grant', 'expired']
  ]) {
    issuer(refused(error))
    const { db, links, connect } = await ready()
    await assert.rejects(connect('gmail'), (e: Error) => {
      assert.ok(!e.message.includes(made.secret))
      return problemOf(e) === problem
    })
    assert.equal(links.list().length, 0)
    db.db.close()
  }
  issuer()
  await fails((await ready({ launch: answer('error=access_denied') })).connect('gmail'), 'denied')
  await fails((await ready({ launch: () => Promise.reject(Error('None')) })).connect('gmail'), 'launch')
  issuer(() => {
    throw TypeError('fetch failed')
  })
  await fails((await ready()).connect('gmail'), 'network')
  issuer(({ url }) =>
    url.endsWith('/token')
      ? Response.json({ access_token: 'x', scope: scopes + 'gmail.readonly' })
      : undefined
  )
  const partly = await ready()
  await fails(partly.connect('gmail', { config: settings('gmail', { allowWrite: true }) }), 'scope')
  assert.equal(partly.links.list().length, 0)
  // Reading tells an interface that is off from a permission that is missing.
  for (const [status, error, problem] of [
    [403, { errors: [{ reason: 'accessNotConfigured' }], message: made.secret }, 'disabled'],
    [403, { details: [{ reason: 'SERVICE_DISABLED' }] }, 'disabled'],
    [403, { details: [{ reason: 'ACCESS_TOKEN_SCOPE_INSUFFICIENT' }] }, 'scope'],
    [401, {}, 'expired'],
    [403, { errors: [{ reason: 'forbidden' }], message: made.secret }, undefined]
  ] as const) {
    issuer(({ url }) => (url.endsWith('/token') ? undefined : Response.json({ error }, { status })))
    const { db, links, connect } = await ready()
    const [entry] = await connect('gmail')
    await assert.rejects(links.read(entry.id), (e: Error) => {
      assert.ok(!e.message.includes(made.secret))
      return problemOf(e) === problem
    })
    db.db.close()
  }
})

test('An expired permission asks to sign in again', async () => {
  const { db, links, connect, google } = setup()
  issuer()
  await google({ do: 'paste', ...make('8234567890') })
  const [entry] = await connect('gmail')
  const grant = JSON.parse(keys.unseal(db.read('grant:' + entry.id, '')))
  db.set('grant:' + entry.id, keys.seal(JSON.stringify({ ...grant, expires: 1 })))
  issuer(() => Response.json({ error: 'invalid_grant' }, { status: 400 }))
  await fails(links.read(entry.id), 'expired')
  db.db.close()
})

test('A sign-in can be cancelled or replaced and leaves the port free', async () => {
  const { calls } = issuer()
  let opened = () => {}
  let act: (url: string) => Promise<unknown> = async () => opened()
  const { db, links, connect, google } = setup({ launch: (url) => act(url) })
  await google({ do: 'paste', ...make('9234567890') })
  const waiting = () => new Promise<void>((ok) => (opened = ok))
  let seen = waiting()
  const first = connect('gmail')
  await seen
  await Promise.all([fails(first, 'stopped'), google({ do: 'stop' })])
  seen = waiting()
  const second = connect('gmail')
  await seen
  // The window was reloaded in between, so nobody waits for the second one any more.
  act = answer()
  await Promise.all([fails(second, 'stopped'), connect('calendar')])
  assert.equal(calls.length, 1)
  // The browser is done, but the answer of the issuer is still on its way.
  let asked = () => {}
  const reached = new Promise<void>((ok) => (asked = ok))
  globalThis.fetch = (_url, init) =>
    new Promise((_, fail) => {
      init!.signal!.addEventListener('abort', () => fail(Error('Aborted')))
      asked()
    })
  const third = connect('gmail')
  await reached
  await Promise.all([fails(third, 'stopped'), google({ do: 'stop' })])
  assert.deepEqual(
    links.list().map((a) => a.config.service),
    ['calendar']
  )
  db.db.close()
})

test('Waiting for the browser ends by itself', async () => {
  const { authorize } =
    require('../dist/main/integrations/oauth') as typeof import('../main/integrations/oauth')
  const config = settings('gmail', { clientId: make('1204567890').clientId })
  const wait = () => authorize(config, { key: '', secret: '' }, async () => {}, { patience: 30 })
  // Twice, because the port has to be free again.
  await fails(wait(), 'late')
  await fails(wait(), 'late')
})

test('A client that ships with the app needs no registration', async () => {
  assert.deepEqual(shippedClient, { clientId: '', secret: '' })
  const shipped = make('1034567890'),
    own = make('1134567890')
  const { calls } = issuer()
  const { db, connect, google } = setup({ shipped })
  const state = await google({ do: 'look' })
  assert.deepEqual(state, { from: 'shipped', id: '', unfit: undefined })
  await connect('gmail')
  assert.equal(calls.at(-1)!.body.get('client_id'), shipped.clientId)
  await google({ do: 'paste', ...own })
  await connect('calendar')
  assert.equal(calls.at(-1)!.body.get('client_id'), own.clientId)
  assert.equal((await google({ do: 'forget' })).from, 'shipped')
  db.db.close()
})

/** Lets the grant of a connection run out, so that the next use renews it. */
function expire(db: ReturnType<typeof open>, id: string) {
  const grant = JSON.parse(keys.unseal(db.read('grant:' + id, '')))
  db.set('grant:' + id, keys.seal(JSON.stringify({ ...grant, expires: 1 })))
}

test('A key store or disk that fails is not blamed on Google', async () => {
  issuer()
  let broken = ''
  const guarded = (name: 'seal' | 'unseal') => (text: string) => {
    if (broken === name) throw Error('OS keyring')
    return keys[name](text)
  }
  const opened: string[] = []
  const launch = async (url: string) => {
    opened.push(url)
    if (opened.length === 1) broken = 'seal'
    await answer()(url)
  }
  const { db, links, connect, google } = setup(
    { launch },
    { seal: guarded('seal'), unseal: guarded('unseal') }
  )
  await google({ do: 'paste', ...make('1234567890') })
  broken = 'unseal'
  await fails(connect('gmail'), 'keys')
  assert.equal(opened.length, 0)
  broken = ''
  await fails(connect('gmail'), 'keys')
  assert.equal(opened.length, 1)
  await fails(google({ do: 'paste', ...make('1234567890') }), 'keys')
  broken = ''
  const real = db.transaction
  db.transaction = () => {
    throw Error('disk full')
  }
  await fails(connect('gmail'), 'unsaved')
  assert.deepEqual(links.list(), [])
  db.transaction = real
  const [entry] = await connect('gmail')
  broken = 'unseal'
  await fails(links.read(entry.id), 'keys')
  db.db.close()
})

test('Giving up also reaches a sign-in that waits for the one before it', async () => {
  issuer()
  let reached = () => {}
  const first = new Promise<void>((done) => (reached = done))
  const { links, connect, google } = setup({ launch: async () => reached() })
  await google({ do: 'paste', ...make('1234567890') })
  const before = fails(connect('gmail'), 'stopped')
  await first
  const after = fails(connect('calendar'), 'stopped')
  await google({ do: 'stop' })
  await Promise.all([before, after])
  assert.deepEqual(links.list(), [])
})

test('Signing in again waits for a renewal and is not disturbed by the reading it came from', async () => {
  let go = () => {}
  let held = false
  const asked = new Promise<void>((done) => {
    issuer()
    const plain = globalThis.fetch
    globalThis.fetch = async (input, init) => {
      const body = init?.body
      if (!held && body instanceof URLSearchParams && body.get('grant_type') === 'refresh_token') {
        held = true
        await new Promise<void>((release) => {
          go = release
          done()
        })
      }
      return plain(input, init)
    }
  })
  const { db, links, connect, google } = setup()
  await google({ do: 'paste', ...make('1234567890') })
  const [entry] = await connect('gmail')
  expire(db, entry.id)
  const reading = links.read(entry.id).catch(() => undefined)
  await asked
  const again = connect('gmail', { id: entry.id })
  go()
  await again
  await reading
  assert.notEqual(links.account(entry.id).revision, entry.revision)
  await links.read(entry.id)
  db.db.close()
})

test('The browser ends on a page in the language of the app, and the app comes forward', async () => {
  issuer()
  const landing = {
    lang: 'ja',
    agreed: '受け取りました <b>',
    refused: '許可されませんでした',
    back: '戻ってください'
  }
  const pages: { status: number; policy: string | null; text: string }[] = []
  let fronted = 0
  let reply = 'code=mock'
  let asked = new URLSearchParams()
  const launch = async (url: string) => {
    asked = new URL(url).searchParams
    void original(asked.get('redirect_uri') + '?' + reply + '&state=' + asked.get('state')).then(
      async (x) => {
        pages.push({
          status: x.status,
          policy: x.headers.get('content-security-policy'),
          text: await x.text()
        })
      }
    )
  }
  const { connect, google } = setup({ launch, front: async () => ++fronted })
  await google({ do: 'paste', ...make('1234567890') })
  await connect('gmail', { landing })
  assert.equal(asked.get('prompt'), 'select_account consent')
  assert.equal(asked.get('access_type'), 'offline')
  reply = 'error=access_denied'
  await fails(connect('gmail', { landing }), 'denied')
  await new Promise((done) => setTimeout(done, 20))
  const [yes, no] = pages
  assert.deepEqual([yes.status, no.status, fronted], [200, 400, 2])
  assert.match(yes.text, /lang="ja"[^]*受け取りました &#60;b&#62;[^]*戻ってください/)
  assert.match(no.text, /許可されませんでした[^]*戻ってください/)
  assert.ok(!/<script|https?:|mock/.test(yes.text + no.text))
  assert.match(yes.policy!, /default-src 'none'/)
})

test('A connection takes the name of its account, and another one when that changes', async () => {
  let address: string | undefined = 'river@example.org'
  const { calls } = issuer(({ url }) =>
    url.endsWith('/profile')
      ? address
        ? Response.json({ emailAddress: address })
        : new Response('{}', { status: 403 })
      : undefined
  )
  const { db, links, connect, google } = setup()
  await google({ do: 'paste', ...make('1234567890') })
  const [entry] = await connect('gmail', { autoName: true })
  const named = () => [links.account(entry.id).config.name, links.account(entry.id).naming]
  assert.deepEqual(named(), ['gmail', 'wanted'])
  await links.read(entry.id)
  assert.deepEqual(named(), [address, 'found'])
  const before = calls.length
  await links.read(entry.id)
  assert.ok(!calls.slice(before).some((x) => x.url.endsWith('/profile')))
  address = 'lake@example.org'
  await connect('gmail', { id: entry.id, autoName: true, config: links.account(entry.id).config })
  await links.read(entry.id)
  assert.deepEqual(named(), [address, 'found'])
  // Without an answer the reading still counts, and the person names it.
  address = undefined
  await connect('gmail', { id: entry.id, autoName: true })
  await links.read(entry.id)
  assert.deepEqual(named(), ['gmail', 'wanted'])
  await links.configure({ command: { action: 'rename', id: entry.id, name: 'Work' } })
  assert.deepEqual(named(), ['Work', undefined])
  await connect('gmail', { id: entry.id, config: settings('gmail', { name: 'Work' }) })
  await links.read(entry.id)
  assert.deepEqual(named(), ['Work', undefined])
  db.db.close()
})

test('The latest changes of a calendar are read, however many there are', async () => {
  const day = 86400000
  const now = Date.now()
  const event = (i: number, age: number, more: object = {}) => ({
    id: 'e' + i,
    summary: 'E' + i,
    updated: new Date(now - age * day).toISOString(),
    ...more
  })
  /** Answers as documented: the oldest change first, in pages, and only changes since `updatedMin`. */
  const calendar = (events: ReturnType<typeof event>[], limit = Infinity) =>
    issuer(({ url }) => {
      const query = new URL(url).searchParams
      assert.equal(query.get('orderBy'), 'updated')
      const since = Date.parse(query.get('updatedMin') ?? '') || 0
      if (since && now - since > limit * day) return Response.json({ error: {} }, { status: 410 })
      const found = events.filter((x) => Date.parse(x.updated) >= since)
      const from = Number(query.get('pageToken'))
      const size = Number(query.get('maxResults'))
      const next = from + size < found.length ? String(from + size) : undefined
      return Response.json({ items: found.slice(from, from + size), nextPageToken: next })
    })
  const read = async () => (await collect(settings('calendar'), 'key')).map((x) => x.id)
  const many = Array.from({ length: 600 }, (_, i) => event(i, (600 - i) / 30))
  calendar(many)
  let ids = await read()
  assert.deepEqual([ids.length, ids[0], ids.at(-1)], [100, 'e500', 'e599'])
  calendar([event(1, 50), event(2, 3, { status: 'cancelled' }), event(3, 2)])
  assert.deepEqual(await read(), ['e3'])
  // Google looks back a limited time only.
  calendar([event(1, 50), event(2, 25), event(3, 2)], 20)
  assert.deepEqual(await read(), ['e2', 'e3'])
  // A calendar that was imported as a whole.
  const { calls } = calendar(Array.from({ length: 9000 }, (_, i) => event(i, (9000 - i) / 300)))
  ids = await read()
  assert.deepEqual([ids.length, ids.at(-1)], [100, 'e8999'])
  assert.ok(calls.length <= 40)
})

test('A browser that hangs up at once has still answered', async () => {
  issuer()
  let reply = 'code=mock'
  const launch = async (url: string) => {
    const state = new URL(url).searchParams.get('state')
    const socket = net.connect(48137, '127.0.0.1', () =>
      socket.write(
        'GET /callback?' + reply + '&state=' + state + ' HTTP/1.1\r\nHost: 127.0.0.1:48137\r\n\r\n',
        // Windows throws away what came before a reset, also what nobody has read yet.
        () => (process.platform === 'win32' ? socket.destroy() : socket.resetAndDestroy())
      )
    )
  }
  const { links, connect, google } = setup({ launch })
  await google({ do: 'paste', ...make('1234567890') })
  await connect('gmail')
  assert.equal(links.list().length, 1)
  reply = 'error=access_denied'
  await fails(connect('calendar'), 'denied')
})
