import { networkInterfaces } from 'node:os'
import { createServer, type Server } from 'node:https'
import { randomBytes, randomUUID, X509Certificate } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import type { Payload } from '../../shared/ipc'
import { nothing, Refused, type Desk, type Holds } from './desk'
type Address = { address: string; netmask: string }
export function inSubnet(ip: string, addr: Address) {
  const bytes = (s: string) => s.split('.').map(Number)
  if (!/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|127\.)/.test(ip)) return false
  return bytes(addr.netmask).every((mask, i) => (bytes(ip)[i] & mask) === (bytes(addr.address)[i] & mask))
}
const local = () =>
  Object.values(networkInterfaces())
    .flatMap((v) => v ?? [])
    .filter(
      ({ family, internal, address, netmask }) =>
        family === 'IPv4' &&
        !internal &&
        !address.startsWith('127.') &&
        inSubnet(address, { address, netmask })
    )
const secret = () => randomBytes(32).toString('base64url')
export function identity(address: string) {
  const forge = require('node-forge'),
    pki = forge.pki,
    keys = pki.rsa.generateKeyPair(2048),
    cert = pki.createCertificate()
  cert.publicKey = keys.publicKey
  cert.serialNumber = '01' + randomBytes(15).toString('hex')
  cert.validity.notBefore = new Date(Date.now() - 60000)
  // It lives in memory and goes with the connection, which may stay on for days.
  cert.validity.notAfter = new Date(Date.now() + 30 * 86400000)
  cert.setSubject([{ name: 'commonName', value: address }])
  cert.setIssuer(cert.subject.attributes)
  cert.setExtensions([{ name: 'subjectAltName', altNames: [{ type: 7, ip: address }] }])
  cert.sign(keys.privateKey, forge.md.sha256.create())
  return { cert: pki.certificateToPem(cert), key: pki.privateKeyToPem(keys.privateKey) }
}
type Client = {
  id: string
  address: string
  name: string
  seen: number
  holds: Holds
  leave: AbortController
}
/** What the person would call the device. */
export function deviceName(agent = '') {
  const known = [/iPhone/, /iPad/, /Android/, /Windows/, /Macintosh/, /Linux/]
  const name = known.map((x) => x.exec(agent)?.[0]).find(Boolean)
  return name === 'Macintosh' ? 'Mac' : (name ?? '')
}
const pages = {
  '/': { file: 'mobile.html', type: 'text/html' },
  '/mobile.js': { file: 'mobile.js', type: 'application/javascript' },
  '/mobile.css': { file: 'mobile.css', type: 'text/css' }
}
export function lan(desk: Desk, addresses: () => Address[] = local) {
  const clients = new Map<string, Client>()
  let pair = '',
    expires = 0,
    endpoint = '',
    fingerprint = '',
    server: Server | undefined
  /** Tabs that were closed never say so. The one unseen for the longest time makes room. */
  function makeRoom() {
    if (clients.size < 12) return true
    const [token, client] = [...clients].sort((a, b) => a[1].seen - b[1].seen)[0]
    if (Date.now() - client.seen < 600000) return false
    return clients.delete(token)
  }
  function stop() {
    server?.close()
    server?.closeAllConnections()
    server = undefined
    for (const client of clients.values()) client.leave.abort()
    clients.clear()
    pair = endpoint = fingerprint = ''
    expires = 0
  }
  async function start(host: string) {
    const addr = addresses().find((a) => a.address === host)
    if (!addr || server) throw Error('LAN')
    const credentials = identity(host)
    const files = new Map(
      await Promise.all(
        Object.entries(pages).map(
          async ([url, { file, type }]) =>
            [url, { type, body: gzipSync(await readFile(join(__dirname, '../..', file))) }] as const
        )
      )
    )
    if (server) throw Error('LAN')
    fingerprint = new X509Certificate(credentials.cert).fingerprint256
    const listener = createServer(
      { ...credentials, minVersion: 'TLSv1.2', requestTimeout: 10000 },
      async (req, res) => {
        res.setHeader('Cache-Control', 'no-store')
        res.setHeader(
          'Content-Security-Policy',
          "default-src 'none'; frame-ancestors 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'"
        )
        res.setHeader('Referrer-Policy', 'no-referrer')
        res.setHeader('X-Content-Type-Options', 'nosniff')
        const json = (data: unknown) => {
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(data))
        }
        const refuse = (status = 403) => {
          res.statusCode = status
          res.end()
        }
        const ip = req.socket.remoteAddress || ''
        try {
          if (listener !== server || !inSubnet(ip, addr) || req.headers.host !== endpoint) return refuse()
          const page = req.method === 'GET' ? files.get(req.url ?? '') : undefined
          if (page) {
            res.setHeader('Content-Type', page.type + '; charset=utf-8')
            res.setHeader('Content-Encoding', 'gzip')
            return res.end(page.body)
          }
          if (
            req.method !== 'POST' ||
            req.headers.origin !== 'https://' + endpoint ||
            req.headers['content-type'] !== 'application/json'
          )
            return refuse()
          let text = ''
          req.setEncoding('utf8')
          for await (const chunk of req) {
            text += chunk
            if (text.length > 65536) return refuse()
          }
          const body = JSON.parse(text)
          if (listener !== server) return refuse()
          if (req.url === '/pair') {
            if (!pair || pair !== body.code || Date.now() > expires || !makeRoom()) return refuse()
            pair = ''
            const token = secret()
            clients.set(token, {
              id: randomUUID(),
              address: ip,
              name: deviceName(req.headers['user-agent']),
              seen: Date.now(),
              holds: nothing(),
              leave: new AbortController()
            })
            return json({ token })
          }
          const token = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1]
          const client = token ? clients.get(token) : undefined
          // The phone knows by this that it has to be paired again.
          if (!client) return refuse(401)
          client.seen = Date.now()
          const gone = new AbortController()
          res.on('close', () => gone.abort())
          const value = await desk
            .act(
              client.holds,
              (req.url ?? '').slice(1),
              body,
              AbortSignal.any([gone.signal, client.leave.signal])
            )
            .catch((e: unknown) => {
              if (e instanceof Refused) {
                res.statusCode = 409
                return { error: e.code }
              }
              if (!client.leave.signal.aborted) throw e
            })
          // It may have been turned away while its request waited.
          if (listener !== server || clients.get(token!) !== client) return refuse(401)
          return json(value)
        } catch {
          return refuse(500)
        }
      }
    )
    server = listener
    // Each phone keeps one request waiting and needs others beside it.
    listener.maxConnections = 48
    listener.on('error', () => {
      if (server === listener) stop()
    })
    await new Promise<void>((ok, no) => {
      listener.once('error', no)
      listener.listen(0, host, ok)
    })
    endpoint = host + ':' + (listener.address() as import('node:net').AddressInfo).port
  }
  async function manage(p: Payload<'mobile'>) {
    if (p.mode === 'off') stop()
    if (p.mode === 'on') await start(p.value || '')
    if (p.mode === 'revoke') {
      for (const [k, v] of clients)
        if (v.id === p.value) {
          clients.delete(k)
          v.leave.abort()
        }
    }
    if ((p.mode === 'pair' || p.mode === 'on') && server) {
      pair = secret()
      expires = Date.now() + 90000
    }
    const url = pair && expires > Date.now() ? 'https://' + endpoint + '/#' + pair : ''
    return {
      hosts: addresses().map((a) => a.address),
      endpoint,
      fingerprint,
      url,
      devices: [...clients.values()].map(({ id, address, name, seen }) => ({ id, address, name, seen }))
    }
  }
  return { stop, manage }
}
