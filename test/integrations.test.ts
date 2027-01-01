const { test } = require('node:test') as typeof import('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto') as typeof import('node:crypto')
const { connection, sources } =
  require('../dist/shared/integrations/catalog') as typeof import('../shared/integrations/catalog')
const { authorize } =
  require('../dist/main/integrations/oauth') as typeof import('../main/integrations/oauth')
const { collect, postReply } =
  require('../dist/main/integrations/transport') as typeof import('../main/integrations/transport')
test('The loopback flow binds the code to the browser state and verifier', async () => {
  const original = globalThis.fetch
  let challenge = ''
  const settings = connection.parse({
    name: 'A',
    service: 'custom',
    target: 'test',
    authorize: 'https://example.org/authorize',
    tokenUrl: 'https://example.org/token',
    clientId: 'demo'
  })
  try {
    globalThis.fetch = async (address, request) => {
      assert.equal(address, 'https://example.org/token')
      const params = request?.body as URLSearchParams
      assert.equal(createHash('sha256').update(params.get('code_verifier')!).digest('base64url'), challenge)
      return Response.json({ access_token: crypto.randomUUID(), expires_in: 300 })
    }
    const grant = await authorize(settings, { key: '', secret: '' }, async (url) => {
      const params = new URL(url).searchParams
      challenge = params.get('code_challenge')!
      const target = params.get('redirect_uri')! + '?code=mock&state='
      assert.equal((await original(target + 'wrong')).status, 403)
      assert.equal((await original(target + params.get('state'))).status, 200)
    })
    assert.ok(grant.key)
  } finally {
    globalThis.fetch = original
  }
})

test('Every HTTP adapter reads its own shape and requires a separate write grant', async () => {
  const original = globalThis.fetch
  const mock = {
    id: '8',
    message_id: '8',
    ts: String(Date.now() / 1000),
    body: 'example',
    text: 'example',
    content: 'example',
    sender: 'sender',
    subject: 'test',
    labelIds: ['UNREAD'],
    snippet: 'Text',
    payload: { headers: [{ name: 'From', value: 'a@example.invalid' }] },
    from: { emailAddress: { address: 'a@example.invalid' } }
  }
  for (const service of sources) {
    if (service === 'mail') continue
    let writes = 0
    const config = connection.parse({
      name: service,
      service,
      base: 'https://example.org',
      target: service === 'github' ? 'owner/repo/1' : 'abc'
    })
    try {
      globalThis.fetch = async (address, request) => {
        if (request?.method === 'POST') {
          writes++
          return Response.json({ ok: true })
        }
        if (String(address).includes('/messages/8')) return Response.json(mock)
        return Response.json(
          ['issues', 'github', 'chatwork'].includes(service)
            ? [mock]
            : { messages: [mock], items: [mock], comments: [mock], value: [mock], results: [mock] }
        )
      }
      const [item] = await collect(config, 'local')
      assert.ok(item, service)
      await assert.rejects(postReply(config, 'local', item.recipient, 'draft', '1'))
      assert.equal(writes, 0)
      await postReply({ ...config, allowWrite: true }, 'local', item.recipient, 'confirmed', '1')
      assert.equal(writes, 1)
    } finally {
      globalThis.fetch = original
    }
  }
})

test('Local and organization grants stay distinct and removal deletes the saved credential', async () => {
  const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
  const { connections } =
    require('../dist/main/integrations/accounts') as typeof import('../main/integrations/accounts')
  const db = open(':memory:')
  const accounts = connections(db, {
    seal: (v: string) => Buffer.from(v).toString('base64'),
    unseal: (v: string) => Buffer.from(v, 'base64').toString()
  })
  const config = connection.parse({
    service: 'webhook',
    name: 'Support',
    target: 'Demo',
    base: 'https://example.org'
  })
  const key = crypto.randomUUID()
  const first = {
    org: crypto.randomUUID(),
    version: 1,
    name: 'Sample',
    person: 'Owner',
    access: 'owner',
    policy: {}
  }
  db.set('org', first)
  const [entry] = await accounts.configure({
    command: { action: 'save', config, credentials: { key, secret: '' }, organization: true }
  })
  assert.ok(!JSON.stringify(entry).includes(key))
  for (const update of [
    { config, organization: false },
    { config: { ...config, target: 'Other' }, organization: true }
  ]) {
    await assert.rejects(
      accounts.configure({
        command: { action: 'save', id: entry.id, credentials: { key, secret: '' }, ...update }
      })
    )
  }
  db.set('inbox:' + entry.id + ':reply:sample', { mode: 'auto' })
  await accounts.configure({
    command: { action: 'save', config, id: entry.id, credentials: { key, secret: '' }, organization: true }
  })
  assert.equal(db.read('inbox:' + entry.id + ':reply:sample'), undefined)
  assert.notEqual(accounts.account(entry.id).revision, entry.revision)
  db.set('inbox:' + entry.id + ':pref:sample', { draft: 'Test' })
  db.set('org', { ...first, org: crypto.randomUUID() })
  assert.equal(accounts.list().length, 0)
  await assert.rejects(accounts.read(entry.id))
  db.set('org', first)
  await accounts.configure({ command: { action: 'remove', id: entry.id } })
  assert.equal(db.read('grant:' + entry.id), undefined)
  assert.equal(db.read('inbox:' + entry.id + ':pref:sample'), undefined)
  db.db.close()
})

