import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { unwrapped, executable, launchAgent, stopAgent } from '../system/launch'

const VERSION_TIMEOUT_MS = 15000
const FETCH_TIMEOUT_MS = 10000
const FETCH_MAX_BYTES = 1024 * 1024
const UPDATE_TIMEOUT_MS = 10 * 60 * 1000
const MAX_OUTPUT_CHARS = 4000
const MAX_REDIRECTS = 5

const PACKAGES: Record<'claude' | 'codex', string> = {
  claude: '@anthropic-ai/claude-code',
  codex: '@openai/codex'
}

const SEMVER_EXACT_RE =
  /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/
const SEMVER_FIND_RE =
  /(?<![0-9A-Za-z.-])v?((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?![0-9A-Za-z.-])/
const BREW_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9@._+-]{0,127}$/

const knownLatest = new Map<'claude' | 'codex', string>()

export type Installed = {
  provider: string
  version: string
  latest?: string
  behind: boolean
  way?: 'self' | 'npm' | 'brew'
  words?: string
}

type ParsedSemver = { major: number; minor: number; patch: number; pre: string[] }

function parseSemver(raw: string): ParsedSemver | null {
  const match = SEMVER_EXACT_RE.exec(raw.trim())
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    pre: match[4] ? match[4].split('.') : []
  }
}

export function newer(a: string, b: string): boolean {
  const pa = parseSemver(a)
  const pb = parseSemver(b)
  if (!pa || !pb) return false
  if (pa.major !== pb.major) return pa.major > pb.major
  if (pa.minor !== pb.minor) return pa.minor > pb.minor
  if (pa.patch !== pb.patch) return pa.patch > pb.patch
  if (pa.pre.length === 0 && pb.pre.length === 0) return false
  if (pa.pre.length === 0) return true
  if (pb.pre.length === 0) return false
  const len = Math.min(pa.pre.length, pb.pre.length)
  for (let i = 0; i < len; i++) {
    const x = pa.pre[i]
    const y = pb.pre[i]
    if (x === y) continue
    const xNum = /^(?:0|[1-9]\d*)$/.test(x)
    const yNum = /^(?:0|[1-9]\d*)$/.test(y)
    if (xNum && yNum) return BigInt(x) > BigInt(y)
    if (xNum) return false
    if (yNum) return true
    return x > y
  }
  return pa.pre.length > pb.pre.length
}

function isExecutableFile(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK)
    return fs.statSync(file).isFile()
  } catch {
    return false
  }
}

function findInDir(dir: string, name: string): string | undefined {
  const suffixes = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', '.ps1'] : ['']
  for (const suffix of suffixes) {
    const candidate = path.join(dir, name + suffix)
    if (isExecutableFile(candidate)) return candidate
  }
  return undefined
}

type InstallWay =
  | { way: 'brew'; words: string; bin: string | undefined; args: string[] }
  | { way: 'npm'; words: string; bin: string; args: string[] }
  | { way: 'self'; words: string; bin: string; args: string[] }
  | { way: undefined; words: undefined }

function detectWay(provider: 'claude' | 'codex', program: string): InstallWay {
  let resolved = program
  try {
    // On Windows npm puts a wrapper beside the packages instead of a link into them.
    const inner = process.platform === 'win32' ? unwrapped(program) : undefined
    resolved = fs.realpathSync(inner ? (inner.args.at(-1) ?? inner.file) : program)
  } catch {
    resolved = program
  }
  const normalized = resolved.replaceAll('\\', '/')

  // Check Homebrew before node_modules because Homebrew formulas can wrap node_modules inside Cellar.
  const brewMatch = /^(.*?)\/(Cellar|Caskroom)\/([^/]+)(?:\/|$)/.exec(normalized)
  if (brewMatch && BREW_NAME_RE.test(brewMatch[3])) {
    const formula = brewMatch[3]
    const brewPrefix = brewMatch[1]
    const bin =
      (brewPrefix ? findInDir(path.join(brewPrefix, 'bin'), 'brew') : undefined) ?? executable('brew')
    return { way: 'brew', words: `brew upgrade ${formula}`, bin, args: ['upgrade', formula] }
  }

  const nmIndex = normalized.indexOf('/node_modules/')
  if (nmIndex >= 0) {
    const beforeNm = normalized.slice(0, nmIndex)
    const prefix = path.normalize(beforeNm.endsWith('/lib') ? beforeNm.slice(0, -4) : beforeNm)
    const windows = process.platform === 'win32'
    const npmBin =
      findInDir(path.join(prefix, 'bin'), 'npm') ??
      findInDir(prefix, 'npm') ??
      (windows ? executable('npm') : undefined)
    if (!npmBin) return { way: undefined, words: undefined }
    const pkg = PACKAGES[provider]
    return {
      way: 'npm',
      words: `npm install -g ${pkg}@latest`,
      bin: npmBin,
      // The npm found there may keep its own programs somewhere else.
      args: ['install', '-g', ...(windows ? ['--prefix', prefix] : []), `${pkg}@latest`]
    }
  }

  if (provider === 'claude') {
    return { way: 'self', words: 'claude update', bin: program, args: ['update'] }
  }

  return { way: undefined, words: undefined }
}

async function readVersion(program: string): Promise<string | undefined> {
  let child: ReturnType<typeof launchAgent>
  try {
    child = launchAgent(program, ['--version'], { cwd: os.tmpdir() })
  } catch {
    return undefined
  }
  child.stdin?.on('error', () => child.stdin?.destroy())
  child.stdin?.end()

  let output = ''
  const append = (chunk: Buffer | string) => {
    if (output.length < 65536) output += String(chunk).slice(0, 65536 - output.length)
  }
  child.stdout?.on('data', append)
  child.stderr?.on('data', append)

  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    stopAgent(child)
  }, VERSION_TIMEOUT_MS)

  const code = await new Promise<number | null>((resolve) => {
    child.once('error', () => resolve(null))
    child.once('close', resolve)
  })
  clearTimeout(timer)

  if (timedOut || code !== 0) return undefined
  const match = SEMVER_FIND_RE.exec(output)
  return match?.[1]
}

