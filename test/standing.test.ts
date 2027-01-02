const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { createHash } = require('node:crypto') as typeof import('node:crypto')
const { Client } = require('pg') as typeof import('pg')
const { supabase } = require('./supabaseDouble.ts')
const { openingSql } =
  require('../dist/main/organization/founding.js') as typeof import('../main/organization/founding')
const { schema } = require('../dist/server/db.js') as typeof import('../server/db')
const url = process.env.TEST_DATABASE_URL
const long = () => createHash('sha256').update(crypto.randomUUID()).digest('hex')
const key = () => ({ device: crypto.randomUUID() })
type Reply = Record<string, any>
type Row = { id: string; person: string; access: string; own?: boolean }

/** A project with an organization whose people need no account, and its first owner. */
async function world(t: import('node:test').TestContext, before = '') {
  const it = await supabase(url!)
  t.after(() => it.close())
  const ask = async (action: string, p: object = {}, role?: string, sub?: string): Promise<Reply> => {
    const { status, body } = await it.call(JSON.stringify({ action, p }), role, sub)
    return { status, ...body }
  }
  if (before) await it.pool.query(before)
  const found = async (into = '', person = 'River') => {
    const code = long()
    await it.pool.query(openingSql(code, into))
    const mine = key()
    const reply = await ask('register', { ...mine, invite: code, name: 'Orbit', person, team: 'Dev' })
    return { ...mine, org: String(reply.org), reply }
  }
  const invite = async (from: object, access = 'member', person = 'Mika') =>
    String((await ask('invite', { ...from, access, person, team: '' })).invite)
  const join = async (from: object, access = 'member', person = 'Mika') => {
    const mine = key()
    const reply = await ask('register', { ...mine, invite: await invite(from, access, person) })
    assert.equal(reply.access, access)
    return mine
  }
  const list = async (from: object): Promise<Row[]> => (await ask('report', from)).devices
  const idOf = async (from: object, person: string) => (await list(from)).find((x) => x.person === person)!.id
  const count = async (table: string) =>
    Number((await it.pool.query('select count(*) n from shikaki.' + table)).rows[0].n)
  return { it, ask, found, invite, join, list, idOf, count }
}
type World = Awaited<ReturnType<typeof world>>
const event = (more: object = {}) => ({
  id: crypto.randomUUID(),
  ts: new Date().toISOString(),
  project: '1',
  provider: 'demo',
  model: 'm',
  input: 2,
  output: 1,
  duration: 5,
  failed: false,
  ...more
})
/** The counts of each day are what adding up every event gives. */
async function agrees({ it }: World, note: string) {
  const counts = `select org, day, device, project, provider, model, outcome, calls::int, counted::int,
    tokens::text, priced::int, trim_scale(cost)::text cost, failures::int, timed::int, ms::text from shikaki.daily
    order by 1, 2, 3, 4, 5, 6, 7`
  const events = `select org, (ts at time zone 'UTC')::date as day, device, project, provider, model,
    coalesce(outcome, 'none') as outcome, count(*)::int calls, count(input + output)::int counted,
    coalesce(sum(input + output), 0)::text tokens, count(cost)::int priced,
    trim_scale(coalesce(sum(cost), 0))::text cost, (count(*) filter (where failed))::int failures,
    count(duration)::int timed, coalesce(sum(duration), 0)::text ms
    from shikaki.events group by 1, 2, 3, 4, 5, 6, 7 order by 1, 2, 3, 4, 5, 6, 7`
  assert.deepEqual((await it.pool.query(counts)).rows, (await it.pool.query(events)).rows, note)
}

