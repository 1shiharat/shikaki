// Signs, notarizes and verifies Shikaki.app. Every input or none: a partial set stops the build.
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createRequire } from 'node:module'
import { setTimeout as wait } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url)
const inputs = {
  APPLE_TEAM_ID: 'text',
  MAC_DEVELOPER_ID_P12: 'file',
  MAC_DEVELOPER_ID_P12_PASSWORD: 'text',
  APPLE_API_KEY_P8: 'file',
  APPLE_API_KEY_ID: 'text',
  APPLE_API_ISSUER: 'text'
}
const names = Object.keys(inputs)
const encoded = (name) => name + '_BASE64'
/** Names of everything secret, so that other build tools never receive it. */
export const secretNames = names.flatMap((name) => (inputs[name] === 'file' ? [name, encoded(name)] : [name]))

/** Files may be given as a path (MAC_DEVELOPER_ID_P12) or as Base64 text (MAC_DEVELOPER_ID_P12_BASE64). */
export function signingInputs(env) {
  const value = (name) => env[name]?.trim() || (inputs[name] === 'file' ? env[encoded(name)]?.trim() : '')
  const missing = names.filter((name) => !value(name))
  if (missing.length === names.length) return null
  if (missing.length)
    throw Error('Incomplete Apple signing settings. Missing: ' + missing.join(', ') + '. Set all or none.')
  if (!/^[A-Z0-9]{10}$/.test(value('APPLE_TEAM_ID'))) throw Error('APPLE_TEAM_ID must have 10 characters')
  const file = (name) => {
    const location = env[name]?.trim()
    if (location) return { path: path.resolve(location) }
    const text = env[encoded(name)].replace(/\s/g, '')
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) throw Error(encoded(name) + ' is not Base64')
    return { bytes: Buffer.from(text, 'base64') }
  }
  return {
    team: value('APPLE_TEAM_ID'),
    certificate: file('MAC_DEVELOPER_ID_P12'),
    password: env.MAC_DEVELOPER_ID_P12_PASSWORD,
    apiKey: file('APPLE_API_KEY_P8'),
    keyId: value('APPLE_API_KEY_ID'),
    issuer: value('APPLE_API_ISSUER')
  }
}

