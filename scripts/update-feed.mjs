// Offline release tool. Accept an existing Ed25519 signing key outside the checkout.
import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { createReadStream, readFileSync, statSync, realpathSync } from 'node:fs'
import { relative, isAbsolute, sep } from 'node:path'
import assert from 'node:assert/strict'
const [mode, url, target, file, notesFile, start, end] = process.argv.slice(2)
const path = realpathSync(process.env.SHIKAKI_SIGNING_KEY || '')
const location = relative(realpathSync('.'), path)
assert.ok(
  location.startsWith('..' + sep) || isAbsolute(location),
  'Keep the private key outside the repository'
)
const key = createPrivateKey(readFileSync(path))
assert.equal(key.asymmetricKeyType, 'ed25519')
const u = new URL(url)
assert.ok(u.protocol === 'https:' && !u.username && !u.password && !u.hash && !u.search && url.length <= 2000)
const write = (data) => process.stdout.write(JSON.stringify(data, null, 2) + '\n')
if (mode === 'channel') {
  write({ url, publicKey: createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64') })
} else {
  assert.equal(mode, 'release')
  assert.match(target, /^(darwin|win32|linux)-(arm64|x64)$/)
  const app = 'org.shikaki.studio'
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
  const size = statSync(file).size
  const notes = readFileSync(notesFile, 'utf8').trim()
  const starts = Date.parse(start),
    expires = Date.parse(end)
  assert.ok(
    notes.length <= 6000 &&
      size > 0 &&
      size <= 1024 ** 3 &&
      starts >= 0 &&
      starts < expires &&
      expires > Date.now()
  )
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  const sha256 = hash.digest('hex')
  const payload = JSON.stringify([app, target, version, url, size, sha256, notes, starts, expires])
  const signature = sign(null, Buffer.from(payload), key).toString('base64')
  write({ app, target, version, url, size, sha256, notes, starts, expires, signature })
}