test('an organization with accounts stays that way next to one without', { skip: !url }, async (t) => {
  const w = await world(t, schema())
  const sub = crypto.randomUUID()
  const boss = { ...key(), name: 'Accounts', person: 'Boss' }
  const signed = (action: string, p: object = {}) => w.ask(action, { ...boss, ...p }, 'authenticated', sub)
  const old = await signed('register')
  const early = (await signed('invite', { access: 'admin', person: 'Kim', team: '' })).invite
  const thief = key()
  assert.equal((await w.ask('register', { ...thief, invite: early })).status, 401)

  // Another organization without accounts, in the same project.
  const other = await w.found()
  assert.equal(other.reply.keyed, true)
  const refused = async (code: string) => {
    for (const action of ['register', 'invitation'])
      assert.equal((await w.ask(action, { ...thief, invite: code })).message, 'Invalid invitation')
  }
  await refused(early)
  await w.it.pool.query("update shikaki.invites set expires = now() - interval '1 minute' where not keyed")
  await refused(early)
  const later = await signed('invite', { access: 'admin', person: 'Kim', team: '' })
  assert.notEqual(later.keyed, true)
  await refused(later.invite)

  // The administrator of the database becomes an owner there. Its way of inviting stays.
  const rescue = await w.found(old.org, 'Sky')
  assert.deepEqual([rescue.reply.name, rescue.reply.access, rescue.reply.keyed], ['Accounts', 'owner', false])
  const third = await w.ask('invite', { ...rescue, access: 'admin', person: 'Lee', team: '' })
  assert.notEqual(third.keyed, true)
  await refused(third.invite)
  await refused(later.invite)
  // With an account they work, and signing up with one goes on as before.
  const kim = await w.ask(
    'register',
    { ...key(), invite: third.invite },
    'authenticated',
    crypto.randomUUID()
  )
  assert.deepEqual([kim.name, kim.access], ['Accounts', 'admin'])
  const fresh = { ...key(), name: 'Fresh', person: 'New' }
  assert.equal((await w.ask('register', fresh, 'authenticated', crypto.randomUUID())).access, 'owner')
  // Making the tables again changes none of this.
  await w.it.pool.query(schema())
  await refused(later.invite)
  assert.equal((await w.ask('report', other)).name, 'Orbit')
})

test('owners revoke each other but never themselves, and one always stays', { skip: !url }, async (t) => {
  const w = await world(t)
  const lost = await w.found()
  const now = await w.found(lost.org, 'River again')
  const admin = await w.join(now, 'admin', 'Ada')
  const devices = await w.list(now)
  const mine = devices.find((x) => x.own)!
  assert.equal(mine.person, 'River again')
  assert.equal(devices.filter((x) => x.own).length, 1)
  const before = devices.find((x) => x.person === 'River')!
  assert.equal((await w.ask('revoke', { ...now, id: mine.id })).message, 'Device')
  for (const id of [before.id, mine.id, await w.idOf(now, 'Ada')])
    assert.equal((await w.ask('revoke', { ...admin, id })).message, 'Device')
  assert.equal((await w.ask('revoke', { ...now, id: before.id })).status, 200)
  assert.equal((await w.ask('report', lost)).message, 'Invalid device')
  assert.equal((await w.ask('invite', { ...lost, access: 'admin', person: 'x' })).message, 'Invalid device')
  assert.equal((await w.ask('sync', { ...lost, events: [] })).revoked, true)

  // Both at the same moment, again and again.
  for (let i = 0; i < 12; i++) {
    const other = await w.found(lost.org, 'Other ' + i)
    const all = await w.list(now)
    const [a, b] = [all.find((x) => x.own)!.id, all.find((x) => x.person === 'Other ' + i)!.id]
    const replies = await Promise.all([
      w.ask('revoke', { ...now, id: b }),
      w.ask('revoke', { ...other, id: a })
    ])
    assert.deepEqual(replies.map((x) => x.status).sort(), [200, 400])
    const left = (
      await w.it.pool.query(
        "select count(*)::int n from shikaki.devices where access='owner' and not revoked"
      )
    ).rows[0].n
    assert.equal(left, 1)
    if (replies[1].status === 200) Object.assign(now, { device: other.device })
  }
})