// Arguments can carry a password. Report the tool and its output, never the command line.
function run(file, args, { check = true } = {}) {
  const result = spawnSync(file, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (result.error) throw result.error
  const output = (result.stdout + result.stderr).trim()
  if (check && result.status !== 0) throw Error(path.basename(file) + ' ' + args[0] + ' failed\n' + output)
  return { ok: result.status === 0, stdout: result.stdout, output }
}
const security = (...args) => run('/usr/bin/security', args)
const codesign = (...args) => run('/usr/bin/codesign', args)

/** The app may also be asked to control other apps by scripts the user runs in its terminal. */
const permissions = {
  app: [
    'com.apple.security.cs.allow-jit',
    'com.apple.security.device.audio-input',
    // Sites in the browser may ask for these. The person and the system both have to agree.
    'com.apple.security.device.camera',
    'com.apple.security.personal-information.location',
    'com.apple.security.automation.apple-events'
  ],
  helper: ['com.apple.security.cs.allow-jit'],
  dictate: ['com.apple.security.device.audio-input'],
  tool: []
}
// Without a team identifier, macOS would refuse the frameworks and terminal module next to the app.
const unsignedLibraries = 'com.apple.security.cs.disable-library-validation'

export function entitlementsFor(app, file, team) {
  const inside = path.posix.relative(app, file)
  const kind = !inside
    ? 'app'
    : /^Contents\/Frameworks\/[^/]+ Helper[^/]*\.app$/.test(inside)
      ? 'helper'
      : inside === 'Contents/Resources/dictate'
        ? 'dictate'
        : 'tool'
  return team ? permissions[kind] : [...permissions[kind], unsignedLibraries]
}
const magics = ['feedface', 'feedfacf', 'cefaedfe', 'cffaedfe', 'cafebabe', 'bebafeca']
export function executable(file) {
  const head = Buffer.alloc(4)
  const fd = fs.openSync(file, 'r')
  try {
    fs.readSync(fd, head)
  } finally {
    fs.closeSync(fd)
  }
  return magics.includes(head.toString('hex'))
}
const executables = (app) =>
  fs
    .readdirSync(app, { recursive: true })
    .map((name) => path.join(app, name))
    .filter((file) => fs.lstatSync(file).isFile() && executable(file))

/** A keychain of our own, removed after the build. The user's keychains keep their order and contents. */
function openKeychain(signing, root) {
  const keychain = path.join(root, 'signing.keychain-db')
  const password = randomBytes(24).toString('base64url')
  const certificate = path.join(root, 'certificate.p12')
  if (signing.certificate.bytes) fs.writeFileSync(certificate, signing.certificate.bytes, { mode: 0o600 })
  security('create-keychain', '-p', password, keychain)
  security('set-keychain-settings', keychain)
  security('unlock-keychain', '-p', password, keychain)
  security(
    'import',
    signing.certificate.path ?? certificate,
    '-k',
    keychain,
    '-f',
    'pkcs12',
    '-P',
    signing.password,
    '-T',
    '/usr/bin/codesign'
  )
  security('set-key-partition-list', '-S', 'apple-tool:,apple:,codesign:', '-s', '-k', password, keychain)
  // codesign completes the certificate chain from the search list.
  const list = security('list-keychains', '-d', 'user').stdout.match(/(?<=")[^"]+(?=")/g) ?? []
  security('list-keychains', '-d', 'user', '-s', keychain, ...list.filter((entry) => entry !== keychain))
  return keychain
}
export function identityFor(output, team) {
  const found = [
    ...output.matchAll(/^\s*\d+\) ([0-9A-F]{40}) "(Developer ID Application: .+ \(([A-Z0-9]{10})\))"/gm)
  ]
  const hashes = new Set(found.filter((match) => match[3] === team).map((match) => match[1]))
  if (hashes.size !== 1)
    throw Error(
      hashes.size +
        ' usable Developer ID Application certificates for this team. Export one, with its private key and the Developer ID intermediate certificate.'
    )
  return [...hashes][0]
}

/** identity "-" makes an ad hoc signature. The hardened runtime is on in both cases, so tests see the same limits. */
async function signApp(app, { identity = '-', keychain, team, timestamp } = {}) {
  const { signAsync } = createRequire(require.resolve('app-builder-lib'))('@electron/osx-sign')
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'shikaki-entitlements-'))
  const lists = new Map()
  const list = (keys) => {
    const name = keys.join()
    if (!lists.has(name)) {
      const file = path.join(work, lists.size + '.plist')
      const entries = keys.map((key) => '<key>' + key + '</key><true/>').join('')
      fs.writeFileSync(
        file,
        '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict>' + entries + '</dict></plist>\n'
      )
      lists.set(name, file)
    }
    return lists.get(name)
  }
  try {
    await signAsync({
      app,
      identity,
      keychain,
      platform: 'darwin',
      identityValidation: false,
      preAutoEntitlements: false,
      ignore: (file) => fs.statSync(file).isFile() && !executable(file),
      optionsForFile: (file) => ({
        hardenedRuntime: true,
        timestamp,
        entitlements: list(entitlementsFor(app, file, team))
      })
    })
  } finally {
    fs.rmSync(work, { recursive: true, force: true })
  }
}

const accepted = (text) => {
  const start = text.indexOf('{')
  return start < 0 ? undefined : JSON.parse(text.slice(start, text.lastIndexOf('}') + 1))
}
/**
 * Submit once, then ask for the result. "notarytool submit --wait" loses a finished upload when a
 * single status request fails, and the first submissions of a team can take more than half an hour.
 */
