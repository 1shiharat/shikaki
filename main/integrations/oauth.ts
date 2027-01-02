import { createServer } from 'node:http'
import { randomBytes, createHash } from 'node:crypto'
import { endpoint } from '../agents/api'
import {
  desktopCallback,
  port,
  registration,
  type Connection,
  type Grant,
  type Landing
} from '../../shared/integrations/catalog'
import { isGoogle } from '../../shared/integrations/google'
import { Trouble, type Problem } from '../../shared/integrations/problems'
import { land } from './landing'
import { z } from 'zod'
const token = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().optional(),
  expires_in: z.number().optional(),
  scope: z.string().optional()
})

const refusal = z.object({ error: z.string() })
const refusals = new Map<string | null, Problem>([
  ['invalid_grant', 'expired'],
  ['invalid_client', 'client'],
  ['deleted_client', 'client'],
  ['unauthorized_client', 'client'],
  ['redirect_uri_mismatch', 'client'],
  ['access_denied', 'denied']
])
/** Names what was refused. The answer itself may hold details of the account and goes no further. */
async function refused(response: Response) {
  const answer = refusal.safeParse(await response.json().catch(() => undefined))
  const problem = refusals.get(answer.success ? answer.data.error : null)
  return problem ? new Trouble(problem) : Error('Authorization')
}
export async function exchange(
  c: Connection,
  g: Grant,
  params: Record<string, string>,
  signal = new AbortController().signal
) {
  const body = new URLSearchParams({ ...params, client_id: c.clientId })
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (c.service === 'notion' || c.service === 'chatwork')
    headers.Authorization = 'Basic ' + Buffer.from(c.clientId + ':' + g.secret).toString('base64')
  else if (g.secret && c.service !== 'slack') body.set('client_secret', g.secret)
  if (c.service === 'notion') headers['Content-Type'] = 'application/json'
  const response = await fetch(endpoint(registration(c).token), {
    method: 'POST',
    body: c.service === 'notion' ? JSON.stringify(params) : body,
    headers,
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(10000)])
  }).catch(() => {
    throw new Trouble(signal.aborted ? 'stopped' : 'network')
  })
  if (!response.ok) throw await refused(response)
  const raw = (await response.json()) as { authed_user?: unknown }
  const result = token.safeParse(
    c.service === 'slack'
      ? (raw.authed_user ?? (params.grant_type === 'refresh_token' ? raw : undefined))
      : raw
  )
  if (!result.success) throw Error('Authorization')
  const { access_token, refresh_token, expires_in, scope } = result.data
  return {
    key: access_token,
    secret: g.secret,
    refresh: refresh_token || g.refresh,
    expires: expires_in ? Date.now() + expires_in * 1000 : undefined,
    scope: scope || g.scope
  }
}

export async function authorize(
  c: Connection,
  g: Grant,
  launch: (url: string) => Promise<unknown>,
  {
    signal = new AbortController().signal,
    patience = 120000,
    landing,
    returned
  }: {
    signal?: AbortSignal
    patience?: number
    landing?: Landing
    /** The browser is done, whatever it brought. */
    returned?: () => void
  } = {}
) {
  const callback = desktopCallback(c.service)
  const verifier = randomBytes(48).toString('base64url')
  const state = randomBytes(32).toString('hex')
  const info = registration(c)
  const url = new URL(endpoint(info.authorize))
  const params = {
    state,
    client_id: c.clientId,
    response_type: 'code',
    redirect_uri: callback,
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url')
  }
  for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value)
  if (c.service === 'slack') url.searchParams.set('scope', '')
  if (info.scope) url.searchParams.set(c.service === 'slack' ? 'user_scope' : 'scope', info.scope)
  if (c.service === 'notion') url.searchParams.set('owner', 'user')
  if (isGoogle(c.service)) {
    url.searchParams.set('access_type', 'offline')
    // Another account can be chosen, and agreeing anew always brings a token that can be renewed.
    url.searchParams.set('prompt', 'select_account consent')
  }
  const code = await new Promise<string>((resolve, reject) => {
    // Settles only once the port is free, so that the next sign-in can listen there.
    const stop = (settle: () => void) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', cancel)
      server.close(settle)
      server.closeAllConnections()
    }
    const fail = (problem: Problem) => stop(() => reject(new Trouble(problem)))
    const cancel = () => fail('stopped')
    const timer = setTimeout(() => fail('late'), patience)
    const server = createServer((req, res) => {
      if (!req.url?.startsWith('/callback?')) {
        res.writeHead(404).end()
        return
      }
      const address = new URL(req.url, callback)
      const code = address.searchParams.get('code')
      if (
        req.method !== 'GET' ||
        req.headers.host !== new URL(callback).host ||
        address.pathname !== '/callback' ||
        address.searchParams.getAll('state').length !== 1 ||
        address.searchParams.get('state') !== state
      ) {
        res.writeHead(403).end()
        return
      }
      if (!code || address.searchParams.has('error') || address.searchParams.getAll('code').length !== 1) {
        const why = refusals.get(address.searchParams.get('error')) ?? 'denied'
        returned?.()
        res.once('close', () => fail(why))
        res.end(land(res, false, landing))
        return
      }
      returned?.()
      // A browser that hangs up early has still brought the code.
      res.once('close', () => stop(() => resolve(code)))
      res.end(land(res, true, landing))
    })
    server.on('error', () => fail('busy'))
    if (signal.aborted) return cancel()
    signal.addEventListener('abort', cancel)
    server.listen(port, '127.0.0.1', () => {
      launch(url.href).catch(() => fail('launch'))
    })
  })
  const grant = await exchange(
    c,
    g,
    {
      code,
      code_verifier: verifier,
      redirect_uri: callback,
      grant_type: 'authorization_code'
    },
    signal
  )
  // However far it got, what was cancelled leaves nothing behind.
  if (signal.aborted) throw new Trouble('stopped')
  // People can leave out single permissions at Google.
  if (isGoogle(c.service) && grant.scope) {
    const given = grant.scope.split(' ')
    if (info.scope.split(' ').some((x) => !given.includes(x))) throw new Trouble('scope')
  }
  return grant
}