test('invitations can be seen, withdrawn, and go with who made them', { skip: !url }, async (t) => {
  const w = await world(t)
  const owner = await w.found()
  const admin = await w.join(owner, 'admin', 'Ada')
  const member = await w.join(owner)
  const ghost = await w.invite(admin, 'viewer', 'Ghost')
  const kept = await w.invite(owner, 'member', 'Sky')
  const high = await w.invite(owner, 'admin', 'Kim')
  const open = async (from: object) =>
    ((await w.ask('report', from)).invites ?? []) as (Row & { expires: string })[]
  const shown = await open(owner)
  assert.deepEqual(shown.map((x) => [x.person, x.access]).sort(), [
    ['Ghost', 'viewer'],
    ['Kim', 'admin'],
    ['Sky', 'member']
  ])
  assert.ok(shown.every((x) => Date.parse(x.expires) > Date.now()))
  const digest = createHash('sha256').update(kept).digest('hex')
  for (const text of [kept, high, ghost, digest]) assert.ok(!JSON.stringify(shown).includes(text))
  assert.equal((await open(admin)).length, 3)
  assert.equal((await w.ask('report', member)).invites, undefined)

  const of = (person: string) => shown.find((x) => x.person === person)!.id
  assert.equal((await w.ask('withdraw', { ...member, id: of('Sky') })).message, 'Forbidden')
  assert.equal((await w.ask('withdraw', { ...admin, id: of('Kim') })).message, 'Invitation')
  assert.equal((await w.ask('withdraw', { ...owner, id: of('Kim') })).status, 200)
  assert.equal((await w.ask('register', { ...key(), invite: high })).message, 'Invalid invitation')
  assert.equal((await w.ask('withdraw', { ...owner, id: of('Kim') })).message, 'Invitation')
  const other = await w.found()
  assert.equal((await w.ask('withdraw', { ...other, id: of('Sky') })).message, 'Invitation')
  const { audit } = await w.ask('report', owner)
  assert.deepEqual([audit[0].action, audit[0].target], ['withdraw', 'Kim'])

  await w.ask('revoke', { ...owner, id: await w.idOf(owner, 'Ada') })
  assert.equal((await w.ask('register', { ...key(), invite: ghost })).message, 'Invalid invitation')
  assert.deepEqual(
    (await open(owner)).map((x) => x.person),
    ['Sky']
  )
  // Nobody knows who made an older one. Revoking a member leaves it, and anybody above takes it along.
  await w.it.pool.query('update shikaki.invites set issuer = null')
  await w.ask('revoke', { ...owner, id: await w.idOf(owner, 'Mika') })
  assert.equal((await open(owner)).length, 1)
  await w.join(owner, 'admin', 'Bo')
  await w.ask('revoke', { ...owner, id: await w.idOf(owner, 'Bo') })
  assert.equal((await open(owner)).length, 0)
  assert.equal((await w.ask('register', { ...key(), invite: kept })).message, 'Invalid invitation')
})

