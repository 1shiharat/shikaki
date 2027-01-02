import { createHash, randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { z } from 'zod'
import { projectAddress, projectRef } from '../../shared/organization/invitation'
import type {
  FoundingCommand,
  FoundingProblem,
  FoundingState,
  FoundingStep
} from '../../shared/organization/supabase'
import { schema } from '../../server/db'
import type { Store } from '../context'
import { keyedCall, Refusal } from './keyed'
import { management, Stuck, type Project } from './management'

export type Keyed = { kind: 'Supabase'; url: string; key: string; device: string; keyed: true }
type Options = {
  s: Store
  keys: { seal: (value: string) => string; unseal: (value: string) => string }
  tell: (state: FoundingState) => void
  /** Whether this computer already belongs to an organization. */
  known: (id: string) => boolean
  /** Starts using the finished connection. */
  adopt: (connection: Keyed) => Promise<void>
  /** Tests cannot wait as long as a new project takes. */
  pace?: number
}
/**
 * What was begun, so that it can go on after anything. The key of this device is kept, sealed, before
 * it is registered: an answer that gets lost must not leave an organization without its owner.
 * The token and the password of the database are never part of it.
 */
const record = z.object({
  mode: z.enum(['create', 'use', 'renew']),
  project: z.string(),
  organization: z.string().default(''),
  region: z.string().default(''),
  /** The projects of that name from before, when a request to make one may have gone out. */
  before: z.array(z.string()).optional(),
  ref: projectRef.optional(),
  into: z.string().default(''),
  company: z.string().default(''),
  person: z.string().default(''),
  team: z.string().default(''),
  device: z.string().default(''),
  connection: z.string().optional()
})
type Record = z.infer<typeof record>
const kept = record.nullish().transform((x) => x ?? undefined)

const waiting = [
  'COMING_UP',
  'ACTIVE_UNHEALTHY',
  'UNKNOWN',
  'RESTORING',
  'UPGRADING',
  'RESTARTING',
  'RESIZING',
  'PROMOTING',
  'RIGHTSIZING'
]
const resting = ['INACTIVE', 'PAUSING']
/** Areas to offer when Supabase does not say which it has. */
const areas = [
  { code: 'apac', name: 'Asia-Pacific' },
  { code: 'americas', name: 'Americas' },
  { code: 'emea', name: 'Europe' }
]
/** The region this computer is nearest to, as far as its clock tells. */
export function nearby(zone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const places: { [zone: string]: string } = {
    'Asia/Tokyo': 'ap-northeast-1',
    'Asia/Seoul': 'ap-northeast-2',
    'Asia/Singapore': 'ap-southeast-1',
    'Asia/Kolkata': 'ap-south-1',
    'Asia/Calcutta': 'ap-south-1',
    'Australia/Sydney': 'ap-southeast-2',
    'Europe/London': 'eu-west-2',
    'Europe/Paris': 'eu-west-3',
    'Europe/Berlin': 'eu-central-1',
    'America/Sao_Paulo': 'sa-east-1'
  }
  const continent =
    { Asia: 'AS', Australia: 'OC', Pacific: 'OC', Europe: 'EU', Africa: 'AF' }[zone.split('/')[0]] ?? 'NA'
  const area = { AS: 'apac', OC: 'apac', EU: 'emea', AF: 'emea' }[continent] ?? 'americas'
  return { place: places[zone], continent, area }
}
const digest = (value: string) => createHash('sha256').update(value).digest('hex')
/**
 * Everything the project needs, as one piece of SQL that can run again. Only the digest of the start
 * code is in it. The code works once, within the hour, and a new one replaces the one before.
 */
export function openingSql(code: string, into: string) {
  const org = into ? "'" + z.string().uuid().parse(into) + "'" : 'null'
  // One transaction with the tables, so that whatever fails leaves all of it as it was.
  const tables = schema().replace(/commit;\s*$/, '')
  return (
    tables +
    `
-- People who sign in at Supabase keep doing so as before. Without any, an account alone opens nothing.
update shikaki.version
  set anon = true,
  keyed = keyed or not exists (select 1 from shikaki.devices where login is not null);
grant execute on function public.shikaki_rpc (text, jsonb) to anon;
delete from shikaki.invites where access = 'owner';
insert into shikaki.invites (digest, org, access, expires, keyed)
  values ('\\x${digest(code)}', ${org}, 'owner', now() + interval '1 hour', true);
notify pgrst, 'reload schema';
commit;
`
  )
}

export function founding({ s, keys, tell, known, adopt, pace = 1 }: Options) {
  let token = ''
  let idle: NodeJS.Timeout | undefined
  /** What is going on: reading, which the next choice replaces, or making, which nothing disturbs. */
  let running: AbortController | undefined
  let building = false
  let state: FoundingState = { phase: 'token' }
  const api = management(() => token)
  const load = () => s.load('founding', kept)
  const save = (value: Record | null) => s.set('founding', value)
  function change(next: Omit<FoundingState, 'begun'>) {
    const r = load()
    state = {
      ...next,
      ...(r && { begun: { project: r.project, ref: r.ref, renew: r.mode === 'renew' } }),
      // What is finished stays so after a restart, until the person goes on.
      ...(r?.connection && { phase: 'done' as const })
    }
    tell(state)
    return state
  }
  function discard() {
    token = ''
    clearTimeout(idle)
  }
  function touch() {
    clearTimeout(idle)
    idle = setTimeout(
      () => {
        if (running) return touch()
        discard()
        change({ phase: 'token' })
      },
      30 * 60 * 1000
    )
    idle.unref()
  }
  const stuck = (error: unknown): NonNullable<FoundingState['trouble']> =>
    error instanceof Stuck ? { problem: error.problem, ...error.detail } : { problem: 'server' }
  /** A token that does not do is forgotten, because only another one helps. */
  function failed(error: unknown, otherwise: Omit<FoundingState, 'begun'>) {
    const trouble = stuck(error)
    if (trouble.problem !== 'token' && trouble.problem !== 'permission')
      return change({ ...otherwise, trouble })
    discard()
    return change({ phase: 'token', trouble })
  }
  const listed = (projects: Project[]) =>
    projects
      .map((x) => ({
        ref: x.ref,
        name: x.name,
        organization: x.organization_slug,
        paused: resting.includes(x.status)
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
  async function choices(signal: AbortSignal) {
    const organizations = await api.organizations(signal)
    const projects = await api.projects(signal)
    return { organizations, projects: listed(projects) }
  }
  async function receive(value: string, signal: AbortSignal) {
    if (!/^sbp_\w{20,300}$/.test(value.trim()))
      return change({ phase: 'token', trouble: { problem: 'token' } })
    token = value.trim()
    touch()
    try {
      const offer = await choices(signal)
      signal.throwIfAborted()
      return change({ phase: 'choose', ...offer })
    } catch (error) {
      if (signal.aborted) return state
      discard()
      return change({ phase: 'token', trouble: stuck(error) })
    }
  }
  const chosen = () => ({
    phase: 'choose' as const,
    organizations: state.organizations,
    projects: state.projects,
    plan: state.plan
  })
  async function plan(organization: string, signal: AbortSignal) {
    const { place, continent, area } = nearby()
    const free = await api.free(organization, signal)
    const offer = await api.regions(organization, continent, signal)
    const regions = offer ? [...offer.all.smartGroup, ...offer.all.specific] : areas
    const near = [place, offer?.recommendations.smartGroup.code, area].find((x) =>
      regions.some((y) => y.code === x)
    )
    signal.throwIfAborted()
    const active = state.projects?.filter((x) => !x.paused).length ?? 0
    return change({
      ...chosen(),
      plan: { organization, free, active, regions, near: near ?? regions[0].code }
    })
  }
  /** Looks at what is there. A schema of this name that somebody else made is left alone. */
  async function inspect(ref: string, signal: AbortSignal) {
    const [there] = await api.rows(
      z.object({ taken: z.boolean(), ours: z.boolean() }),
      ref,
      `select to_regnamespace('shikaki') is not null or to_regprocedure('public.shikaki_rpc(text,jsonb)') is not null as taken,
  to_regclass('shikaki.version') is not null and to_regclass('shikaki.orgs') is not null as ours`,
      signal
    )
    if (!there || (there.taken && !there.ours)) throw new Stuck('foreign')
    if (!there.ours) return []
    return api.rows(
      z.object({ id: z.string().uuid(), name: z.string() }),
      ref,
      'select id, name from shikaki.orgs order by name limit 100',
      signal
    )
  }

  const update = (part: Partial<Record>) => {
    const next = { ...load()!, ...part }
    save(next)
    return next
  }
  const step = (name: FoundingStep) => change({ ...chosen(), phase: 'running', step: name })
  async function make(r: Record, signal: AbortSignal) {
    const same = async () =>
      (await api.projects(signal)).filter(
        (x) => x.organization_slug === r.organization && x.name === r.project
      )
    let now = await same()
    if (r.before) {
      // The request went out and its answer never came. Look twice before making a second project.
      const before = r.before
      for (let round = 0; ; round++) {
        const made = now.find((x) => !before.includes(x.ref))
        if (made) return update({ ref: made.ref, before: undefined })
        if (round === 2) break
        await sleep(5000 * pace, undefined, { signal })
        now = await same()
      }
    }
    update({ before: now.map((x) => x.ref) })
    try {
      const { ref } = await api.create(
        {
          organization: r.organization,
          name: r.project,
          region: r.region,
          // Nobody needs to know it: the tables are made without it, and Supabase can set a new one.
          password: randomBytes(32).toString('base64url')
        },
        signal
      )
      return update({ ref, before: undefined })
    } catch (error) {
      // Only these leave open whether there is a project now.
      if (error instanceof Stuck && !['network', 'server'].includes(error.problem))
        update({ before: undefined })
      throw error
    }
  }
  /** Repeats `look` until it says yes. Short troubles on the way are part of a start. */
  async function until(
    look: () => Promise<boolean>,
    signal: AbortSignal,
    { every, times, late }: { every: number; times: number; late: FoundingProblem }
  ) {
    let last: Stuck | undefined
    for (let n = 0; n < times; n++) {
      let pause = every
      try {
        if (await look()) return
        last = undefined
      } catch (error) {
        if (!(error instanceof Stuck) || !['network', 'server', 'limit'].includes(error.problem)) throw error
        last = error
        if (error.detail.seconds) pause = Math.max(every, error.detail.seconds * 1000)
      }
      await sleep(pause * pace, undefined, { signal })
    }
    throw last ?? new Stuck(late)
  }
  async function ready(ref: string, signal: AbortSignal) {
    let blind = 0
    const look = async () => {
      const { status } = await api.project(ref, signal)
      if (resting.includes(status)) throw new Stuck('paused')
      if (waiting.includes(status)) return false
      if (status !== 'ACTIVE_HEALTHY') throw new Stuck('broken')
      try {
        return await api.healthy(ref, signal)
      } catch (error) {
        // The project says that it runs. Without the details the next steps find out, and they wait too.
        if (error instanceof Stuck && error.problem === 'server' && ++blind > 5) return true
        throw error
      }
    }
    await until(look, signal, { every: 5000, times: 180, late: 'slow' })
  }
  async function register(c: Keyed, r: Record, invite: string, signal: AbortSignal) {
    const look = async () => {
      try {
        const answer = await keyedCall(
          c,
          'register',
          { device: c.device, invite, name: r.company, person: r.person, team: r.team },
          signal
        )
        if (!z.object({ org: z.string().uuid() }).safeParse(answer).success) throw new Stuck('server')
        return true
      } catch (error) {
        if (!(error instanceof Refusal)) throw error
        // The function and a new key take a moment to be known everywhere.
        if (error.reason === 'absent' || error.reason === 'key') {
          refused = error.reason
          return false
        }
        if (error.reason === 'limit') throw new Stuck('limit', { seconds: 30 })
        throw new Stuck(
          error.reason === 'paused' || error.reason === 'network' || error.reason === 'server'
            ? error.reason
            : 'owner'
        )
      }
    }
    let refused: 'absent' | 'key' = 'absent'
    await until(look, signal, { every: 3000, times: 30, late: 'closed' }).catch((error) => {
      throw error instanceof Stuck && error.problem === 'closed' && refused === 'key'
        ? new Stuck('key')
        : error
    })
  }
  async function build(signal: AbortSignal) {
    let r = load()!
    if (!r.ref) {
      step('create')
      r = await make(r, signal)
    }
    const ref = r.ref!
    step('wait')
    await ready(ref, signal)
    step('tables')
    await inspect(ref, signal)
    if (r.mode === 'renew') {
      await api.sql(ref, schema() + "\nnotify pgrst, 'reload schema';", signal)
      save(null)
      return
    }
    const code = randomBytes(32).toString('hex')
    await api.sql(ref, openingSql(code, r.into), signal)
    step('key')
    const key = await api.publicKey(ref, signal)
    step('owner')
    const device = keys.unseal(r.device)
    const c: Keyed = { kind: 'Supabase', url: projectAddress(ref), key, device, keyed: true }
    await register(c, r, code, signal)
    update({ connection: keys.seal(JSON.stringify(c)), device: '' })
  }
  function start() {
    const mine = (running = new AbortController())
    building = true
    const before = chosen()
    const renewed = load()?.mode === 'renew'
    build(mine.signal)
      .then(
        () => {
          discard()
          running = undefined
          building = false
          change({ phase: 'done', renewed })
        },
        (error: unknown) => {
          if (running === mine) {
            running = undefined
            building = false
          }
          if (mine.signal.aborted) return
          // These mean that nothing was made or touched, so the person chooses again.
          const nothing = ['full', 'billing', 'refused', 'foreign'].includes(stuck(error).problem)
          if (nothing) save(null)
          failed(error, nothing ? before : { ...before, phase: 'running', step: state.step })
        }
      )
      .catch(() => undefined)
    return state
  }
  function begin(value: z.input<typeof record>) {
    let device = ''
    try {
      // Without a safe place for the key there is no use in making anything.
      if (value.mode !== 'renew') device = keys.seal(crypto.randomUUID())
    } catch {
      return change({ ...chosen(), trouble: { problem: 'store' } })
    }
    save(record.parse({ ...value, device }))
    step(value.ref ? 'wait' : 'create')
    return start()
  }
  function halt() {
    running?.abort()
    running = undefined
    building = false
    discard()
    return change({ phase: 'token' })
  }
  /** Why the finished organization does not open. Its key is kept whatever it was. */
  const closed = (error: unknown): NonNullable<FoundingState['trouble']> => {
    if (!(error instanceof Refusal)) return { problem: 'server' }
    const { reason } = error
    if (reason === 'invalid' || reason === 'late') return { problem: 'lost' }
    if (reason === 'limit') return { problem: 'limit', seconds: 30 }
    return { problem: reason === 'absent' ? 'closed' : reason }
  }
  const nameOf = (ref: string) => state.projects?.find((x) => x.ref === ref)?.name ?? ref

  async function act(command: FoundingCommand): Promise<FoundingState> {
    if (command.do === 'look')
      return running || token ? state : change({ ...state, phase: state.phase === 'done' ? 'done' : 'token' })
    if (command.do === 'stop') return halt()
    if (command.do === 'forget' || (command.do === 'drop' && !load()?.connection)) {
      halt()
      save(null)
      return change({ phase: 'token' })
    }
    if (command.do === 'drop') return change({ phase: 'done' })
    if (building) return state
    // The last choice counts. What an earlier one still waits for is no longer wanted.
    running?.abort()
    running = undefined
    if (command.do === 'open') {
      const sealed = load()?.connection
      if (!sealed) return change({ phase: 'token' })
      try {
        await adopt(JSON.parse(keys.unseal(sealed)) as Keyed)
      } catch (error) {
        return change({ phase: 'done', trouble: closed(error) })
      }
      save(null)
      return change({ phase: 'token' })
    }
    if (load()?.connection) return change({ phase: 'done' })
    const mine = (running = new AbortController())
    const { signal } = mine
    const over = () => {
      if (running === mine) running = undefined
    }
    if (command.do === 'token')
      try {
        return await receive(command.token, signal)
      } finally {
        over()
      }
    if (!token) {
      over()
      return change({ phase: 'token' })
    }
    touch()
    if (command.do === 'plan' || command.do === 'inspect')
      try {
        if (command.do === 'plan') return await plan(command.organization, signal)
        const { status } = await api.project(command.ref, signal)
        if (resting.includes(status)) throw new Stuck('paused')
        const organizations = await inspect(command.ref, signal)
        signal.throwIfAborted()
        const found = {
          ref: command.ref,
          organizations: organizations.map((x) => ({ ...x, mine: known(x.id) }))
        }
        return change({ ...chosen(), found })
      } catch (error) {
        return signal.aborted ? state : failed(error, chosen())
      } finally {
        over()
      }
    over()
    if (command.do === 'resume') {
      if (!load()) return change(chosen())
      step(load()!.ref ? 'wait' : 'create')
      return start()
    }
    if (command.do === 'create') {
      const { do: mode, ...values } = command
      return begin({ ...values, mode })
    }
    const project = nameOf(command.ref)
    if (command.do === 'renew' || known(command.into))
      return begin({ mode: 'renew', ref: command.ref, project })
    const { do: mode, ...values } = command
    return begin({ ...values, mode, project })
  }
  return { act, stop: halt }
}
