const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { open } = require('../dist/main/storage/store.js') as typeof import('../main/storage/store')
const { organization } =
  require('../dist/main/organization/org.js') as typeof import('../main/organization/org')
const { nearby } =
  require('../dist/main/organization/founding.js') as typeof import('../main/organization/founding')
const { inviteLink, onlyHere, readLink } =
  require('../dist/shared/organization/invitation.js') as typeof import('../shared/organization/invitation')
const { inputs } = require('../dist/shared/ipc.js') as typeof import('../shared/ipc')
const { supabase } = require('./supabaseDouble.ts')
type State = import('../shared/organization/supabase').FoundingState
type Command = import('../shared/organization/supabase').FoundingCommand
type Double = { url: string; method: string; body: string }
const url = process.env.TEST_DATABASE_URL

/** One computer: its store, the seals of its system, and everything it ever said to the window. */
function computer(pace = 0.001, s = open(':memory:'), sealed = new Map<string, string>()) {
  const told: unknown[] = []
  let works = true
  const keys = {
    seal(value: string) {
      if (!works) throw Error('Key store')
      const id = crypto.randomUUID()
      sealed.set(id, value)
      return id
    },
    unseal: (id: string) => sealed.get(id) ?? ''
  }
  const org = organization({
    s,
    keys,
    pace,
    events: (...args: unknown[]) => void told.push(args)
  } as unknown as Parameters<typeof organization>[0])
  const act = async (command: Command) => {
    const state = (await org.actions.founding[1](inputs.founding.parse({ command }))) as State
    told.push(state)
    return state
  }
  const settled = async () => {
    for (let i = 0; i < 2000; i++) {
      const state = await act({ do: 'look' })
      if (state.phase !== 'running' || state.trouble) return state
      await new Promise((ok) => setTimeout(ok, 5))
    }
    throw Error('Still running')
  }
  /** Joins what this computer was shown last, as the window does. */
  let seen = { org: crypto.randomUUID() as string, host: '' }
  const link = async (step: 'look' | 'join', value: string, other: Partial<typeof seen> = {}) => {
    const command = step === 'look' ? { do: step, link: value } : { do: step, link: value, ...seen, ...other }
    const reply = await org.actions.invitation[1](inputs.invitation.parse({ command }))
    if (reply.status === 'shown') seen = { org: reply.invited.org, host: reply.host }
    return reply
  }
  return {
    s,
    org,
    act,
    settled,
    link,
    told,
    again: () => computer(pace, s, sealed),
    lock: (on: boolean) => (works = !on),
    /** Everything on the disk and on the screen, without what the system sealed. */
    visible: () => JSON.stringify([told, s.all('select * from settings')])
  }
}
const people = { company: 'Orbit', person: 'River', team: 'Dev' }
const fresh = {
  do: 'create',
  organization: 'orbit',
  project: 'shikaki',
  region: 'ap-northeast-1',
  ...people
} as const

async function world(t: import('node:test').TestContext) {
  const it = await supabase(url!)
  const real = globalThis.fetch
  globalThis.fetch = it.fetch
  t.after(async () => {
    globalThis.fetch = real
    await it.close()
  })
  return it
}

