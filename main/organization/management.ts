import { z } from 'zod'
import { projectRef, publicKey } from '../../shared/organization/invitation'
import { region, type FoundingProblem, type Permission } from '../../shared/organization/supabase'

/** Only the name of the problem goes on. An answer may hold details of the account, or keys. */
export class Stuck extends Error {
  constructor(
    readonly problem: FoundingProblem,
    readonly detail: { permission?: Permission; seconds?: number } = {}
  ) {
    super('Supabase: ' + problem)
  }
}

const api = 'https://api.supabase.com/v1'
const named = z.string().transform((x) => x.slice(0, 200))
const organizations = z.array(z.object({ slug: z.string().regex(/^[\w-]{1,100}$/), name: named }))
const project = z.object({
  ref: projectRef,
  organization_slug: z.string(),
  name: named,
  created_at: z.string(),
  status: z.string()
})
export type Project = z.infer<typeof project>
const place = z.object({ code: region, name: named })
const regions = z.object({
  recommendations: z.object({ smartGroup: place }),
  all: z.object({ smartGroup: z.array(place), specific: z.array(place) })
})
/** Everything else an answer holds, such as secret keys, is dropped while it is read. */
const keys = z.array(
  z.object({ name: z.string(), type: z.string().nullish(), api_key: z.string().nullish() }).catch({
    name: ''
  })
)
const health = z.array(z.object({ name: z.string(), status: z.string() }))

type Ask = {
  method?: 'POST'
  body?: object
  permission: Permission
  signal: AbortSignal
}
/**
 * The part of the Management API that setting up needs. `access` hands out the token for each request,
 * so where it comes from can change, and nothing here keeps it.
 */
export function management(access: () => string) {
  async function ask(path: string, { method, body, permission, signal }: Ask): Promise<unknown> {
    const headers = { Authorization: 'Bearer ' + access(), 'Content-Type': 'application/json' }
    let response
    try {
      response = await fetch(api + path, {
        method: method ?? 'GET',
        headers,
        body: body && JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(60000)])
      })
    } catch {
      signal.throwIfAborted()
      throw new Stuck('network')
    }
    const { status } = response
    if (response.ok) {
      try {
        return await response.json()
      } catch {
        signal.throwIfAborted()
        // Running SQL may answer with nothing at all.
        return undefined
      }
    }
    if (status === 401) throw new Stuck('token')
    if (status === 403) throw new Stuck('permission', { permission })
    if (status === 429) {
      const wait = Number(response.headers.get('x-ratelimit-reset') ?? response.headers.get('retry-after'))
      throw new Stuck('limit', { seconds: wait > 0 ? Math.min(Math.ceil(wait), 600) : 60 })
    }
    if (path === '/projects' && method) {
      // The reasons are not documented. The text is only looked at, and never shown.
      const text = (await response.text().catch(() => '')).slice(0, 4000)
      if (/free (?:plan |tier )?projects?|active projects|project limit|maximum (?:number|limit)/i.test(text))
        throw new Stuck('full')
      if (status === 402) throw new Stuck('billing')
      if (status < 500) throw new Stuck('refused')
    }
    if (status === 404) throw new Stuck('gone')
    // A gateway in front of the database has its own numbers above 500. SQL that failed answers 400 or 500.
    if (path.endsWith('/query') && (status === 400 || status === 500)) throw new Stuck('sql')
    throw new Stuck('server')
  }
  async function read<T>(schema: z.ZodType<T>, path: string, options: Ask): Promise<T> {
    const answer = schema.safeParse(await ask(path, options))
    if (!answer.success) throw new Stuck('server')
    return answer.data
  }
  const at = (ref: string) => '/projects/' + projectRef.parse(ref)
  const sql = (ref: string, query: string, signal: AbortSignal) =>
    ask(at(ref) + '/database/query', { method: 'POST', body: { query }, permission: 'database', signal })
  return {
    organizations: (signal: AbortSignal) =>
      read(organizations, '/organizations', { permission: 'organizations', signal }),
    projects: (signal: AbortSignal) =>
      read(z.array(project), '/projects', { permission: 'projects', signal }),
    project: (ref: string, signal: AbortSignal) => read(project, at(ref), { permission: 'project', signal }),
    /** Whether projects are free here. Reading it takes one more permission, so not knowing is fine. */
    async free(organization: string, signal: AbortSignal) {
      const plan = await read(z.object({ plan: z.string().optional() }), '/organizations/' + organization, {
        permission: 'organizations',
        signal
      }).catch((error) => {
        if (error instanceof Stuck && ['permission', 'server', 'gone'].includes(error.problem)) return
        throw error
      })
      return plan?.plan ? plan.plan === 'free' : undefined
    },
    /** The list is marked experimental at Supabase, so there is a way without it. */
    async regions(organization: string, continent: string, signal: AbortSignal) {
      const query = new URLSearchParams({ organization_slug: organization, continent })
      return read(regions, '/projects/available-regions?' + query, {
        permission: 'organizations',
        signal
      }).catch((error) => {
        if (error instanceof Stuck && !['token', 'limit', 'network'].includes(error.problem)) return
        throw error
      })
    },
    create: (
      p: { organization: string; name: string; region: string; password: string },
      signal: AbortSignal
    ) =>
      read(z.object({ ref: projectRef }), '/projects', {
        method: 'POST',
        permission: 'make',
        signal,
        body: {
          name: p.name,
          organization_slug: p.organization,
          db_pass: p.password,
          region_selection: {
            type: /^(?:americas|emea|apac)$/.test(p.region) ? 'smartGroup' : 'specific',
            code: p.region
          }
        }
      }),
    async healthy(ref: string, signal: AbortSignal) {
      const list = await read(health, at(ref) + '/health?services=db,rest', { permission: 'project', signal })
      return ['db', 'rest'].every((x) =>
        list.some((service) => service.name === x && service.status === 'ACTIVE_HEALTHY')
      )
    },
    sql,
    async rows<T>(row: z.ZodType<T>, ref: string, query: string, signal: AbortSignal) {
      const answer = z.array(row).safeParse(await sql(ref, query, signal))
      if (!answer.success) throw new Stuck('server')
      return answer.data
    },
    /** The key that may be handed out. The newer kind comes first, because the older one is going away. */
    async publicKey(ref: string, signal: AbortSignal) {
      const list = await read(keys, at(ref) + '/api-keys?reveal=false', { permission: 'keys', signal })
      const fit = (own: (x: (typeof list)[number]) => boolean) =>
        list.find((x) => own(x) && publicKey.safeParse(x.api_key).success)?.api_key
      const key =
        fit((x) => x.type === 'publishable' && !!x.api_key?.startsWith('sb_publishable_')) ??
        fit((x) => x.name === 'anon' && x.type !== 'secret')
      if (!key) throw new Stuck('key')
      return key
    }
  }
}
export type Management = ReturnType<typeof management>