/** Tests ask a server of their own. */
const registry = () =>
  (!__dirname.includes('app.asar') && process.env.SHIKAKI_TEST_REGISTRY) || 'https://registry.npmjs.org'

async function defaultReach(url: string): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS)
  try {
    let current = new URL(url)
    const allowedHost = current.host
    let response: Response | undefined

    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
      response = await fetch(current.href, {
        method: 'GET',
        redirect: 'manual',
        credentials: 'omit',
        headers: { accept: 'application/json' },
        signal: controller.signal
      })

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location')
        await response.body?.cancel().catch(() => false)
        if (!location || redirects === MAX_REDIRECTS) throw Error('Redirect')
        const next = new URL(location, current)
        if (next.protocol !== 'https:' || next.host !== allowedHost) throw Error('Cross-host redirect')
        current = next
        continue
      }
      break
    }

    if (!response || !response.ok) throw Error('HTTP ' + (response?.status ?? 0))

    const contentLength = response.headers.get('content-length')
    if (contentLength && Number(contentLength) > FETCH_MAX_BYTES) {
      await response.body?.cancel().catch(() => false)
      throw Error('Response too large')
    }

    const reader = response.body?.getReader()
    if (!reader) return JSON.parse(await response.text())

    const chunks: Uint8Array[] = []
    let total = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > FETCH_MAX_BYTES) {
        await reader.cancel().catch(() => false)
        throw Error('Response too large')
      }
      chunks.push(value)
    }

    const merged = Buffer.concat(chunks, total)
    return JSON.parse(merged.toString('utf8'))
  } finally {
    clearTimeout(timer)
  }
}

/** The version of one program, how it was installed, and the words that would update it. */
export async function versionOf(
  provider: 'claude' | 'codex',
  reach?: (url: string) => Promise<unknown>
): Promise<Installed | undefined> {
  const program = executable(provider)
  if (!program) {
    knownLatest.delete(provider)
    return undefined
  }

  const version = await readVersion(program)
  if (!version) {
    knownLatest.delete(provider)
    return undefined
  }

  let latest: string | undefined
  try {
    const data = await (reach ?? defaultReach)(`${registry()}/${PACKAGES[provider]}/latest`)
    if (
      typeof data === 'object' &&
      data !== null &&
      typeof (data as Record<string, unknown>).version === 'string'
    ) {
      const candidate = (data as Record<string, unknown>).version as string
      if (parseSemver(candidate)) latest = candidate.replace(/^v/, '')
    }
  } catch {
    latest = undefined
  }

  if (latest !== undefined) knownLatest.set(provider, latest)
  else knownLatest.delete(provider)

  const detected = detectWay(provider, program)
  const behind = latest !== undefined && newer(latest, version)

  return {
    provider,
    version,
    ...(latest !== undefined ? { latest } : {}),
    behind,
    ...(detected.way ? { way: detected.way, words: detected.words } : {})
  }
}

/** Runs the update. Resolves with the new version, rejects with the end of what the program said. */
export async function updateProgram(provider: 'claude' | 'codex', signal: AbortSignal): Promise<string> {
  if (signal.aborted) throw signal.reason instanceof Error ? signal.reason : Error('Aborted')

  const program = executable(provider)
  if (!program) throw Error('Unknown')

  const detected = detectWay(provider, program)
  if (!detected.way) throw Error('Unknown')

  const before = await readVersion(program)
  if (signal.aborted) throw signal.reason instanceof Error ? signal.reason : Error('Aborted')

  const child = launchAgent(detected.bin, detected.args, { cwd: os.tmpdir() })
  child.stdin?.on('error', () => child.stdin?.destroy())
  child.stdin?.end()

  let output = ''
  const append = (chunk: Buffer | string) => {
    output = (output + String(chunk)).slice(-MAX_OUTPUT_CHARS)
  }
  child.stdout?.on('data', append)
  child.stderr?.on('data', append)

  let timedOut = false
  let aborted = false
  const onAbort = () => {
    aborted = true
    stopAgent(child)
  }
  signal.addEventListener('abort', onAbort, { once: true })

  const timer = setTimeout(() => {
    timedOut = true
    stopAgent(child)
  }, UPDATE_TIMEOUT_MS)

  const result = await new Promise<{ code: number | null; sig: NodeJS.Signals | null; err?: Error }>(
    (resolve) => {
      let settled = false
      const finish = (value: { code: number | null; sig: NodeJS.Signals | null; err?: Error }) => {
        if (settled) return
        settled = true
        resolve(value)
      }
      child.once('error', (err) => finish({ code: null, sig: null, err }))
      child.once('close', (code, sig) => finish({ code, sig }))
    }
  )

  clearTimeout(timer)
  signal.removeEventListener('abort', onAbort)

  if (aborted || signal.aborted) throw signal.reason instanceof Error ? signal.reason : Error('Aborted')
  if (timedOut) throw Error(output.trim() || 'Timed out')
  if (result.err) throw Error(output.trim() || result.err.message)
  if (result.code !== 0) throw Error(output.trim() || `Exit ${result.code ?? result.sig ?? 1}`)

  const currentProgram = executable(provider) ?? program
  const after = await readVersion(currentProgram)
  if (!after) throw Error(output.trim() || 'Version unavailable')

  const known = knownLatest.get(provider)
  if (before && after === before && known && newer(known, before)) throw Error('Same')

  return after
}
