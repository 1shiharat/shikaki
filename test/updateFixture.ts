import { generateKeyPairSync, sign, createHash } from 'node:crypto'
import type { Release } from '../main/updates/feed'
export function fixture(overrides: Partial<Release> = {}) {
  const bytes = 'mock update'
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const source = {
    url: 'https://example.org/channel',
    publicKey: publicKey.export({ format: 'der', type: 'spki' }).toString('base64')
  }
  const r = {
    app: 'org.shikaki.studio' as const,
    target: process.platform + '-' + process.arch,
    version: '8.0.0',
    url: 'https://example.org/package',
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    notes: 'Improved offline search and terminal reconnection.',
    starts: 0,
    expires: Date.now() + 86400000,
    ...overrides
  }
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
  return {
    source,
    release: { ...r, signature: sign(null, Buffer.from(payload), privateKey).toString('base64') },
    bytes
  }
}
