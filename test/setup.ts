// Run only on a disposable cluster with database creation privileges.
const assert = require('node:assert/strict'),
  http = require('node:http') as typeof import('node:http')
const { Client, Pool } = require('pg')
const { request } = require('../dist/main/organization/org')
const source = process.env.TEST_DATABASE_URL
async function verify() {
  const admin = new Client({ connectionString: source })
  await admin.connect()
  try {
    for (const kind of ['PostgreSQL', 'Supabase']) {
      const name = 'trial_' + crypto.randomUUID().replaceAll('-', '')
      const target = new URL(source!)
      target.pathname = '/' + name
      await admin.query('create database ' + name)
      const pool = new Pool({ connectionString: String(target) })
      const start = Date.now(),
        sub = crypto.randomUUID(),
        jwt = crypto.randomUUID(),
        apikey = crypto.randomUUID()
      const auth = http.createServer(async (req, res) => {
        try {
          let text = ''
          for await (const chunk of req) text += chunk
          const p = JSON.parse(text)
          assert.equal(req.headers.apikey, apikey)
          if (req.url!.startsWith('/auth/v1/token?')) {
            assert.ok(p.email || p.refresh_token)
            return res.end(
              JSON.stringify({ access_token: jwt, refresh_token: crypto.randomUUID(), expires_in: 3600 })
            )
          }
          assert.equal(req.url, '/rest/v1/rpc/shikaki_rpc')
          assert.equal(req.headers.authorization, 'Bearer ' + jwt)
          const client = await pool.connect()
          try {
            await client.query('begin;set local role authenticated')
            await client.query("select set_config('request.jwt.claim.sub',$1,true)", [sub])
            const result = await client.query('select public.shikaki_rpc($1,$2) as data', [p.action, p.p])
            await client.query('commit')
            res.end(JSON.stringify(result.rows[0].data))
          } finally {
            await client.query('rollback')
            client.release()
          }
        } catch {
          res.writeHead(403)
          res.end()
        }
      })
      try {
        await new Promise<void>((ok) => auth.listen(0, '127.0.0.1', ok))
        const c: { session?: { exp: number }; kind: string; url: string; [key: string]: unknown } =
          kind === 'PostgreSQL'
            ? { kind, url: String(target) }
            : {
                kind,
                url: 'http://127.0.0.1:' + (auth.address() as import('node:net').AddressInfo).port,
                key: apikey,
                admin: String(target),
                email: 'test@example.invalid',
                password: crypto.randomUUID()
              }
        const device = crypto.randomUUID()
        const call = (action: string, p = {}) => request(c, action, { device, ...p })
        assert.equal((await call('migrate')).version, 1)
        delete c.admin
        assert.equal((await call('check')).version, 1)
        assert.equal(
          (await call('register', { name: 'Demo', team: 'Engineering', person: 'Test' })).access,
          'owner'
        )
        await call('sync', {
          events: [
            {
              id: crypto.randomUUID(),
              ts: new Date().toISOString(),
              project: '1',
              provider: 'local',
              model: 'default',
              duration: 20,
              failed: false
            }
          ]
        })
        if (c.session) c.session.exp = 0
        const report = await call('report')
        assert.equal(report.rows[0].calls, 1)
        const { invite } = await call('invite', { person: 'Reader', team: 'Engineering', access: 'viewer' })
        const viewer = crypto.randomUUID()
        assert.equal((await call('register', { invite, device: viewer })).access, 'viewer')
        const event = {
          id: crypto.randomUUID(),
          ts: new Date().toISOString(),
          project: '1',
          provider: 'local',
          model: 'default'
        }
        const queued = await call('sync', { device: viewer, events: [event] })
        assert.equal(queued.access, 'viewer')
        assert.equal(queued.skipped, 1)
        const mixed = await call('sync', { events: [null, { ...event, id: 'bad' }, event] })
        assert.equal(mixed.skipped, 2)
        assert.equal((await call('report')).rows[0].calls, 2)
        await call('revoke', {
          id: (await call('report')).devices.find((x: Record<string, unknown>) => x.access === 'viewer').id
        })
        await assert.rejects(call('report', { device: viewer }))
        assert.deepEqual(await call('sync', { device: viewer, events: [event] }), {
          version: 1,
          revoked: true
        })
        console.log(
          kind,
          kind === 'Supabase' ? 'mock Auth + HTTP, real authenticated SQL' : 'direct',
          Date.now() - start,
          'ms'
        )
      } finally {
        auth.close()
        await pool.end()
        await admin.query('drop database ' + name)
      }
    }
  } finally {
    await admin.end()
  }
}
verify().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