test(
  'only the administrator of the database starts an organization without a code',
  { skip: !url },
  async (t) => {
    const w = await world(t)
    await w.found()
    const attempt = async (pool: import('pg').Pool, settings: [string, string][], take = '') => {
      const client = await pool.connect()
      try {
        await client.query('begin')
        if (take) await client.query('set local role ' + take)
        for (const [name, value] of settings)
          await client.query('select set_config($1,$2,true)', [name, value])
        const { rows } = await client.query("select public.shikaki_rpc('register',$1) as data", [
          { ...key(), name: 'Mine', person: 'Me' }
        ])
        return String(rows[0].data.access)
      } catch (error) {
        return (error as Error).message
      } finally {
        await client.query('rollback')
        client.release()
      }
    }
    const owner = (await w.it.pool.query('select current_user as name')).rows[0].name
    assert.equal(await attempt(w.it.pool, []), 'owner')
    assert.equal(await attempt(w.it.pool, [], owner), 'owner', 'a role that was taken on changes nothing')
    // From the web, whatever a request leaves out or claims, and whether or not it brings an account.
    const no = 'Invalid invitation'
    for (const sub of ['', crypto.randomUUID()])
      assert.equal((await w.ask('register', { ...key(), name: 'Mine' }, 'authenticated', sub)).message, no)
    assert.equal(await attempt(w.it.door, [], 'anon'), no)
    assert.equal(await attempt(w.it.door, [['request.jwt.claims', '{"role":"none"}']], 'anon'), no)
    assert.equal(
      await attempt(w.it.door, [['request.jwt.claims', JSON.stringify({ role: owner })]], 'anon'),
      no
    )
    assert.equal(await attempt(w.it.door, [['request.method', '']], 'authenticated'), no)
    assert.equal(await attempt(w.it.pool, [['request.method', 'POST']]), no)
    // A web role with another name is still from the web.
    const named = 'named_' + crypto.randomUUID().replaceAll('-', '')
    const admin = new Client({ connectionString: url })
    await admin.connect()
    try {
      const { user } = w.it.door.options as { user?: string }
      const door = user ?? new URL(w.it.door.options.connectionString!).username
      await admin.query(`create role ${named}; grant ${named} to ${door}`)
      await w.it.pool.query('grant execute on function public.shikaki_rpc(text, jsonb) to ' + named)
      assert.equal(await attempt(w.it.door, [], named), no)
      await w.it.pool.query('revoke execute on function public.shikaki_rpc(text, jsonb) from ' + named)
    } finally {
      await admin.query('drop role ' + named)
      await admin.end()
    }
  }
)

test('reading waits for nobody, and a change waits for usage on its way in', { skip: !url }, async (t) => {
  const w = await world(t)
  const owner = await w.found()
  const member = await w.join(owner)
  const within = <T>(work: Promise<T>) =>
    Promise.race([work, new Promise<string>((ok) => setTimeout(() => ok('waits'), 400))])
  const held = await w.it.pool.connect()
  const rpc = (action: string, p: object) => held.query('select public.shikaki_rpc($1,$2)', [action, p])
  const web = async () => {
    await held.query('begin')
    await held.query("select set_config('role','anon',true)")
  }
  try {
    await web()
    await rpc('policy', { ...owner, policy: { content: true } })
    for (const [action, p] of [
      ['report', owner],
      ['sync', { ...member, events: [] }]
    ] as const)
      assert.equal(((await within(w.ask(action, p))) as Reply).status, 200, action)
    await held.query('commit')
    // A text that was on its way when its collection was turned off does not stay.
    await web()
    await rpc('sync', { ...member, consent: true, events: [event({ content: { prompt: 'private' } })] })
    const off = w.ask('policy', { ...owner, policy: { content: false } })
    assert.equal(await within(off), 'waits')
    const more = await within(w.ask('sync', { ...owner, events: [event()] }))
    assert.notEqual((more as Reply).status, 400)
    await held.query('commit')
    assert.equal((await off).status, 200)
  } finally {
    await held.query('rollback')
    held.release()
  }
  assert.equal(await w.count('events where content is not null'), 0)
  await agrees(w, 'after all of them')
})

