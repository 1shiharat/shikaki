import { isIP } from 'node:net'
import { createHash } from 'node:crypto'

export type Limits = {
  anonymous?: number
  device?: number
  logins?: number
  totalLogins?: number
  peers?: number
  trustedProxies?: string[]
}

function canonical(ip: string) {
  if (isIP(ip) === 4) return ip
  if (isIP(ip) !== 6 || ip.includes('%')) return ''
  const address = new URL('http://[' + ip + ']').hostname.slice(1, -1)
  const [a, b] = address.split('::')
  const head = a ? a.split(':') : [],
    tail = b ? b.split(':') : []
  const parts = [...head, ...Array(8 - head.length - tail.length).fill('0'), ...tail] as string[]
  if (parts.slice(0, 6).join(':') === '0:0:0:0:0:ffff')
    return parts
      .slice(6)
      .flatMap((n) => [parseInt(n, 16) >> 8, parseInt(n, 16) & 255])
      .join('.')
  return parts.join(':')
}

export function peerKey(address: string, forwarded: string, trusted: string[]) {
  let ip = canonical(address)
  const proxies = new Set(trusted.map(canonical).filter(Boolean))
  for (const hop of forwarded.split(',').reverse()) {
    if (!proxies.has(ip)) break
    const next = canonical(hop.trim())
    if (!next) break
    ip = next
  }
  return ip.split(':').slice(0, 4).join(':') || 'unknown'
}

function limit(n: unknown, fallback: number) {
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 1 && n <= 1000000 ? n : fallback
}

export function loginPeer(address: string, forwarded: string, config: Limits = {}) {
  const trusted = Array.isArray(config.trustedProxies)
    ? config.trustedProxies.filter((x) => typeof x === 'string')
    : []
  return peerKey(address, forwarded, trusted)
}

export function requestLimit(config: Limits = {}, identify?: (key: string) => Promise<string | null>) {
  const peers = new Map<string, { requests: number; logins: number }>()
  const devices = new Map<string, number>()
  const capacity = Math.min(limit(config.peers, 4096), 16384)
  const confirmed = new Map<string, string>()
  let until = 0,
    logins = 0
  function bound<T>(map: Map<string, T>, max: number) {
    if (map.size >= max) map.delete(map.keys().next().value!)
  }
  return async (address: string, forwarded: string, login: boolean, device?: unknown) => {
    const now = Date.now()
    if (now >= until) {
      peers.clear()
      devices.clear()
      confirmed.clear()
      until = now + 60000
      logins = 0
    }
    const digest =
      identify && typeof device === 'string' && /^[\w-]{32,150}$/.test(device)
        ? createHash('sha256').update(device).digest('hex')
        : undefined
    const chargeDevice = (id: string) => {
      if (!devices.has(id)) bound(devices, 16384)
      const used = devices.get(id) ?? 0
      if (used >= limit(config.device, 600)) return false
      devices.set(id, used + 1)
      return true
    }
    // A cached identity chooses a bucket only. Authorization still runs on every RPC.
    const known = digest && confirmed.get(digest)
    if (known) return chargeDevice(known)
    const key = loginPeer(address, forwarded, config)
    if (!peers.has(key)) bound(peers, capacity)
    const entry = peers.get(key) ?? { requests: 0, logins: 0 }
    if (entry.requests >= limit(config.anonymous, 600)) return false
    if (login && (entry.logins >= limit(config.logins, 120) || logins >= limit(config.totalLogins, 12000)))
      return false
    if (login) {
      entry.logins++
      logins++
    }
    // Reserve synchronously, before the first await. Only verified clients get a refund.
    entry.requests++
    peers.set(key, entry)
    if (digest && identify && typeof device === 'string') {
      const id = await identify(device)
      if (id) {
        entry.requests--
        if (!confirmed.has(digest)) bound(confirmed, 16384)
        confirmed.set(digest, id)
        return chargeDevice(id)
      }
    }
    return true
  }
}