export async function notarize(
  file,
  auth,
  {
    tool = (...args) => run('/usr/bin/xcrun', ['notarytool', ...args], { check: false }).output,
    pause = wait,
    limit = 90 * 60 * 1000,
    now = Date.now
  } = {}
) {
  const ask = (...args) => {
    try {
      return accepted(tool(...args, ...auth, '--output-format', 'json'))
    } catch {
      return undefined
    }
  }
  let id
  for (let attempt = 1; !id; attempt++) {
    id = ask('submit', file)?.id
    if (!id && attempt === 3) throw Error('Apple did not accept the upload after 3 attempts')
    if (!id) await pause(10000 * attempt)
  }
  console.log('Notarization submitted', id)
  const started = now()
  for (let failures = 0; ;) {
    const result = ask('info', id)
    failures = result?.status ? 0 : failures + 1
    if (result?.status === 'Accepted') return id
    if (result?.status && result.status !== 'In Progress')
      throw Error('Notarization ' + result.status + '\n' + tool('log', id, ...auth))
    if (failures === 20) throw Error('Lost contact with Apple. Submission ' + id)
    if (now() - started > limit) throw Error('Notarization has not finished. Submission ' + id)
    await pause(!failures && now() - started < 180000 ? 5000 : 30000)
  }
}
async function staple(file) {
  for (let attempt = 1; ; attempt++) {
    const result = run('/usr/bin/xcrun', ['stapler', 'staple', file], { check: false })
    if (result.ok) return
    if (attempt === 3) throw Error('Could not attach the notarization ticket\n' + result.output)
    await wait(5000 * attempt)
  }
}

/** Reads the finished app again. Pass a team to require what Gatekeeper requires on another Mac. */
export function verifyApp(app, team) {
  codesign('--verify', '--deep', '--strict', app)
  const files = [app, ...executables(app)]
  for (const file of files) {
    const { output } = codesign('-dv', '--verbose=4', file)
    const name = path.relative(path.dirname(app), file)
    assert.match(output, /flags=0x[0-9a-f]+\([^)]*\bruntime\b/, name + ' has no hardened runtime')
    if (team) {
      assert.match(output, new RegExp('^TeamIdentifier=' + team + '$', 'm'), name + ' has another signer')
      assert.match(output, /^Authority=Developer ID Application: /m, name)
      assert.match(output, /^Timestamp=/m, name + ' has no secure timestamp')
    } else assert.match(output, /^Signature=adhoc$/m, name)
  }
  if (team) {
    run('/usr/bin/xcrun', ['stapler', 'validate', app])
    assert.match(
      run('/usr/sbin/spctl', ['-a', '-t', 'exec', '-vv', app]).output,
      /source=Notarized Developer ID/
    )
  }
  return files.length
}

/** Opens the signing session. `close` always runs, also when the build fails. */
export async function signer(env = process.env) {
  const signing = signingInputs(env)
  if (!signing)
    return {
      team: undefined,
      app: (app) => signApp(app, { timestamp: 'none' }),
      image: async () => undefined,
      close: () => undefined
    }
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shikaki-signing-'))
  const close = () => {
    spawnSync('/usr/bin/security', ['delete-keychain', path.join(root, 'signing.keychain-db')], {
      stdio: 'ignore'
    })
    fs.rmSync(root, { recursive: true, force: true })
  }
  try {
    const keychain = openKeychain(signing, root)
    const identity = identityFor(
      security('find-identity', '-v', '-p', 'codesigning', keychain).stdout,
      signing.team
    )
    let key = signing.apiKey.path
    if (!key) fs.writeFileSync((key = path.join(root, 'api-key.p8')), signing.apiKey.bytes, { mode: 0o600 })
    const auth = ['--key', key, '--key-id', signing.keyId, '--issuer', signing.issuer]
    return {
      team: signing.team,
      async app(app) {
        await signApp(app, { identity, keychain, team: signing.team })
        const upload = path.join(root, 'upload.zip')
        run('/usr/bin/ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, upload])
        await notarize(upload, auth)
        fs.rmSync(upload)
        await staple(app)
      },
      async image(file) {
        codesign('--sign', identity, '--keychain', keychain, '--timestamp', '--force', file)
        await notarize(file, auth)
        await staple(file)
        run('/usr/sbin/spctl', ['-a', '-t', 'open', '--context', 'context:primary-signature', file])
      },
      close
    }
  } catch (error) {
    close()
    throw error
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode, app] = process.argv.slice(2)
  if (mode === 'check')
    console.log('macOS signature:', signingInputs(process.env) ? 'Developer ID' : 'ad hoc')
  else if (mode === 'verify')
    console.log(verifyApp(path.resolve(app), process.env.APPLE_TEAM_ID?.trim()), 'signed files')
  else throw Error('Usage: mac-signing.mjs check | verify <Shikaki.app>')
}
