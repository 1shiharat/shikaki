const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { createHash } = require('node:crypto') as typeof import('node:crypto')
const { supabase } = require('./supabaseDouble.ts')
const { openingSql } =
  require('../dist/main/organization/founding.js') as typeof import('../main/organization/founding')
const { schema } = require('../dist/server/db.js') as typeof import('../server/db')
const url = process.env.TEST_DATABASE_URL
const long = () => createHash('sha256').update(crypto.randomUUID()).digest('hex')

test(
  'without an account at Supabase, only a key or an invitation opens the function',
  { skip: !url },
  async (t) => {
    const it = await supabase(url!)
    t.after(() => it.close())
    const ask = async (action: string, p: object = {}, role?: string, sub?: string) => {
      const { status, body } = await it.call(JSON.stringify({ action, p }), role, sub)
      return { status, ...(body as Record<string, any>) } as Record<string, any>
    }
    const rows = async () =>
      JSON.stringify(
        (
          await it.pool.query(
            `select (select count(*) from shikaki.orgs) orgs,(select count(*) from shikaki.devices) devices,
           (select count(*) from shikaki.invites) invites,(select count(*) from shikaki.events) events,
           (select count(*) from shikaki.audit) audit`
          )
        ).rows[0]
      )
    // The tables as somebody makes them by hand, where people sign in at Supabase.
    await it.pool.query(schema())
    const early = crypto.randomUUID()
    const person = { device: crypto.randomUUID(), name: 'Early', person: 'Sky' }
    assert.equal((await ask('register', person, 'authenticated', early)).access, 'owner')
    assert.equal((await ask('check', {}, 'anon')).status, 401)

    const code = long()
    await it.pool.query(openingSql(code, ''))
    // An organization from before goes on with its accounts. Its key is no use without the account.
    assert.equal((await ask('report', person, 'authenticated', early)).name, 'Early')
    assert.equal((await ask('report', person)).message, 'Invalid device')
    assert.equal(
      (await ask('report', person, 'authenticated', crypto.randomUUID())).message,
      'Invalid device'
    )

    const before = await rows()
    const stranger = { device: crypto.randomUUID(), name: 'Mine', person: 'Nobody' }
    const attempts: [string, object, string?, string?][] = [
      ['check', {}],
      ['check', stranger],
      ['register', stranger],
      ['register', { ...stranger, invite: '' }],
      ['register', { ...stranger, invite: long() }],
      ['register', { ...stranger, invite: null }],
      ['sync', { ...stranger, events: [] }],
      ['report', stranger],
      ['report', {}],
      ['report', { device: null }],
      ['policy', { ...stranger, policy: {} }],
      ['invite', { ...stranger, access: 'admin', person: 'X', team: '' }],
      ['purge', stranger],
      ['invitation', {}],
      ['invitation', { invite: long() }],
      ['nothing', stranger]
    ]
    for (const [action, p, role, sub] of attempts) {
      const reply = await ask(action, p, role, sub)
      assert.equal(reply.status, 400, action + JSON.stringify(reply))
      assert.deepEqual(Object.keys(reply).sort(), ['code', 'message', 'status'])
    }
    assert.equal(await rows(), before, 'a refused call leaves nothing behind')

    // The tables themselves are out of reach.
    for (const role of ['anon', 'authenticated'])
      for (const table of ['orgs', 'devices', 'invites', 'audit', 'version']) {
        const client = await it.pool.connect()
        try {
          await client.query('begin')
          await client.query("select set_config('role',$1,true)", [role])
          await assert.rejects(client.query('select * from shikaki.' + table), /permission denied/)
        } finally {
          await client.query('rollback')
          client.release()
        }
      }
    const client = await it.pool.connect()
    await client.query('begin;set local role anon')
    await assert.rejects(client.query('select id from shikaki.events'), /permission denied/)
    await client.query('rollback')
    client.release()

    // The start code makes one organization. The same key may ask again, because an answer can get lost.
    const owner = { device: crypto.randomUUID() }
    const first = await ask('register', {
      ...owner,
      invite: code,
      name: 'Orbit',
      person: 'River',
      team: 'Dev'
    })
    assert.deepEqual([first.access, first.person, first.team, first.keyed], ['owner', 'River', 'Dev', true])
    const again = await ask('register', { ...owner, invite: code, name: 'Other', person: 'Other' })
    assert.deepEqual([again.org, again.name, again.person], [first.org, 'Orbit', 'River'])
    assert.equal((await ask('register', { ...stranger, invite: code })).message, 'Invalid invitation')
    assert.equal((await it.pool.query('select count(*)::int n from shikaki.orgs')).rows[0].n, 2)

    const invite = async (access = 'member') =>
      String((await ask('invite', { ...owner, access, person: 'Mika', team: 'Design' })).invite)
    const link = await invite()
    assert.match(link, /^[a-f0-9]{64}$/)
    for (let i = 0; i < 2; i++) {
      const { invitation } = await ask('invitation', { invite: link })
      assert.deepEqual(
        [invitation.org, invitation.name, invitation.person, invitation.team, invitation.access],
        [first.org, 'Orbit', 'Mika', 'Design', 'member']
      )
    }
    const member = { device: crypto.randomUUID() }
    // A name or a role in the call does not count. The invitation says who it is for.
    const joined = await ask('register', { ...member, invite: link, person: 'Boss', access: 'owner' })
    assert.deepEqual([joined.person, joined.access, joined.org], ['Mika', 'member', first.org])
    assert.equal((await ask('register', { ...stranger, invite: link })).message, 'Invalid invitation')
    assert.equal((await ask('invitation', { invite: link })).message, 'Invalid invitation')
    const late = await invite()
    await it.pool.query("update shikaki.invites set expires=now()-interval '1 minute'")
    assert.equal((await ask('register', { ...stranger, invite: late })).message, 'Expired invitation')
    assert.equal((await ask('invitation', { invite: late })).message, 'Expired invitation')
    for (const action of ['policy', 'invite', 'purge', 'revoke'])
      assert.equal((await ask(action, { ...member, policy: {} })).message, 'Forbidden')

    const event = {
      id: crypto.randomUUID(),
      ts: new Date().toISOString(),
      project: '1',
      provider: 'demo',
      model: 'm',
      input: 1,
      output: 1,
      duration: 1,
      failed: false
    }
    for (let i = 0; i < 2; i++) assert.equal((await ask('sync', { ...member, events: [event] })).skipped, 0)
    const seen = await ask('report', owner)
    assert.deepEqual([seen.rows.length, seen.rows[0].person, seen.rows[0].calls], [1, 'Mika', 1])
    assert.equal((await ask('report', person, 'authenticated', early)).rows.length, 0)
    const large = 'x'.repeat(4_000_001)
    assert.equal((await ask('sync', { ...member, events: [], large })).message, 'Too large')
    assert.equal((await ask('register', { ...stranger, invite: large })).message, 'Too large')
    assert.equal((await ask('sync', { ...member, events: Array(501).fill(event) })).message, 'Too large')
    assert.equal(
      (await ask('register', { device: 'x'.repeat(151), invite: link })).message,
      'Device required'
    )
    const wordy = { ...event, id: crypto.randomUUID(), model: 'x'.repeat(301) }
    assert.equal((await ask('sync', { ...member, events: [wordy] })).skipped, 1)
    // The largest batch the app sends still fits: twelve times a request and an answer of 16,000 signs.
    const content = { prompt: '漢'.repeat(16000), reply: '字'.repeat(16000) }
    const batch = Array.from({ length: 12 }, () => ({ ...event, id: crypto.randomUUID(), content }))
    assert.equal((await ask('sync', { ...member, events: batch })).skipped, 0)

    // Making the tables again by hand keeps the way in for everybody who came with a link.
    await it.pool.query(schema())
    assert.equal((await ask('sync', { ...member, events: [] })).person, 'Mika')
    assert.equal((await ask('register', stranger)).message, 'Invalid invitation')
    // An administrator who lost their computer comes back as an owner of the same organization.
    const rescue = long()
    await it.pool.query(openingSql(rescue, first.org))
    const back = await ask('register', { ...stranger, invite: rescue })
    assert.deepEqual([back.org, back.access, back.name], [first.org, 'owner', 'Orbit'])
    const device = (await ask('report', owner)).devices.find((x: { person: string }) => x.person === 'Mika')
    await ask('revoke', { ...owner, id: device.id })
    assert.equal((await ask('report', member)).message, 'Invalid device')
    assert.deepEqual(await ask('sync', { ...member, events: [] }), { status: 200, version: 1, revoked: true })
    assert.equal((await it.pool.query('select name from public.customers')).rows[0].name, 'kept')
  }
)
