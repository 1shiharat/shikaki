const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict'),
  { Pool } = require('pg')
const url = process.env.TEST_DATABASE_URL
test(
  'PostgreSQL, gateway, Supabase role, isolation, consent, revoke and replay',
  { skip: !url },
  async () => {
    const db = require('../dist/server/db.js').database(url),
      pool = new Pool({ connectionString: url })
    const server = require('../dist/server/index.js').gateway(db, crypto.randomUUID())
    const device = crypto.randomUUID(),
      owner = { device, name: 'A', person: 'A' },
      user = { device: crypto.randomUUID() },
      other = { ...owner, device: crypto.randomUUID() }
    const call = (action: string, p: object = {}) => db.request(action, { ...owner, ...p })
    try {
      await pool.query(
        "do $$begin if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated;end if;end$$"
      )
      await db.migrate()
      await db.migrate()
      await new Promise<void>((ok) => server!.listen(0, '127.0.0.1', ok))
      assert.equal(
        (
          await (
            await fetch(
              'http://127.0.0.1:' + (server.address() as import('node:net').AddressInfo).port + '/rpc',
              {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'check', p: {} })
              }
            )
          ).json()
        ).version,
        1
      )
      const org = await call('register')
      await call('register', other)
      const { invite } = await call('invite', { access: 'member', person: 'B', team: 'Dev' })
      await call('register', { ...user, invite })
      await assert.rejects(call('register', { ...user, invite }))
      await assert.rejects(call('policy', user))
      const event = {
        id: crypto.randomUUID(),
        ts: new Date().toISOString(),
        provider: 'demo',
        model: 'm',
        project: 'Example',
        input: 200,
        output: 100,
        failed: false,
        duration: 40,
        content: 'test'
      }
      for (let i = 0; i < 2; i++) await call('sync', { ...user, events: [event], consent: true })
      assert.equal((await call('report')).rows[0].calls, 1)
      assert.equal((await call('report')).rows[0].cost, null)
      assert.equal((await call('report', other)).rows.length, 0)
      await assert.rejects(call('outcome', { id: event.id, value: 'coding' }))
      await call('outcome', { ...user, id: event.id, value: 'testing' })
      const usage =
        'http://127.0.0.1:' + (server.address() as import('node:net').AddressInfo).port + '/v1/usage'
      assert.equal((await fetch(usage)).status, 403)
      const snapshot = await (await fetch(usage, { headers: { Authorization: 'Bearer ' + device } })).json()
      assert.equal(snapshot.rows[0].outcome, 'testing')
      assert.equal(snapshot.rows[0].content, undefined)
      assert.equal(snapshot.devices, undefined)
      await call('policy', { policy: { content: true, prices: { 'demo/m': [1, 2] } } })
      for (const consent of [true, false])
        await call('sync', { ...user, consent, events: [{ ...event, id: crypto.randomUUID() }] })
      const stats = (
        await pool.query('select count(content) as n,sum(cost) as cost from shikaki.events where org=$1', [
          org.org
        ])
      ).rows[0]
      assert.equal(Number(stats.n), 1)
      assert.equal(Number(stats.cost), 0.0008)
      const client = await pool.connect()
      try {
        await client.query('begin;set local role authenticated')
        const login = crypto.randomUUID()
        await client.query("select set_config('request.jwt.claim.sub',$1,true)", [login])
        const scoped = { device: crypto.randomUUID(), person: 'C', name: 'C' }
        await client.query("select public.shikaki_rpc('register',$1)", [scoped])
        await client.query("select public.shikaki_rpc('sync',$1)", [
          { ...scoped, events: [{ ...event, id: crypto.randomUUID() }] }
        ])
        assert.equal((await client.query('select id from shikaki.events')).rowCount, 1)
        await assert.rejects(client.query("select public.shikaki_rpc('report',$1)", [owner]))
      } finally {
        await client.query('rollback')
        client.release()
      }
      const report = await call('report')
      await call('revoke', {
        id: report.devices.find((d: { id: string; access: string }) => d.access === 'member').id
      })
      await assert.rejects(call('report', user))
      assert.deepEqual(await call('sync', { ...user, events: [] }), { version: 1, revoked: true })
      await call('purge')
      assert.equal((await call('report')).rows.length, 0)
    } finally {
      server.close()
      await pool.end()
      await db.end()
    }
  }
)