test('links hold everything for both kinds, and nothing else passes for one', () => {
  const code = 'a1'.repeat(32)
  const key = 'sb_' + 'publishable_' + 'x'.repeat(24)
  const ref = 'abcdefghijklmnopqrst'
  const direct = { kind: 'Supabase', ref, key, code } as const
  const gateway = { kind: 'Gateway', url: 'https://org.example/team', code } as const
  for (const value of [direct, gateway]) {
    const link = inviteLink(value)
    assert.match(link, /^shikaki:\/\/join\//)
    assert.deepEqual(readLink(link), value)
    assert.deepEqual(readLink('参加してください ' + link + '\n よろしく'), value)
  }
  const note = (role: string) =>
    ['{"alg":"HS256"}', JSON.stringify({ role }), 'x']
      .map((x) => Buffer.from(x).toString('base64url'))
      .join('.')
  assert.ok(readLink(inviteLink({ ...direct, key: note('anon') })))
  const link = inviteLink(direct)
  for (const end of ['。', '.', ')', '）', '、', ',', '」', '>', '*', '_', '!', 'からどうぞ', '.)', '**'])
    assert.deepEqual(readLink('（' + link + end), direct, end)
  assert.deepEqual(readLink('(' + inviteLink(gateway) + ').'), gateway)
  for (const bad of [
    '',
    'hello',
    link.replace(ref, 'evil.example#aaaaaaaaaaa'),
    link.replace(ref, ref + 'a'),
    link.replace(code, 'short'),
    link.replace('supabase', 'other'),
    link + '&key=' + key,
    link + '&admin=1',
    link.replace(key, 'sb_' + 'secret_' + 'x'.repeat(24)),
    link.replace(key, note('service_role')),
    inviteLink(gateway).replace('https', 'http'),
    inviteLink(gateway).replace('org.example', 'user%3Apass%40org.example'),
    link + 'x'.repeat(5000)
  ])
    assert.equal(readLink(bad), undefined, bad)
  assert.throws(() => inviteLink({ ...direct, key: note('service_role') }))
  for (const here of [
    'http://127.0.0.1:8787',
    'http://localhost',
    'https://localhost./x',
    'https://team.localhost',
    'http://[::1]:80',
    'http://0.0.0.0:8787',
    'http://[::]',
    'http://127.9.9.9',
    'http://' + 2130706433,
    'http://[::ffff:127.0.0.1]'
  ])
    assert.ok(onlyHere(here), here)
  for (const there of [
    'https://example.org',
    'https://10.0.0.4',
    'https://localhost.example.org',
    'https://127.example.org'
  ])
    assert.ok(!onlyHere(there), there)
  assert.deepEqual(nearby('Asia/Tokyo'), { place: 'ap-northeast-1', continent: 'AS', area: 'apac' })
  assert.deepEqual(nearby('Africa/Lagos'), { place: undefined, continent: 'AF', area: 'emea' })
})

test('from a token to an organization, and a second person with only a link', { skip: !url }, async (t) => {
  const it = await world(t)
  const one = computer()
  assert.equal((await one.act({ do: 'token', token: 'nonsense' })).trouble?.problem, 'token')
  assert.equal(it.asked.length, 0, 'what cannot be a token is not sent')
  const wrong = 'sbp_' + 'fc' + 'b'.repeat(32)
  assert.equal((await one.act({ do: 'token', token: wrong })).trouble?.problem, 'token')
  it.add('Shop')
  it.add('Old', 'INACTIVE')
  const list = await one.act({ do: 'token', token: '  ' + it.token + '\n' })
  assert.equal(list.phase, 'choose')
  assert.deepEqual(
    list.projects?.map((x) => [x.name, x.paused]),
    [
      ['Old', true],
      ['Shop', false]
    ]
  )
  const { plan } = await one.act({ do: 'plan', organization: 'orbit' })
  assert.deepEqual([plan?.free, plan?.active], [true, 1])
  assert.ok(plan?.regions.some((x) => x.code === plan.near))
  it.world.plan = undefined
  assert.equal((await one.act({ do: 'plan', organization: 'orbit' })).plan?.free, undefined)

  it.world.slow = 3
  assert.equal((await one.act(fresh)).phase, 'running')
  const done = await one.settled()
  assert.deepEqual([done.phase, done.trouble], ['done', undefined])
  assert.equal(one.org.summary().org, null, 'the page of the organization waits for the person')
  const made = it.projects.at(-1)!
  // After a restart, without a token, the finished connection is still there.
  const later = one.again()
  assert.equal((await later.act({ do: 'look' })).phase, 'done')
  assert.equal((await later.act({ do: 'open' })).phase, 'token')
  const mine = later.org.summary().org!
  assert.deepEqual([mine.name, mine.person, mine.access, mine.team], ['Orbit', 'River', 'owner', 'Dev'])
  const steps = one.told.flatMap((x) =>
    Array.isArray(x) && x[0] === 'founding' ? [(x[1] as State).step] : []
  )
  assert.deepEqual([...new Set(steps.filter(Boolean))], ['create', 'wait', 'tables', 'key', 'owner'])

  const invite = async () =>
    String(
      await later.org.actions.invite[1](
        inputs.invite.parse({ person: 'Mika', team: 'Design', access: 'member' })
      )
    )
  const link = await invite()
  const parsed = readLink(link)
  assert.ok(parsed?.kind === 'Supabase' && parsed.ref === made.ref && parsed.key === it.publishable)

  const two = computer()
  const seen = await two.link('look', link)
  assert.ok(seen.status === 'shown')
  assert.deepEqual([seen.invited.name, seen.invited.person], ['Orbit', 'Mika'])
  assert.equal(seen.host, made.ref + '.supabase.co')
  assert.equal(two.org.summary().org, null, 'looking joins nothing')
  assert.deepEqual(await two.link('join', link), { status: 'joined' })
  assert.equal(two.org.summary().org?.person, 'Mika')
  const project = { root: process.cwd(), provider: 'local', project: 1, model: '' }
  require('./fixtureTrust.ts')(two.s, process.cwd())
  const task = { body: 'private words' }
  type Finished = Parameters<typeof two.org.finish>[0]
  two.org.guard(project as unknown as Finished['t'], task as unknown as Finished['task'])
  two.org.finish({
    task,
    t: project,
    result: {},
    reply: 'x',
    state: 'done',
    duration: 5
  } as unknown as Finished)
  // The connection survives being sealed again after every answer, and a restart.
  for (let i = 0; i < 100 && two.org.summary().org!.pending; i++)
    await new Promise((ok) => setTimeout(ok, 20))
  const restarted = two.again()
  await restarted.org.sync()
  await restarted.org.sync()
  assert.deepEqual([restarted.org.summary().org!.pending, restarted.org.summary().org!.offline], [0, false])
  const report = (await later.org.actions.report[1]()) as { rows: { person: string; calls: number }[] }
  assert.deepEqual(
    report.rows.map((x) => [x.person, x.calls]),
    [['Mika', 1]]
  )
  assert.ok(!JSON.stringify(it.asked).includes('private words'))

  // Used, unknown and expired links, and one for an organization this computer is already in.
  const three = computer()
  assert.deepEqual(await three.link('look', link), { status: 'failed', problem: 'used' })
  assert.deepEqual(await three.link('join', link), { status: 'failed', problem: 'used' })
  assert.deepEqual(await three.link('look', 'hello'), { status: 'failed', problem: 'link' })
  assert.deepEqual(await restarted.link('look', await invite()), { status: 'failed', problem: 'known' })
  const late = await invite()
  await it.pool.query("update shikaki.invites set expires=now()-interval '1 minute'")
  assert.deepEqual(await three.link('look', late), { status: 'failed', problem: 'late' })
  const project540 = it.projects.at(-1)!
  project540.status = 'INACTIVE'
  assert.deepEqual(await three.link('look', late), { status: 'failed', problem: 'paused' })
  project540.status = 'ACTIVE_HEALTHY'

  // The answer to joining gets lost. The second try finds the membership that was made.
  const lost = await invite()
  it.world.special = async (asked: Double) => {
    if (!asked.body.includes('"register"')) return
    await it.call(asked.body)
    throw Error('cut')
  }
  assert.ok((await three.link('look', lost)).status === 'shown')
  assert.deepEqual(await three.link('join', lost), { status: 'failed', problem: 'network' })
  it.world.special = undefined
  assert.ok((await three.link('look', lost)).status === 'shown')
  assert.deepEqual(await three.link('join', lost), { status: 'joined' })

  // Only the service and the chosen project were asked, and no secret was kept, shown or passed on.
  const hosts = new Set(it.asked.map((x: Double) => new URL(x.url).host))
  assert.deepEqual([...hosts].sort(), ['api.supabase.com', made.ref + '.supabase.co'].sort())
  assert.equal(it.passwords.length, 1)
  assert.ok(it.passwords[0].length >= 40)
  for (const secret of it.secrets())
    for (const at of [one, later, two, three, restarted]) assert.ok(!at.visible().includes(secret))
  const toProject = it.asked.filter((x: Double) => new URL(x.url).host.endsWith('.supabase.co'))
  for (const secret of it.secrets()) assert.ok(!JSON.stringify(toProject).includes(secret))
  const queries = it.asked.filter((x: Double) => x.url.endsWith('/database/query'))
  for (const asked of toProject as Double[]) {
    const { p } = JSON.parse(asked.body)
    for (const value of [p.device, p.invite].filter(Boolean))
      assert.ok(!JSON.stringify(queries).includes(value), 'SQL only ever holds digests')
  }
  assert.ok(!it.asked.some((x: Double) => /config\/auth|reveal=true|migrations|secrets/.test(x.url)))
  assert.ok(!it.asked.some((x: Double) => x.method === 'DELETE' || x.method === 'PATCH'))
})

test(
  'what was begun goes on after any interruption without making things twice',
  { skip: !url },
  async (t) => {
    const it = await world(t)
    let one = computer()
    it.add('shikaki')
    await one.act({ do: 'token', token: it.token })
    // The project was made, but the answer never arrived.
    let posted = 0
    it.world.special = async (asked: Double) => {
      if (asked.method !== 'POST' || !asked.url.endsWith('/v1/projects')) return
      posted++
      it.add('shikaki', 'COMING_UP')
      throw Error('cut')
    }
    await one.act(fresh)
    let state = await one.settled()
    assert.deepEqual([state.trouble?.problem, state.step], ['network', 'create'])
    it.world.special = undefined
    // The app ends here. A new token is needed, and then it goes on with the project that was made.
    one = one.again()
    state = await one.act({ do: 'look' })
    assert.deepEqual([state.phase, state.begun?.project], ['token', 'shikaki'])
    assert.equal((await one.act({ do: 'resume' })).phase, 'token')
    await one.act({ do: 'token', token: it.token })
    // The tables were made, but again nobody heard of it.
    it.world.special = async (asked: Double) => {
      if (!asked.body.includes('create schema')) return
      await it.pool.query(JSON.parse(asked.body).query)
      return { status: 502 }
    }
    await one.act({ do: 'resume' })
    state = await one.settled()
    assert.deepEqual([state.trouble?.problem, state.step], ['server', 'tables'])
    assert.equal(it.projects.length, 2)
    assert.equal(state.begun?.ref, it.projects[1].ref)
    // The owner was registered, and the app ends before the answer.
    let cut = true
    it.world.special = async (asked: Double) => {
      if (!cut || !asked.body.includes('"register"')) return
      await it.call(asked.body)
      await one.act({ do: 'stop' })
      throw Error('cut')
    }
    await one.act({ do: 'resume' })
    state = await one.settled()
    assert.deepEqual([state.phase, state.trouble], ['token', undefined])
    cut = false
    one = one.again()
    await one.act({ do: 'token', token: it.token })
    await one.act({ do: 'resume' })
    state = await one.settled()
    assert.equal(state.phase, 'done')
    await one.act({ do: 'open' })
    assert.equal(one.org.summary().org?.access, 'owner')
    assert.equal(posted + it.passwords.length, 1)
    assert.equal(it.projects.length, 2)
    const made = await it.pool.query(
      'select (select count(*) from shikaki.orgs)::int o,(select count(*) from shikaki.devices)::int d'
    )
    assert.deepEqual(made.rows[0], { o: 1, d: 1 })
    assert.ok(!it.asked.some((x: Double & { method: string }) => x.method === 'DELETE'))

    // The same project again, from the same computer: only the tables are renewed.
    const ref = it.projects[1].ref
    await one.act({ do: 'token', token: it.token })
    const { found } = await one.act({ do: 'inspect', ref })
    assert.deepEqual(
      found?.organizations.map((x) => [x.name, x.mine]),
      [['Orbit', true]]
    )
    const id = found!.organizations[0].id
    await one.act({ do: 'use', ref, into: id, ...people })
    state = await one.settled()
    assert.deepEqual([state.phase, state.renewed], ['done', true])
    assert.deepEqual((await it.pool.query('select count(*)::int n from shikaki.devices')).rows[0], { n: 1 })
    // Another computer of the administrator becomes an owner of what is there.
    const two = computer()
    await two.act({ do: 'token', token: it.token })
    assert.equal((await two.act({ do: 'inspect', ref })).found?.organizations[0].mine, false)
    await two.act({ do: 'use', ref, into: id, ...people })
    assert.equal((await two.settled()).phase, 'done')
    await two.act({ do: 'open' })
    assert.deepEqual([two.org.summary().org?.org, two.org.summary().org?.access], [id, 'owner'])
    assert.equal((await it.pool.query('select name from public.customers')).rows[0].name, 'kept')
  }
)

test('every failure has its own name, and none of them costs what was there', { skip: !url }, async (t) => {
  const it = await world(t)
  const one = computer()
  const when = (part: string, status: number, body: unknown = {}, headers = {}, method = '') => {
    it.world.special = (asked: Double) =>
      asked.url.includes(part) && (!method || asked.method === method) ? { status, body, headers } : undefined
  }
  const begin = async () => {
    await one.act({ do: 'forget' })
    const special = it.world.special
    it.world.special = undefined
    await one.act({ do: 'token', token: it.token })
    it.world.special = special
  }
  // While the token is looked at.
  for (const [part, permission] of [
    ['/organizations', 'organizations'],
    ['/projects', 'projects']
  ]) {
    when(part, 403, { message: 'private detail' })
    const state = await one.act({ do: 'token', token: it.token })
    assert.deepEqual([state.phase, state.trouble], ['token', { problem: 'permission', permission }])
  }
  when('/organizations', 429, {}, { 'x-ratelimit-reset': '12' })
  assert.deepEqual((await one.act({ do: 'token', token: it.token })).trouble, {
    problem: 'limit',
    seconds: 12
  })
  it.world.special = () => {
    throw Error('offline')
  }
  assert.equal((await one.act({ do: 'token', token: it.token })).trouble?.problem, 'network')
  when('/organizations', 200, { unexpected: true })
  assert.equal((await one.act({ do: 'token', token: it.token })).trouble?.problem, 'server')

  // While making a project. Where nothing was made, the person chooses again with the same token.
  const words =
    'The following organization members have reached their maximum limits for the number of active free projects'
  for (const [status, message, problem, phase] of [
    [400, words, 'full', 'choose'],
    [402, 'private detail', 'billing', 'choose'],
    [400, 'private detail', 'refused', 'choose'],
    [403, 'private detail', 'permission', 'token'],
    [401, 'private detail', 'token', 'token']
  ] as const) {
    when('/v1/projects', status, { message }, {}, 'POST')
    await begin()
    await one.act(fresh)
    const state = await one.settled()
    assert.deepEqual([state.trouble?.problem, state.phase], [problem, phase])
  }
  assert.equal(it.projects.length, 0)

  // In a project that is there already.
  const shop = it.add('Shop')
  const use = { do: 'use', ref: shop.ref, into: '', ...people } as const
  const attempt = async () => {
    await begin()
    await one.act(use)
    return one.settled()
  }
  shop.status = 'INACTIVE'
  it.world.special = undefined
  await begin()
  assert.equal((await one.act({ do: 'inspect', ref: shop.ref })).trouble?.problem, 'paused')
  assert.equal((await attempt()).trouble?.problem, 'paused')
  shop.status = 'INIT_FAILED'
  assert.equal((await attempt()).trouble?.problem, 'broken')
  shop.status = 'RESTORING'
  assert.equal((await attempt()).trouble?.problem, 'slow')
  shop.status = 'ACTIVE_HEALTHY'
  // The details of a project that runs are not worth stopping for. What comes next is.
  it.world.special = (asked: Double) =>
    asked.url.includes('/health')
      ? { status: 400 }
      : asked.url.includes('/api-keys')
        ? { status: 403 }
        : undefined
  assert.deepEqual((await attempt()).trouble, { problem: 'permission', permission: 'keys' })
  when('/database/query', 403)
  assert.deepEqual((await attempt()).trouble, { problem: 'permission', permission: 'database' })
  it.world.special = (asked: Double) =>
    asked.body.includes('create schema') ? { status: 400, body: { message: 'private detail' } } : undefined
  assert.equal((await attempt()).trouble?.problem, 'sql')
  when('/api-keys', 403)
  assert.deepEqual((await attempt()).trouble, { problem: 'permission', permission: 'keys' })
  const usual = it.world.keys
  it.world.special = undefined
  it.world.keys = usual.filter((x: { name: string }) => x.name !== 'anon').slice(0, 2)
  assert.equal((await attempt()).trouble?.problem, 'key')
  // Only the older kind is there, and a name alone does not make a key public.
  it.world.keys = [{ name: 'anon', type: 'legacy', api_key: (usual[0] as { api_key: string }).api_key }]
  assert.equal((await attempt()).trouble?.problem, 'key')
  it.world.keys = usual.slice(0, 3)
  assert.equal((await attempt()).phase, 'done')
  assert.ok(it.asked.some((x: Double & { headers: { apikey: string } }) => x.headers.apikey === it.legacy))
  it.world.keys = usual
  when('/rest/v1/rpc', 404)
  assert.equal((await attempt()).trouble?.problem, 'closed')
  when('/rest/v1/rpc', 401)
  assert.equal((await attempt()).trouble?.problem, 'key')
  when('/v1/projects/' + shop.ref, 404)
  assert.equal((await attempt()).trouble?.problem, 'gone')
  it.world.special = undefined
  one.lock(true)
  assert.equal((await attempt()).trouble?.problem, 'store')
  one.lock(false)

  // A schema of this name that somebody else made stays as it is.
  await it.pool.query(
    'drop schema shikaki cascade; drop function public.shikaki_rpc; create schema shikaki; create table shikaki.notes(t text)'
  )
  await begin()
  assert.equal((await one.act({ do: 'inspect', ref: shop.ref })).trouble?.problem, 'foreign')
  const state = await attempt()
  assert.deepEqual([state.trouble?.problem, state.phase, state.begun], ['foreign', 'choose', undefined])
  assert.equal((await it.pool.query('select count(*)::int n from shikaki.notes')).rows[0].n, 0)

  // Stopping forgets the token at once.
  await begin()
  await one.act({ do: 'stop' })
  assert.equal((await one.act({ do: 'plan', organization: 'orbit' })).phase, 'token')
  assert.equal(one.org.summary().org, null)
  assert.ok(!one.visible().includes('private detail') && !one.visible().includes('reached their maximum'))
  for (const secret of it.secrets()) assert.ok(!one.visible().includes(secret))
})

/** Two projects and a person who was invited to the first. */
async function invited(t: import('node:test').TestContext) {
  const it = await world(t)
  const one = computer()
  await one.act({ do: 'token', token: it.token })
  await one.act(fresh)
  assert.equal((await one.settled()).phase, 'done')
  await one.act({ do: 'open' })
  const good = it.projects.at(-1)!
  const evil = it.add('Evil')
  const invite = async () =>
    String(
      await one.org.actions.invite[1](inputs.invite.parse({ person: 'Mika', team: '', access: 'member' }))
    )
  return { it, one, good, evil, invite }
}
const sent = (it: { asked: Double[] }, ref: string) =>
  it.asked.filter((x) => x.url.includes(ref + '.supabase.co')).map((x) => JSON.parse(x.body))

test(
  'opening a link tells nothing about this computer, and a look-alike gets no key',
  { skip: !url },
  async (t) => {
    const { it, good, evil, invite } = await invited(t)
    const link = await invite()
    const two = computer()
    it.asked.length = 0
    assert.equal((await two.link('look', link)).status, 'shown')
    const { code } = readLink(link)!
    assert.deepEqual(sent(it, good.ref), [{ action: 'invitation', p: { invite: code } }])
    assert.deepEqual(Object.keys(it.asked[0].headers).sort(), ['apikey', 'content-type'])

    // The answer to joining is lost, and the same code comes again with another address or key.
    it.world.special = async (asked: Double) => {
      if (!asked.body.includes('"register"')) return
      await it.call(asked.body)
      throw Error('cut')
    }
    assert.deepEqual(await two.link('join', link), { status: 'failed', problem: 'network' })
    const key = sent(it, good.ref).at(-1).p.device as string
    it.world.special = (asked: Double) =>
      asked.url.includes(evil.ref) ? { status: 400, body: { message: 'Invalid invitation' } } : undefined
    const alike = link.replace(good.ref, evil.ref)
    assert.deepEqual(await two.link('look', alike), { status: 'failed', problem: 'used' })
    await two.link('join', alike)
    assert.ok(sent(it, evil.ref).length)
    assert.ok(!JSON.stringify(sent(it, evil.ref)).includes(key))
    // Looking at the real one again shows what it was, still without the key. Joining ends it.
    it.asked.length = 0
    const again = await two.link('look', link)
    assert.ok(again.status === 'shown' && again.invited.person === 'Mika')
    assert.ok(!JSON.stringify(it.asked).includes(key))
    assert.deepEqual(await two.link('join', link), { status: 'joined' })
    assert.equal(two.org.summary().org?.person, 'Mika')
  }
)

test(
  'only what was shown is joined, and what the other side says is cut to size',
  { skip: !url },
  async (t) => {
    const { it, good, evil, invite } = await invited(t)
    const link = await invite()
    const two = computer()
    await two.link('look', link)
    const changed = { status: 'failed', problem: 'changed' }
    assert.deepEqual(await two.link('join', link, { org: crypto.randomUUID() }), changed)
    assert.deepEqual(await two.link('join', link, { host: evil.ref + '.supabase.co' }), changed)
    assert.ok(!sent(it, good.ref).some((x) => x.action === 'register' && x.p.invite === readLink(link)!.code))

    const answer = {
      org: crypto.randomUUID(),
      name: 'N',
      person: 'P',
      team: '',
      access: 'member',
      expires: new Date().toISOString()
    }
    const say = (more: object) => {
      it.world.special = (asked: Double) =>
        asked.url.includes(evil.ref)
          ? { status: 200, body: { invitation: { ...answer, ...more } } }
          : undefined
      return two.link('look', link.replace(good.ref, evil.ref))
    }
    const long = await say({
      name: 'N'.repeat(200000),
      person: 'Mi\u202eka\u0000\n\u2066',
      team: '漢'.repeat(300)
    })
    assert.ok(long.status === 'shown')
    assert.deepEqual(
      [long.invited.name.length, long.invited.person, long.invited.team.length],
      [128, 'Mika', 128]
    )
    for (const more of [{ access: 'joinOrgHelp' }, { expires: 'never' }, { name: '\u202e' }, { org: 'x' }])
      assert.deepEqual(await say(more), { status: 'failed', problem: 'server' }, JSON.stringify(more))
    // An organization that turns out to be another one is not taken on.
    it.world.special = (asked: Double) => {
      if (!asked.url.includes(evil.ref)) return
      const body = asked.body.includes('"register"')
        ? { version: 1, org: crypto.randomUUID(), name: 'N', person: 'P', access: 'member', policy: {} }
        : { invitation: answer }
      return { status: 200, body }
    }
    await two.link('look', link.replace(good.ref, evil.ref))
    assert.deepEqual(await two.link('join', link.replace(good.ref, evil.ref)), changed)
    assert.equal(two.org.summary().org, null)
  }
)

test('the last choice is read, whatever was still on its way', { skip: !url }, async (t) => {
  const it = await world(t)
  const shop = it.add('Shop')
  const other = it.add('Other')
  const one = computer()
  await one.act({ do: 'token', token: it.token })
  it.world.special = async (asked: Double) => {
    if (asked.url.includes('/organizations/orbit') || asked.url.includes(other.ref))
      await new Promise((ok) => setTimeout(ok, 200))
  }
  const plan = one.act({ do: 'plan', organization: 'orbit' })
  const slow = one.act({ do: 'inspect', ref: other.ref })
  const last = await one.act({ do: 'inspect', ref: shop.ref })
  assert.equal(last.found?.ref, shop.ref)
  await Promise.all([plan, slow])
  assert.equal((await one.act({ do: 'look' })).found?.ref, shop.ref)
  // The same for a token that took long, which must not take the newer one with it.
  let first = true
  it.world.special = async (asked: Double) => {
    if (!first || !asked.url.endsWith('/organizations')) return
    first = false
    await new Promise((ok) => setTimeout(ok, 200))
    return { status: 401 }
  }
  const early = one.act({ do: 'token', token: 'sbp_' + 'a'.repeat(40) })
  assert.equal((await one.act({ do: 'token', token: it.token })).phase, 'choose')
  await early
  assert.equal((await one.act({ do: 'inspect', ref: shop.ref })).found?.ref, shop.ref)
})

test('what is finished keeps its key until somebody really gives it up', { skip: !url }, async (t) => {
  const it = await world(t)
  const shop = it.add('Shop')
  const use = { do: 'use', ref: shop.ref, into: '', ...people } as const
  const one = computer()
  await one.act({ do: 'token', token: it.token })
  // Refused at the very last step, when the tables are there already.
  it.world.special = (asked: Double) =>
    asked.body.includes('"register"') ? { status: 400, body: { message: 'Invalid invitation' } } : undefined
  await one.act(use)
  let state = await one.settled()
  assert.deepEqual([state.trouble?.problem, state.step], ['owner', 'owner'])
  it.world.special = undefined
  await one.act({ do: 'resume' })
  assert.equal((await one.settled()).phase, 'done')
  for (const [answer, problem] of [
    [
      () => {
        throw Error('offline')
      },
      'network'
    ],
    [() => ({ status: 540 }), 'paused'],
    [() => ({ status: 200, body: { version: 1, revoked: true } }), 'lost']
  ] as const) {
    it.world.special = (asked: Double) => (asked.url.includes('/rpc/') ? answer() : undefined)
    state = await one.act({ do: 'open' })
    assert.deepEqual([state.phase, state.trouble?.problem], ['done', problem])
  }
  it.world.special = undefined
  assert.equal((await one.act({ do: 'drop' })).phase, 'done', 'this is not the way to give it up')
  assert.equal((await one.again().act({ do: 'look' })).phase, 'done')
  await one.act({ do: 'open' })
  assert.equal(one.org.summary().org?.access, 'owner')

  const two = computer()
  await two.act({ do: 'token', token: it.token })
  await two.act(use)
  await two.settled()
  assert.equal((await two.act({ do: 'forget' })).phase, 'token')
  assert.equal((await two.act({ do: 'open' })).phase, 'token')
  assert.equal(two.org.summary().org, null)
  // A failure in the last part of the SQL leaves none of it, and the words say no more than that.
  const three = it.add('Third')
  await it.pool.query('drop schema shikaki cascade; drop function public.shikaki_rpc')
  it.world.special = async (asked: Double) => {
    if (!asked.body.includes('create schema')) return
    const { query } = JSON.parse(asked.body)
    const broken = query.replace(/notify pgrst[^;]*;/, 'select 1/0;')
    return { status: 400, body: await it.pool.query(broken).then(String, String) }
  }
  await two.act({ do: 'token', token: it.token })
  await two.act({ ...use, ref: three.ref })
  assert.equal((await two.settled()).trouble?.problem, 'sql')
  const left = await it.pool.query("select to_regnamespace('shikaki') as it")
  assert.equal(left.rows[0].it, null)
})
