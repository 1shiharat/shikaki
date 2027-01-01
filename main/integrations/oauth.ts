import { createServer } from 'node:http'
import { randomBytes, createHash } from 'node:crypto'
import { endpoint } from '../agents/api'
import {
  desktopCallback,
  port,
  registration,
  type Connection,
  type Grant
} from '../../shared/integrations/catalog'
import { z } from 'zod'
const token = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().optional(),
  expires_in: z.number().optional(),
  scope: z.string().optional()
})

export async function exchange(c: Connection, g: Grant, params: Record<string, string>) {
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
    signal: AbortSignal.timeout(10000)
  })
  if (!response.ok) throw Error('Authorization')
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

export async function authorize(c: Connection, g: Grant, launch: (url: string) => Promise<unknown>) {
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
  if (['drive', 'gmail', 'calendar'].includes(c.service)) url.searchParams.set('access_type', 'offline')
  const code = await new Promise<string>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer)
      server.close()
      server.closeAllConnections()
    }
    const fail = () => {
      reject(Error('Authorization'))
      stop()
    }
    const timer = setTimeout(fail, 120000)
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
        res.writeHead(400).end('Shikaki', fail)
        return
      }
      res.setHeader('Cache-Control', 'no-store')
      res.end('Shikaki', () => {
        resolve(code)
        stop()
      })
    })
    server.on('error', fail)
    server.listen(port, '127.0.0.1', () => {
      launch(url.href).catch(fail)
    })
  })
  return exchange(c, g, {
    code,
    code_verifier: verifier,
    redirect_uri: callback,
    grant_type: 'authorization_code'
  })
}