test('All HTTP profiles map nested fields without giving a display field control of the recipient', async () => {
  const original = globalThis.fetch
  const mapping = JSON.stringify([
    'data.rows',
    'nested.id',
    'nested.sender',
    'nested.title',
    'nested.text',
    'nested.when'
  ])
  const row = {
    id: '8',
    nested: { id: 5, sender: 'show@example.invalid', title: 'Example', text: 'Hello', when: Date.now() },
    from: { emailAddress: { address: 'actual@example.invalid' } },
    payload: { headers: [{ name: 'From', value: 'Sample <actual@example.invalid>' }] }
  }
  try {
    globalThis.fetch = async (url) =>
      Response.json(String(url).includes('/messages/8') ? row : { data: { rows: [row] } })
    for (const service of sources) {
      if (service === 'mail') continue
      const target = service === 'github' ? 'owner/repo/1' : 'demo'
      const c = connection.parse({ name: 'A', service, target, base: 'https://example.org', mapping })
      const [letter] = await collect(c, 'local')
      assert.equal(letter.sender, row.nested.sender, service)
      assert.equal(
        letter.recipient,
        ['gmail', 'office'].includes(service) ? 'actual@example.invalid' : target,
        service
      )
      assert.equal(letter.id, '5')
      assert.equal(letter.body, 'Hello')
      assert.equal(letter.subject, 'Example')
      assert.equal(letter.at, row.nested.when)
    }
    for (const value of ['{}', 'not json', '[1]', '["","id","a","b","c","bad..path"]']) {
      assert.throws(() => connection.parse({ name: 'A', service: 'slack', target: 'demo', mapping: value }))
    }
  } finally {
    globalThis.fetch = original
  }
})

test('Slack uses desktop PKCE with a user grant and accepts a rotated user token', async () => {
  const { exchange } =
    require('../dist/main/integrations/oauth') as typeof import('../main/integrations/oauth')
  const original = globalThis.fetch
  const config = connection.parse({ service: 'slack', clientId: 'studio', name: 'Project', target: 'Room' })
  const first = crypto.randomUUID(),
    next = crypto.randomUUID()
  try {
    globalThis.fetch = async (_url, request) => {
      const body = request?.body as URLSearchParams
      assert.equal(body.has('client_secret'), false)
      return body.has('code_verifier')
        ? Response.json({
            authed_user: { access_token: first, refresh_token: 'rotate', scope: 'channels:history' }
          })
        : Response.json({ access_token: next, refresh_token: 'updated' })
    }
    const grant = await authorize(config, { key: '', secret: '' }, async (address) => {
      const query = new URL(address).searchParams
      const back = new URL(query.get('redirect_uri')!)
      assert.equal(back.hostname, 'localhost')
      assert.equal(query.get('user_scope'), 'channels:history')
      assert.equal(query.get('scope'), '')
      back.searchParams.set('state', query.get('state')!)
      back.searchParams.set('code', 'demo')
      await original(back)
    })
    assert.equal(grant.key, first)
    const renewed = await exchange(config, grant, {
      grant_type: 'refresh_token',
      refresh_token: grant.refresh!
    })
    assert.equal(renewed.key, next)
    assert.equal(renewed.refresh, 'updated')
    assert.equal(renewed.scope, 'channels:history')
  } finally {
    globalThis.fetch = original
  }
})
test('Declining authorization closes the local listener without attempting token exchange', async () => {
  const original = globalThis.fetch
  let contacted = false
  const config = connection.parse({ service: 'gmail', target: 'INBOX', name: 'Mail', clientId: 'studio' })
  try {
    globalThis.fetch = async () => {
      contacted = true
      throw Error('Unexpected exchange')
    }
    await assert.rejects(
      authorize(config, { key: '', secret: '' }, async (address) => {
        const params = new URL(address).searchParams
        assert.equal(params.get('access_type'), 'offline')
        const url = params.get('redirect_uri') + '?error=access_denied&state=' + params.get('state')
        await original(url)
      }),
      /Authorization/
    )
    assert.equal(contacted, false)
  } finally {
    globalThis.fetch = original
  }
})
