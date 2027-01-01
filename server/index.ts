import * as http from 'node:http'
import { portable, Rejection } from './portable/driver'
type Service = {
  limits?: Limits
  identify?: (device: string) => Promise<string | null>
  request(
    action: string,
    p: Record<string, unknown>
  ): Promise<{
    rows?: unknown
    spent?: number
    version: number
    state?: string
    location?: string
    code?: string
    confirmation?: string
    destination?: string
    html?: string
  }>
  migrate(): Promise<void>
}
import { requestLimit, loginPeer, type Limits } from './limits'
function gateway(db: Service, bootstrap: string | undefined) {
  const admit = requestLimit(db.limits, db.identify)
  return http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    let counted = false
    let login = false
    const peer = req.socket.remoteAddress || ''
    const forwarded = req.headers['x-forwarded-for']?.toString() || ''
    const allowed = async (device?: unknown) => {
      counted = true
      const ok = await admit(peer, forwarded, login, device)
      if (!ok) res.writeHead(429, { 'Retry-After': '60' }).end()
      return ok
    }
    try {
      const address = new URL(req.url || '/', 'https://localhost')
      login = ['/login', '/signin', '/signed-in'].includes(address.pathname)
      if (
        !(req.method === 'POST' && req.url === '/rpc') &&
        !(req.method === 'GET' && req.url === '/v1/usage') &&
        !(await allowed())
      )
        return
      const review = req.method === 'POST' && ['/oauth', '/callback'].includes(address.pathname)
      if (
        review ||
        (req.method === 'GET' &&
          ['/login', '/oauth', '/callback', '/signin', '/signed-in'].includes(address.pathname))
      ) {
        if (login && new Set(address.searchParams.keys()).size !== address.searchParams.size)
          throw new Rejection()
        if (address.searchParams.has('error')) throw new Rejection()
        let confirmation = {}
        if (review) {
          if (!req.headers['content-type']?.startsWith('application/x-www-form-urlencoded'))
            throw new Rejection()
          let body = ''
          for await (const chunk of req) {
            body += chunk
            if (body.length > 128) throw new Rejection()
          }
          if (!/^confirm=[a-f0-9]{64}$/.test(body)) throw new Rejection()
          confirmation = {
            confirm: body.slice(8),
            confirmation: req.headers.cookie?.match(/(?:^|; )__Host-confirm=([a-f0-9]{64})/)?.[1]
          }
        }
        const result = await db.request('loginCallback', {
          route: address.pathname.slice(1),
          state: address.searchParams.get('state'),
          code: address.searchParams.get('code'),
          cookie: req.headers.cookie?.match(/(?:^|; )__Host-flow=([a-f0-9]+)/)?.[1],
          ...confirmation
        })
        res.setHeader('Referrer-Policy', 'no-referrer')
        if (result.location && result.state) {
          res.setHeader(
            'Set-Cookie',
            '__Host-flow=' + result.state + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=300'
          )
          res.writeHead(302, { Location: result.location }).end()
        } else if (result.html && result.destination) {
          if (result.confirmation)
            res.setHeader(
              'Set-Cookie',
              '__Host-confirm=' + result.confirmation + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=60'
            )
          res.setHeader(
            'Content-Security-Policy',
            "default-src 'none'; base-uri 'none'; form-action " +
              result.destination +
              "; frame-ancestors 'none'"
          )
          res.setHeader('Content-Type', 'text/html; charset=utf-8')
          res.end(result.html)
        } else {
          if (!result.code) throw new Rejection()
          res.setHeader('Content-Type', 'text/plain; charset=utf-8')
          res.end('Shikaki · この番号を他の人に送らない / Never share this number · ' + result.code)
        }
        return
      }
      if (req.method === 'GET' && req.url === '/v1/usage') {
        const device = req.headers.authorization?.match(/^Bearer ([\w-]{32,150})$/)?.[1]
        if (!(await allowed(device))) return
        if (!device) throw new Rejection()
        const { rows, spent, version } = await db.request('report', { device })
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ rows, spent, version }))
        return
      }
      if (
        req.method !== 'POST' ||
        req.url !== '/rpc' ||
        !req.headers['content-type']?.startsWith('application/json')
      )
        throw new Rejection()
      let raw = ''
      req.setEncoding('utf8')
      for await (const part of req) {
        raw += part
        if (raw.length > 4000000) throw new Rejection()
      }
      let input
      try {
        input = JSON.parse(raw)
      } catch {
        throw new Rejection(400)
      }
      if (!input || !input.p || typeof input.p !== 'object') throw new Rejection(400)
      const { action, p } = input
      login = action === 'startLogin'
      if (typeof action !== 'string' || ['loginCallback', 'quotaIdentity'].includes(action))
        throw new Rejection()
      if (
        !(await allowed(
          ['register', 'migrate', 'startLogin', 'loginInfo', 'exchangeLogin'].includes(action)
            ? undefined
            : p?.device
        ))
      )
        return
      if (
        ((action === 'register' && !p.invite) || action === 'migrate') &&
        (!bootstrap || p.bootstrap !== bootstrap)
      )
        throw new Rejection()
      if (login) p.loginPeer = loginPeer(peer, forwarded, db.limits)
      if (action === 'migrate') await db.migrate()
      const response = await db.request(action === 'migrate' ? 'check' : action, p)
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(response))
    } catch (error) {
      if (!counted && !(await allowed())) return
      if (Rejection.matches(error)) {
        if (error.status === 429) res.setHeader('Retry-After', '60')
        res.writeHead(error.status).end('Denied')
      } else res.writeHead(503, { 'Retry-After': '5' }).end('Unavailable')
    }
  })
}
export { gateway }
if (require.main === module) {
  const config = process.env.SHIKAKI_CONFIG
  if (!config) throw Error('Set SHIKAKI_CONFIG to a private connection file')
  const db: Service = portable(config)
  db.migrate().then(() =>
    gateway(db, process.env.SHIKAKI_BOOTSTRAP).listen(
      Number(process.env.PORT || 8787),
      process.env.SHIKAKI_BIND || '127.0.0.1'
    )
  )
}
