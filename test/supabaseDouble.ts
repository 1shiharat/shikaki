const http = require('node:http') as typeof import('node:http')
const { Client, Pool } = require('pg') as typeof import('pg')

type Answer = { status: number; body?: unknown; headers?: Record<string, string> }
type Asked = { method: string; url: string; headers: Record<string, string>; body: string }
type Project = { ref: string; name: string; organization: string; status: string; looks: number }

const letters = (n: number) =>
  Array.from({ length: n }, () => String.fromCharCode(97 + Math.floor(Math.random() * 26))).join('')
const note = (role: string) =>
  ['{"alg":"HS256"}', JSON.stringify({ role }), 'signature']
    .map((x) => Buffer.from(x).toString('base64url'))
    .join('.')

/**
 * Stands in for Supabase: the part of the Management API the app uses, and a project in front of a real
 * PostgreSQL. SQL runs as an owner without special rights, and the web only ever gets the anon role.
 */
async function supabase(source: string) {
  const admin = new Client({ connectionString: source })
  await admin.connect()
  const name = 'web_' + crypto.randomUUID().replaceAll('-', '')
  const owner = name + '_owner'
  for (const role of ['anon', 'authenticated'])
    await admin.query(
      `do $$begin if not exists(select 1 from pg_roles where rolname='${role}') then create role ${role};end if;end$$`
    )
  await admin.query(`create role ${owner} login nosuperuser`)
  await admin.query(`grant anon, authenticated to ${owner}`)
  // The web comes in through a role of its own, which may become the public ones and nothing else.
  const web = name + '_web'
  await admin.query(`create role ${web} login noinherit nosuperuser`)
  await admin.query(`grant anon, authenticated to ${web}`)
  await admin.query(`create database ${name} owner ${owner}`)
  const address = new URL(source)
  address.pathname = '/' + name
  const top = new Client({ connectionString: String(address) })
  await top.connect()
  // A project lets the web roles into the public schema and hands them every function made there.
  await top.query(`alter schema public owner to ${owner};
    grant usage on schema public to anon, authenticated;
    alter default privileges for role ${owner} in schema public grant execute on functions to anon, authenticated;
    create table public.customers(name text); insert into public.customers values('kept');
    alter table public.customers owner to ${owner}`)
  await top.end()
  address.username = owner
  const pool = new Pool({ connectionString: String(address), max: 4 })
  address.username = web
  const door = new Pool({ connectionString: String(address), max: 4 })
  for (const each of [pool, door]) each.on('error', () => undefined)

  const token = 'sbp_' + 'fc' + crypto.randomUUID().replaceAll('-', '')
  const publishable = 'sb_' + 'publishable_' + crypto.randomUUID().replaceAll('-', '').slice(0, 24)
  const secret = 'sb_' + 'secret_' + crypto.randomUUID().replaceAll('-', '').slice(0, 24)
  const legacy = note('anon')
  const service = note('service_role')
  const asked: Asked[] = []
  const projects: Project[] = []
  const passwords: string[] = []
  const world = {
    /** How often a new project says that it is still starting. */
    slow: 1,
    plan: 'free' as string | undefined,
    /** Answers instead of the usual one. */
    special: undefined as ((asked: Asked) => Answer | undefined | Promise<Answer | undefined>) | undefined,
    keys: [
      { name: 'service_role', type: 'legacy', api_key: service },
      { name: 'anon', type: 'legacy', api_key: legacy },
      { name: 'default', type: 'secret', api_key: secret },
      { name: 'default', type: 'publishable', api_key: publishable }
    ] as object[]
  }
  const view = (x: Project) => ({
    id: x.ref,
    ref: x.ref,
    name: x.name,
    organization_id: x.organization,
    organization_slug: x.organization,
    region: 'ap-northeast-1',
    created_at: new Date().toISOString(),
    status: x.status,
    database: { host: 'db', version: '17', postgres_engine: '17', release_channel: 'ga' }
  })
  function add(title: string, status = 'ACTIVE_HEALTHY', organization = 'orbit') {
    const project = { ref: letters(20), name: title, organization, status, looks: 0 }
    projects.push(project)
    return project
  }
  async function manage(path: string, query: string, method: string, body: string): Promise<Answer> {
    const ok = (value: unknown, status = 200): Answer => ({ status, body: value })
    // Supabase turns down what its document does not allow, so this does as well.
    const bad = (what: string) => ok({ message: 'Not allowed: ' + what }, 400)
    const asks = Object.fromEntries(new URLSearchParams(query))
    const list = path.replace(/^\/projects\/[a-z]{20}/, '/projects/ref')
    const allowed: { [path: string]: string } = {
      '/projects/available-regions': 'continent organization_slug',
      '/projects/ref/health': 'services',
      '/projects/ref/api-keys': 'reveal'
    }
    if (Object.keys(asks).sort().join(' ') !== (allowed[list] ?? '')) return bad('query')
    if (method !== (list.endsWith('/query') || (path === '/projects' && body) ? 'POST' : 'GET'))
      return ok({ message: 'Cannot ' + method }, 404)
    if (path === '/organizations') return ok([{ id: 'orbit', slug: 'orbit', name: 'Orbit' }])
    if (path === '/organizations/orbit')
      return world.plan
        ? ok({ id: 'orbit', name: 'Orbit', plan: world.plan, opt_in_tags: [], allowed_release_channels: [] })
        : ok({ message: 'missing' }, 403)
    if (path === '/projects/available-regions') {
      if (asks.organization_slug !== 'orbit' || !/^(NA|SA|EU|AF|AS|OC|AN)$/.test(asks.continent))
        return bad('region')
      const area = { type: 'smartGroup', code: 'apac', name: 'Asia-Pacific' }
      const specific = [
        { type: 'specific', code: 'ap-northeast-1', name: 'Northeast Asia (Tokyo)', provider: 'AWS' },
        { type: 'specific', code: 'eu-west-2', name: 'West Europe (London)', provider: 'AWS' }
      ]
      const groups = [area, { type: 'smartGroup', code: 'emea', name: 'Europe' }]
      return ok({
        recommendations: { smartGroup: area, specific },
        all: { smartGroup: groups, specific }
      })
    }
    if (path === '/projects' && method === 'GET') return ok(projects.map(view))
    if (path === '/projects') {
      const input = JSON.parse(body)
      const { type, code } = input.region_selection ?? {}
      const places = { specific: /^[a-z]{2}-[a-z]+-\d$/, smartGroup: /^(americas|emea|apac)$/ }
      if (Object.keys(input).sort().join(' ') !== 'db_pass name organization_slug region_selection')
        return bad('body')
      if (!places[type as keyof typeof places]?.test(code)) return bad('region')
      passwords.push(input.db_pass)
      return ok(view(add(input.name, 'COMING_UP', input.organization_slug)), 201)
    }
    const [, ref, rest] = /^\/projects\/([a-z]{20})(.*)$/.exec(path) ?? []
    const project = projects.find((x) => x.ref === ref)
    if (!project) return ok({ message: 'Not found' }, 404)
    if (!rest) {
      if (project.status === 'COMING_UP' && project.looks++ >= world.slow) project.status = 'ACTIVE_HEALTHY'
      return ok(view(project))
    }
    if (rest === '/health') {
      if (asks.services !== 'db,rest') return bad('services')
      return ok(['db', 'rest'].map((name) => ({ name, healthy: true, status: 'ACTIVE_HEALTHY' })))
    }
    if (rest === '/api-keys') return asks.reveal === 'false' ? ok(world.keys) : bad('reveal')
    if (rest === '/database/query') {
      if (Object.keys(JSON.parse(body)).join() !== 'query') return bad('body')
      const client = await pool.connect()
      try {
        const result = (await client.query(JSON.parse(body).query)) as unknown
        const last = (Array.isArray(result) ? result.at(-1) : result) as { rows: object[] }
        return ok(last.rows, 201)
      } catch (error) {
        return ok({ message: String(error) }, 400)
      } finally {
        client.release(true)
      }
    }
    return ok({ message: 'Unknown' }, 404)
  }
  /** What a project answers to a call of its function, as the given role. */
  async function call(body: string, role = 'anon', sub = ''): Promise<Answer> {
    const client = await door.connect()
    try {
      const { action, p } = JSON.parse(body)
      await client.query('begin')
      // The time each role is given at Supabase.
      await client.query(
        `select set_config('role',$1,true), set_config('request.jwt.claims',$2,true),
        set_config('request.method','POST',true), set_config('statement_timeout',$3,true)`,
        [role, JSON.stringify({ role, ...(sub && { sub }) }), role === 'anon' ? '3s' : '8s']
      )
      const result = await client.query('select public.shikaki_rpc($1,$2) as data', [action, p])
      await client.query('commit')
      return { status: 200, body: result.rows[0].data }
    } catch (error) {
      const { code, message } = error as { code: string; message: string }
      await client.query('rollback')
      const status = code === '42501' ? 401 : code === '42883' ? 404 : 400
      return { status, body: { code, message } }
    } finally {
      client.release()
    }
  }
  async function answer(request: Asked): Promise<Answer> {
    asked.push(request)
    const other = await world.special?.(request)
    if (other) return other
    const url = new URL(request.url)
    if (url.origin === 'https://api.supabase.com') {
      if (request.headers.authorization !== 'Bearer ' + token) return { status: 401, body: { message: 'no' } }
      return manage(url.pathname.replace('/v1', ''), url.search, request.method, request.body)
    }
    const project = projects.find((x) => url.origin === 'https://' + x.ref + '.supabase.co')
    if (!project) return { status: 404, body: {} }
    if (project.status === 'INACTIVE') return { status: 540, body: {} }
    const key = request.headers.apikey
    const note = request.headers.authorization
    if (key === publishable ? note : key !== legacy || note !== 'Bearer ' + legacy)
      return { status: 401, body: { message: 'Invalid API key' } }
    if (url.pathname !== '/rest/v1/rpc/shikaki_rpc') return { status: 404, body: {} }
    return call(request.body)
  }
  return {
    world,
    asked,
    projects,
    passwords,
    add,
    call,
    pool,
    door,
    token,
    publishable,
    legacy,
    /** What must never be seen, kept or sent on. */
    secrets: () => [token, secret, service, ...passwords],
    fetch: (async (url: string | URL, init: RequestInit = {}) => {
      const headers = Object.fromEntries(new Headers(init.headers))
      if (init.redirect !== 'error') throw Error('Redirects must not be followed')
      const {
        status,
        body,
        headers: own
      } = await answer({
        method: init.method ?? 'GET',
        url: String(url),
        headers,
        body: String(init.body ?? '')
      })
      init.signal?.throwIfAborted()
      return new Response(JSON.stringify(body ?? null), { status, headers: own })
    }) as typeof fetch,
    /** The same over HTTP. The address that was meant is the path. */
    async serve() {
      const server = http.createServer(async (req, res) => {
        let body = ''
        for await (const part of req) body += part
        const headers = Object.fromEntries(Object.entries(req.headers).map(([k, v]) => [k, String(v)]))
        const reply = await answer({
          method: req.method!,
          url: decodeURIComponent(req.url!.slice(1)),
          headers,
          body
        }).catch(() => undefined)
        // Cut off in the middle, as when the network goes away.
        if (!reply) return void res.destroy()
        res.writeHead(reply.status, { 'Content-Type': 'application/json', ...reply.headers })
        res.end(JSON.stringify(reply.body ?? null))
      })
      await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
      const { port } = server.address() as import('node:net').AddressInfo
      return { base: 'http://127.0.0.1:' + port + '/', close: () => server.close() }
    },
    async close() {
      await pool.end()
      await door.end()
      await admin.query('drop database ' + name + ' with (force)')
      await admin.query('drop owned by ' + owner)
      await admin.query('drop role ' + owner)
      await admin.query('drop role ' + web)
      await admin.end()
    }
  }
}
module.exports = { supabase }
