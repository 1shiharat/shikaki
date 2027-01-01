export const engines = ['google', 'duckduckgo', 'bing'] as const
export type Engine = (typeof engines)[number]

const MAX_URL_LENGTH = 8192

const searchBase: Record<Engine, string> = {
  google: 'https://www.google.com/search?q=',
  duckduckgo: 'https://duckduckgo.com/?q=',
  bing: 'https://www.bing.com/search?q='
}

const fileLabels = new Set([
  'js',
  'ts',
  'tsx',
  'jsx',
  'py',
  'md',
  'json',
  'css',
  'html',
  'txt',
  'yml',
  'yaml',
  'toml',
  'lock'
])

const nonHttpSchemes = new Set([
  'about',
  'blob',
  'chrome',
  'data',
  'devtools',
  'file',
  'ftp',
  'javascript',
  'mailto',
  'tel',
  'vbscript',
  'view-source',
  'ws',
  'wss'
])

const insideSuffixes = ['.localhost', '.local', '.internal', '.home.arpa', '.lan']

function search(words: string, engine: Engine): string {
  return new URL(searchBase[engine] + encodeURIComponent(words)).href
}

function parseIpv4(host: string): [number, number, number, number] | null {
  const parts = host.split('.')
  if (parts.length !== 4) return null
  const octets: number[] = []
  for (const part of parts) {
    if (!/^(?:0|[1-9][0-9]{0,2})$/.test(part)) return null
    const value = Number(part)
    if (value > 255) return null
    octets.push(value)
  }
  return [octets[0], octets[1], octets[2], octets[3]]
}

function parseIpv6(raw: string): number[] | null {
  const host = raw.startsWith('[') && raw.endsWith(']') ? raw.slice(1, -1) : raw
  if (!host || host.includes('[') || host.includes(']')) return null
  const halves = host.toLowerCase().split('::')
  if (halves.length > 2) return null

  const parseSide = (side: string, allowIpv4Tail: boolean): number[] | null => {
    if (!side) return []
    const tokens = side.split(':')
    const groups: number[] = []
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]
      if (allowIpv4Tail && i === tokens.length - 1 && token.includes('.')) {
        const ipv4 = parseIpv4(token)
        if (!ipv4) return null
        groups.push((ipv4[0] << 8) | ipv4[1], (ipv4[2] << 8) | ipv4[3])
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(token)) return null
        groups.push(parseInt(token, 16))
      }
    }
    return groups
  }

  const left = parseSide(halves[0], halves.length === 1)
  if (!left) return null
  if (halves.length === 1) return left.length === 8 ? left : null
  const right = parseSide(halves[1], true)
  if (!right) return null
  const missing = 8 - (left.length + right.length)
  if (missing < 1) return null
  return [...left, ...Array<number>(missing).fill(0), ...right]
}

function mappedIpv4(groups: number[]): [number, number, number, number] | null {
  if (
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff
  ) {
    return [groups[6] >> 8, groups[6] & 0xff, groups[7] >> 8, groups[7] & 0xff]
  }
  return null
}

function isLocalIpv4(ip: [number, number, number, number]): boolean {
  return ip[0] === 127 || (ip[0] === 0 && ip[1] === 0 && ip[2] === 0 && ip[3] === 0)
}

function isInsideIpv4(ip: [number, number, number, number]): boolean {
  const [a, b] = ip
  if (a === 127 || a === 0 || a === 10) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 169 && b === 254) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  return false
}

function isLocalIpv6(groups: number[]): boolean {
  if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return true
  const mapped = mappedIpv4(groups)
  return mapped ? isLocalIpv4(mapped) : false
}

function isInsideIpv6(groups: number[]): boolean {
  if (groups.every((g) => g === 0)) return true
  if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return true
  if ((groups[0] & 0xffc0) === 0xfe80) return true
  if ((groups[0] & 0xfe00) === 0xfc00) return true
  const mapped = mappedIpv4(groups)
  return mapped ? isInsideIpv4(mapped) : false
}

function stripTrailingDot(host: string): string {
  return host.endsWith('.') ? host.slice(0, -1) : host
}

function normalizeIpv4Host(host: string): [number, number, number, number] | null {
  const direct = parseIpv4(host)
  if (direct) return direct
  // Catch alternate numeric IPv4 notations (hex, octal, shorthand) via WHATWG URL.
  if (!/^[0-9a-fx.]+$/i.test(host)) return null
  try {
    return parseIpv4(new URL('http://' + host).hostname)
  } catch {
    return null
  }
}

/** http or https, at most 8192 characters, a host, no user name or password in it. */
export function openable(url: string): boolean {
  if (!url || url.length > MAX_URL_LENGTH) return false
  try {
    const parsed = new URL(url)
    return (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.hostname.length > 0 &&
      parsed.username === '' &&
      parsed.password === ''
    )
  } catch {
    return false
  }
}

/** This computer: 127.0.0.0/8, localhost, *.localhost, [::1], 0.0.0.0. */
export function local(url: string): boolean {
  if (!openable(url)) return false
  const host = new URL(url).hostname.toLowerCase()
  if (host.startsWith('[')) {
    const ipv6 = parseIpv6(host)
    return ipv6 ? isLocalIpv6(ipv6) : false
  }
  const clean = stripTrailingDot(host)
  if (clean === 'localhost' || clean.endsWith('.localhost')) return true
  const ipv4 = parseIpv4(clean)
  return ipv4 ? isLocalIpv4(ipv4) : false
}