test('the counts of each day stay true to the events', { skip: !url }, async (t) => {
  const w = await world(t)
  const owner = await w.found()
  const member = await w.join(owner)
  await w.ask('policy', { ...owner, policy: { days: 10, prices: { 'demo/m': [1, 2] } } })
  const day = 24 * 3600 * 1000
  const list = [
    event(),
    event({ failed: true }),
    event({ model: 'unpriced' }),
    event({ input: null }),
    event({ duration: null }),
    event({ project: '漢'.repeat(300), model: '字'.repeat(300) }),
    event({ ts: new Date(Date.now() - 2 * day).toISOString() })
  ]
  for (let i = 0; i < 2; i++)
    assert.equal((await w.ask('sync', { ...member, events: [...list, list[0]] })).skipped, 0)
  await Promise.all([1, 2, 3].map(() => w.ask('sync', { ...member, events: list })))
  await w.ask('sync', { ...owner, events: [event()] })
  await agrees(w, 'a repeated event counts once')
  const rows = async (from: object) =>
    (await w.ask('report', from)).rows as (Record<string, any> & { calls: number })[]
  const all = await rows(owner)
  assert.equal(
    all.reduce((n, x) => n + x.calls, 0),
    8
  )
  const unpriced = all.find((x) => x.model === 'unpriced')!
  assert.deepEqual([unpriced.cost, unpriced.tokens], [null, 3])
  assert.equal(
    (await rows(member)).reduce((n, x) => n + x.calls, 0),
    7
  )
  const last = (await w.list(owner)).find((x) => x.person === 'Mika') as Reply
  assert.ok(Math.abs(Date.parse(last.lastUse) - Date.parse(list[1].ts)) < 10000)

  for (const value of ['coding', 'coding', 'testing', 'none', 'coding'])
    assert.equal((await w.ask('outcome', { ...member, id: list[0].id, value })).status, 200)
  await agrees(w, 'a judgement moves the event')
  assert.equal((await rows(owner)).filter((x) => x.outcome === 'coding').length, 1)

  // Too old, revoked, and what an older version of the function does by itself.
  await w.it.pool.query(
    `insert into shikaki.events(id,org,device,ts,project,provider,model,input,output,failed,duration)
     select gen_random_uuid(), org, device, now() - interval '30 days', project, provider, model, 1, 1, false, 1
     from shikaki.events limit 3`
  )
  await agrees(w, 'written by somebody else')
  assert.ok((await rows(owner)).every((x) => Date.parse(x.day) > Date.now() - 11 * day))
  await w.ask('sync', { ...owner, events: [] })
  await agrees(w, 'after the time to keep them')
  assert.equal(await w.count("events where ts < now() - interval '10 days'"), 0)
  const used = await rows(owner)
  await w.ask('revoke', { ...owner, id: await w.idOf(owner, 'Mika') })
  assert.equal((await w.ask('sync', { ...member, events: [event()] })).revoked, true)
  assert.deepEqual(await rows(owner), used, 'what somebody used stays')
  await agrees(w, 'after revoking')
  const other = await w.found()
  await w.ask('sync', { ...other, events: [event()] })
  const gone = await w.ask('purge', owner)
  assert.deepEqual([gone.status, gone.left, gone.spent], [200, false, null])
  assert.deepEqual([await w.count('daily'), (await rows(other)).length], [1, 1], 'only its own')
  await agrees(w, 'after removing all')
})

