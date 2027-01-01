import { z } from 'zod'
import { createPublicKey, createHash, verify } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { open, rm, stat } from 'node:fs/promises'
import { feedURL, type Channel } from '../../shared/updates'

const version = z.string().regex(/^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/)
const basic = z.object({ version, url: feedURL, notes: z.string().max(6000).optional() })
const signed = basic
  .extend({
    app: z.literal('org.shikaki.studio'),
    target: z.string().max(32),
    notes: z.string().max(6000),
    size: z
      .number()
      .int()
      .positive()
      .max(1024 ** 3),
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    starts: z.number().int().nonnegative(),
    expires: z.number().int().positive(),
    signature: z.string().regex(/^[A-Za-z0-9+/]{86}==$/)
  })
  .strict()
export type Release = z.infer<typeof signed>
export function keyFor(source: Channel) {
  const der = Buffer.from(source.publicKey, 'base64')
  const key = createPublicKey({ key: der, format: 'der', type: 'spki' })
  if (key.asymmetricKeyType !== 'ed25519' || !der.equals(key.export({ format: 'der', type: 'spki' })))
    throw Error('Key')
  return { key, fingerprint: createHash('sha256').update(der).digest('hex') }
}
export function newer(next: string, current: string) {
  const a = version.parse(next).split('.').map(Number),
    b = version.parse(current).split('.').map(Number)
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] > b[i]
  return false
}
export function readRelease(
  raw: unknown,
  url: string,
  source: Channel | undefined,
  target: string,
  now = Date.now()
) {
  const info = basic.parse(raw)
  if (new URL(info.url).origin !== new URL(feedURL.parse(url)).origin) throw Error('Origin')
  if (!source) return { info }
  const r = signed.parse(raw)
  const payload = JSON.stringify([
    r.app,
    r.target,
    r.version,
    r.url,
    r.size,
    r.sha256,
    r.notes,
    r.starts,
    r.expires
  ])
  if (
    source.url !== url ||
    r.target !== target ||
    r.expires <= now ||
    r.starts >= r.expires ||
    !verify(null, Buffer.from(payload), keyFor(source).key, Buffer.from(r.signature, 'base64'))
  )
    throw Error('Signature')
  return { info, release: r }
}
/**
 * Release hosts hand files over to a storage host. Only a source with a publisher key may do that:
 * its signature covers what arrives, wherever it came from. Every step has to stay on HTTPS.
 */
export async function get(url: string, abort: AbortSignal, timeout: number, redirects: boolean) {
  const signal = AbortSignal.any([abort, AbortSignal.timeout(timeout)])
  let next = feedURL.parse(url)
  for (let step = 0; step < 4; step++) {
    const res = await fetch(next, {
      redirect: redirects ? 'manual' : 'error',
      credentials: 'omit',
      cache: 'no-store',
      signal
    })
    if (res.status === 200 && res.body) return res.body
    const location = res.headers.get('location')
    await res.body?.cancel()
    if (!redirects || ![301, 302, 303, 307, 308].includes(res.status) || !location) throw Error('Response')
    const target = new URL(location, next)
    if (target.protocol !== 'https:' || target.username || target.password) throw Error('Redirect')
    next = target.href
  }
  throw Error('Redirect')
}
export async function manifest(url: string, abort: AbortSignal, redirects: boolean) {
  const body = await get(url, abort, 10000, redirects)
  const chunks: Uint8Array[] = []
  let length = 0
  for await (const chunk of body) {
    length += chunk.byteLength
    if (length > 65536) throw Error('Manifest size')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString()
}
export async function checkedFile(file: string, r: Release) {
  try {
    if ((await stat(file)).size !== r.size) return false
    const hash = createHash('sha256')
    for await (const part of createReadStream(file)) hash.update(part)
    return hash.digest('hex') === r.sha256
  } catch {
    return false
  }
}
export async function transfer(file: string, r: Release, signal: AbortSignal, progress: (n: number) => void) {
  const body = await get(r.url, signal, 15 * 60 * 1000, true)
  const out = await open(file, 'wx', 0o600)
  let size = 0
  try {
    for await (const part of body) {
      signal.throwIfAborted()
      size += part.byteLength
      if (size > r.size) throw Error('Length')
      await out.writeFile(part)
      progress(size)
    }
    await out.sync()
  } finally {
    await out.close()
  }
  if (!(await checkedFile(file, r))) {
    await rm(file, { force: true })
    throw Error('Integrity')
  }
}