/**
 * A host only reachable from here: this computer, private, link-local, carrier-grade and unique-local ranges,
 * also when IPv6 wraps them, the names that belong to them, and names without a dot.
 */
export function inside(host: string): boolean {
  if (!host || /\s/.test(host)) return false
  const lower = host.toLowerCase()
  if (lower.startsWith('[') || lower.includes(':')) {
    const ipv6 = parseIpv6(lower)
    return ipv6 ? isInsideIpv6(ipv6) : false
  }
  const clean = stripTrailingDot(lower)
  if (!clean) return false
  const ipv4 = normalizeIpv4Host(clean)
  if (ipv4) return isInsideIpv4(ipv4)
  if (!clean.includes('.')) return true
  if (clean === 'home.arpa') return true
  return insideSuffixes.some((suffix) => clean.endsWith(suffix))
}

/** The host as people know it: without "www.", with the port when there is one, '' for anything not openable. */
export function siteName(url: string): string {
  if (!openable(url)) return ''
  const parsed = new URL(url)
  const raw = parsed.hostname
  const host = raw.startsWith('www.') && raw.indexOf('.', 4) !== -1 ? raw.slice(4) : raw
  return parsed.port ? `${host}:${parsed.port}` : host
}

function validPort(port: string): boolean {
  if (!/^[1-9][0-9]{0,4}$/.test(port)) return false
  const value = Number(port)
  return value >= 1 && value <= 65535
}

function hostLooking(text: string): string | null {
  if (/\s/.test(text)) return null
  const cut = text.search(/[/?#]/)
  const authority = cut === -1 ? text : text.slice(0, cut)
  if (!authority || authority.includes('@') || authority.includes('\\')) return null

  let rawHost = authority
  if (authority.startsWith('[')) {
    const match = /^(\[[^\]]+\])(?::([0-9]+))?$/.exec(authority)
    if (!match) return null
    if (match[2] !== undefined && !validPort(match[2])) return null
    if (!parseIpv6(match[1])) return null
    rawHost = match[1]
  } else {
    const colon = authority.indexOf(':')
    if (colon !== -1) {
      if (authority.indexOf(':', colon + 1) !== -1) return null
      const port = authority.slice(colon + 1)
      if (!validPort(port)) return null
      rawHost = authority.slice(0, colon)
      if (!rawHost || nonHttpSchemes.has(rawHost.toLowerCase())) return null
    }

    const bare = stripTrailingDot(rawHost)
    if (!bare || bare.startsWith('.') || bare.includes('..')) return null

    if (bare.toLowerCase() !== 'localhost' && !parseIpv4(bare)) {
      if (!bare.includes('.')) return null
      const labels = bare.split('.')
      if (labels.some((label) => !label || label.startsWith('-') || label.endsWith('-'))) return null
      let parsedHost: string
      try {
        parsedHost = stripTrailingDot(new URL('https://' + rawHost).hostname.toLowerCase())
      } catch {
        return null
      }
      const parsedLabels = parsedHost.split('.')
      const tld = parsedLabels[parsedLabels.length - 1]
      if (!tld || fileLabels.has(tld)) return null
      if (!/^(?:[a-z]{2,}|xn--[a-z0-9]+)$/.test(tld)) return null
    }
  }

  let normalizedHost: string
  try {
    normalizedHost = new URL('http://' + rawHost).hostname
  } catch {
    return null
  }
  const scheme = inside(normalizedHost) ? 'http' : 'https'
  const candidate = `${scheme}://${text}`
  return openable(candidate) ? new URL(candidate).href : null
}

/** Where the search services propose what somebody might be looking for. All of them answer in the same form. */
export const ideasFrom = (engine: Engine, words: string) =>
  ({
    google: 'https://www.google.com/complete/search?client=firefox&q=',
    duckduckgo: 'https://duckduckgo.com/ac/?type=list&q=',
    bing: 'https://api.bing.com/osjson.aspx?query='
  })[engine] + encodeURIComponent(words)
/** Whether typed text is words to look for and no address. */
export const isSearch = (text: string) => destination(text, 'google').startsWith(searchBase.google)

/** What typed text opens: an address, or a search for the words. Empty text opens nothing. */
export function destination(text: string, engine: Engine): string {
  const trimmed = text.trim()
  if (!trimmed) return ''

  const portMatch = /^([1-9][0-9]{1,4})(\/\S*)?$/.exec(trimmed)
  if (portMatch) {
    const port = Number(portMatch[1])
    if (port >= 1 && port <= 65535) {
      const candidate = `http://127.0.0.1:${port}${portMatch[2] ?? ''}`
      if (openable(candidate)) return new URL(candidate).href
    }
    return search(trimmed, engine)
  }

  if (/^https?:/i.test(trimmed)) {
    return openable(trimmed) ? new URL(trimmed).href : search(trimmed, engine)
  }

  const hostUrl = hostLooking(trimmed)
  if (hostUrl) return hostUrl

  return search(trimmed, engine)
}