/** The tables as they were before people could join with a link. */
const earlier = `
create schema shikaki;
create table shikaki.version (n int primary key);
insert into shikaki.version values (1);
create table shikaki.orgs (id uuid primary key default gen_random_uuid (), name text not null, policy jsonb not null default '{}');
create table shikaki.devices (id uuid primary key default gen_random_uuid (), org uuid not null references shikaki.orgs,
  person text not null, team text not null, access text not null check (access in ('owner', 'admin', 'member', 'viewer')),
  login text, digest bytea unique not null, revoked boolean default false);
create table shikaki.invites (digest bytea primary key, org uuid references shikaki.orgs, team text, person text,
  access text, expires timestamptz default now() + interval '7 days');
create table shikaki.events (id uuid primary key, org uuid not null references shikaki.orgs,
  device uuid not null references shikaki.devices, ts timestamptz not null, project text not null, provider text not null,
  model text not null, input bigint, output bigint, cost numeric, failed boolean, duration bigint, content jsonb, outcome text);
create index usage_period on shikaki.events (org, ts);
create table shikaki.audit (org uuid not null, ts timestamptz default now(), actor text, action text, target text);
`
test('tables from before keep everything, and doing it twice changes nothing', { skip: !url }, async (t) => {
  const w = await world(t, earlier)
  const { it } = w
  const size = Number(process.env.TEST_EVENTS ?? 60000)
  const owner = { ...key(), org: '' }
  const digest = (x: string) => createHash('sha256').update(x).digest()
  const sub = crypto.randomUUID()
  owner.org = (await it.pool.query("insert into shikaki.orgs(name) values('Old') returning id")).rows[0].id
  await it.pool.query(
    "insert into shikaki.devices(org,person,team,access,login,digest) values($1,'Boss','','owner',$2,$3)",
    [owner.org, sub, digest(owner.device)]
  )
  await it.pool.query(
    `insert into shikaki.devices(org,person,team,access,digest)
     select $1, 'P' || n, 'T' || n % 9, 'member', sha256(n::text::bytea) from generate_series(1, 200) n`,
    [owner.org]
  )
  const code = long()
  await it.pool.query(
    "insert into shikaki.invites(digest,org,team,person,access) values($1,$2,'','Kim','admin')",
    [digest(code), owner.org]
  )
  await it.pool.query(
    `with d as (select array_agg(id) ids from shikaki.devices)
     insert into shikaki.events(id,org,device,ts,project,provider,model,input,output,cost,failed,duration,outcome)
     select gen_random_uuid(), $1, ids[1 + n % 201], now() - random() * interval '85 days', (n % 2)::text, 'claude',
       'm' || n % 4 / 3, 100, 100, case when n % 3 > 0 then 0.01 end, n % 50 = 0, 1000, null
     from generate_series(1, $2::int) n, d`,
    [owner.org, size]
  )
  await it.pool.query('analyze shikaki.events')
  const took: Record<string, number> = {}
  const timed = async <T>(name: string, work: () => Promise<T>) => {
    const start = performance.now()
    const result = await work()
    took[name] = Math.round(performance.now() - start)
    return result
  }
  await timed('tables', () => it.pool.query(schema()))
  const state = async () =>
    JSON.stringify(
      (
        await it.pool
          .query(`select (select jsonb_agg(v) from shikaki.version v) v, (select jsonb_agg(i) from shikaki.invites i) i,
        (select jsonb_agg(o) from shikaki.orgs o) o, (select count(*) from shikaki.daily) d, (select sum(calls) from shikaki.daily) c,
        (select count(*) from pg_trigger where tgrelid = 'shikaki.events'::regclass and not tgisinternal) t`)
      ).rows[0]
    )
  await agrees(w, 'counted once')
  const first = await state()
  await timed('again', () => it.pool.query(schema()))
  assert.equal(await state(), first)
  const signed = (action: string, p: object = {}) => w.ask(action, { ...owner, ...p }, 'authenticated', sub)
  assert.equal((await w.ask('register', { ...key(), invite: code })).status, 401)
  const added = await w.found(owner.org, 'Sky')
  assert.equal((await w.ask('register', { ...key(), invite: code })).message, 'Invalid invitation')
  // As the public role, which is given three seconds.
  for (const action of ['report', 'sync']) {
    const reply = await timed(action, () => w.ask(action, { ...added, events: [] }))
    assert.equal(reply.status, 200, reply.message)
    assert.ok(took[action] < 1000, action + ' took ' + took[action])
    if (action === 'report')
      assert.equal(
        reply.rows.reduce((n: number, x: { calls: number }) => n + x.calls, 0),
        size
      )
  }
  const batch = Array.from({ length: 12 }, () => event())
  assert.equal((await timed('twelve', () => w.ask('sync', { ...added, events: batch }))).skipped, 0)
  assert.equal((await signed('policy', { policy: { days: 90 } })).status, 200)
  let rounds = 0
  await timed('purge', async () => {
    for (let left = true; left; rounds++) {
      const start = performance.now()
      const reply = await w.ask('purge', added)
      took.round = Math.max(took.round ?? 0, Math.round(performance.now() - start))
      assert.equal(reply.status, 200, reply.message)
      left = reply.left
    }
  })
  assert.deepEqual([await w.count('events'), await w.count('daily')], [0, 0])
  assert.equal(await w.count("audit where action = 'purge'"), 1)
  t.diagnostic(JSON.stringify({ size, rounds, ...took }))
})
