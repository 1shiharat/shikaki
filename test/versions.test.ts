const { test } = require('node:test') as typeof import('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')

const { versionOf, newer, updateProgram } =
  require('../dist/main/agents/versions') as typeof import('../main/agents/versions')

function writeExecutable(file: string, body: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, body, { mode: 0o755 })
}

test('newer compares semver versions including prereleases and build metadata', () => {
  assert.equal(newer('2.0.0', '1.9.9'), true)
  assert.equal(newer('1.10.0', '1.2.0'), true)
  assert.equal(newer('1.0.1', '1.0.0'), true)
  assert.equal(newer('1.0.0', '1.0.0'), false)
  assert.equal(newer('1.0.0', '2.0.0'), false)

  assert.equal(newer('1.0.0', '1.0.0-rc.1'), true)
  assert.equal(newer('1.0.0-rc.1', '1.0.0'), false)
  assert.equal(newer('1.0.0-alpha.10', '1.0.0-alpha.2'), true)
  assert.equal(newer('1.0.0-alpha.2', '1.0.0-alpha.10'), false)
  assert.equal(newer('1.0.0-beta', '1.0.0-alpha.9'), true)
  assert.equal(newer('1.0.0-alpha', '1.0.0-1'), true)
  assert.equal(newer('1.0.0-1', '1.0.0-alpha'), false)
  assert.equal(newer('1.0.0-alpha.1', '1.0.0-alpha'), true)
  assert.equal(newer('1.0.0-alpha', '1.0.0-alpha.1'), false)
  assert.equal(newer('1.0.0+build.2', '1.0.0+build.1'), false)
  assert.equal(newer('not-a-version', '1.0.0'), false)
  assert.equal(newer('1.0.0', 'not-a-version'), false)
})

test(
  'versionOf detects self, npm, brew, and unknown installations and handles reach failures',
  { skip: process.platform === 'win32' },
  async () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'shikaki-versions-'))
    const oldPath = process.env.SHIKAKI_CLI_PATH
    try {
      // 1. Standalone claude (self) and standalone codex (unknown)
      const bin1 = path.join(base, 'bin1')
      writeExecutable(
        path.join(bin1, 'claude'),
        `#!/usr/bin/env node\nif (process.argv.includes('--version')) console.log('2.1.354 (Claude Code)')\n`
      )
      writeExecutable(
        path.join(bin1, 'codex'),
        `#!/usr/bin/env node\nif (process.argv.includes('--version')) console.log('codex-cli 0.153.3')\n`
      )
      process.env.SHIKAKI_CLI_PATH = bin1

      const urls: string[] = []
      const claudeInfo = await versionOf('claude', async (url) => {
        urls.push(url)
        return { version: '2.2.0' }
      })
      assert.deepEqual(urls, ['https://registry.npmjs.org/@anthropic-ai/claude-code/latest'])
      assert.deepEqual(claudeInfo, {
        provider: 'claude',
        version: '2.1.354',
        latest: '2.2.0',
        behind: true,
        way: 'self',
        words: 'claude update'
      })

      const codexOffline = await versionOf('codex', async () => {
        throw Error('network disabled')
      })
      assert.deepEqual(codexOffline, {
        provider: 'codex',
        version: '0.153.3',
        behind: false
      })
      assert.equal('latest' in codexOffline!, false)
      assert.equal('way' in codexOffline!, false)
      assert.equal('words' in codexOffline!, false)

      // 2. npm installation with npm in same prefix vs without npm in same prefix
      const npmPrefix = path.join(base, 'npm-prefix')
      const npmTarget = path.join(npmPrefix, 'lib', 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
      writeExecutable(npmTarget, `#!/usr/bin/env node\nconsole.log('0.150.0')\n`)
      fs.mkdirSync(path.join(npmPrefix, 'bin'), { recursive: true })
      fs.symlinkSync(npmTarget, path.join(npmPrefix, 'bin', 'codex'))
      process.env.SHIKAKI_CLI_PATH = path.join(npmPrefix, 'bin')

      // Without npm in the same prefix -> unknown
      const npmMissing = await versionOf('codex', async () => ({ version: '0.150.0' }))
      assert.equal(npmMissing?.way, undefined)
      assert.equal(npmMissing?.words, undefined)
      assert.equal(npmMissing?.behind, false)

      // With npm in the same prefix -> npm
      writeExecutable(path.join(npmPrefix, 'bin', 'npm'), `#!/usr/bin/env node\nprocess.exit(0)\n`)
      const npmFound = await versionOf('codex', async () => ({ version: '0.160.0' }))
      assert.deepEqual(npmFound, {
        provider: 'codex',
        version: '0.150.0',
        latest: '0.160.0',
        behind: true,
        way: 'npm',
        words: 'npm install -g @openai/codex@latest'
      })

      // 3. Homebrew Cellar and Caskroom
      const brewRoot = path.join(base, 'homebrew')
      const cellarTarget = path.join(
        brewRoot,
        'Cellar',
        'codex',
        '0.153.3',
        'libexec',
        'lib',
        'node_modules',
        '@openai',
        'codex',
        'bin',
        'codex.js'
      )
      const caskTarget = path.join(brewRoot, 'Caskroom', 'claude-code', '2.1.354', 'claude')
      writeExecutable(cellarTarget, `#!/usr/bin/env node\nconsole.log('0.153.3')\n`)
      writeExecutable(caskTarget, `#!/usr/bin/env node\nconsole.log('2.1.354')\n`)
      fs.mkdirSync(path.join(brewRoot, 'bin'), { recursive: true })
      fs.symlinkSync(cellarTarget, path.join(brewRoot, 'bin', 'codex'))
      fs.symlinkSync(caskTarget, path.join(brewRoot, 'bin', 'claude'))
      process.env.SHIKAKI_CLI_PATH = path.join(brewRoot, 'bin')

      const brewCodex = await versionOf('codex', async () => ({ version: '0.154.0' }))
      assert.equal(brewCodex?.way, 'brew')
      assert.equal(brewCodex?.words, 'brew upgrade codex')

      const brewClaude = await versionOf('claude', async () => ({ version: '2.1.354' }))
      assert.equal(brewClaude?.way, 'brew')
      assert.equal(brewClaude?.words, 'brew upgrade claude-code')

      // 4. Missing binary returns undefined
      const emptyDir = path.join(base, 'empty')
      fs.mkdirSync(emptyDir)
      process.env.SHIKAKI_CLI_PATH = emptyDir
      assert.equal(await versionOf('claude', async () => ({ version: '9.0.0' })), undefined)
    } finally {
      if (oldPath === undefined) delete process.env.SHIKAKI_CLI_PATH
      else process.env.SHIKAKI_CLI_PATH = oldPath
      fs.rmSync(base, { recursive: true, force: true })
    }
  }
)

test(
  'updateProgram runs self, npm, and brew doubles, caps output to 4000 chars, checks Same, and aborts',
  { skip: process.platform === 'win32' },
  async () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'shikaki-update-'))
    const oldPath = process.env.SHIKAKI_CLI_PATH
    try {
      // 1. Unknown install rejects with Error('Unknown')
      const unknownDir = path.join(base, 'unknown')
      writeExecutable(path.join(unknownDir, 'codex'), `#!/usr/bin/env node\nconsole.log('0.1.0')\n`)
      process.env.SHIKAKI_CLI_PATH = unknownDir
      await assert.rejects(updateProgram('codex', new AbortController().signal), /^Error: Unknown$/)

      // 2. Self-updating claude: success, Same when newer known, failure with >4000 chars output, abort
      const selfDir = path.join(base, 'self')
      const stateFile = path.join(selfDir, 'state.json')
      const logFile = path.join(selfDir, 'args.json')
      fs.mkdirSync(selfDir, { recursive: true })
      fs.writeFileSync(stateFile, JSON.stringify({ version: '1.0.0', mode: 'upgrade', next: '1.1.0' }))
      writeExecutable(
        path.join(selfDir, 'claude'),
        `#!/usr/bin/env node
const fs = require('node:fs')
const state = JSON.parse(fs.readFileSync(${JSON.stringify(stateFile)}, 'utf8'))
if (process.argv.includes('--version')) {
  console.log(state.version)
  process.exit(0)
}
fs.writeFileSync(${JSON.stringify(logFile)}, JSON.stringify(process.argv.slice(2)))
if (state.mode === 'upgrade') {
  state.version = state.next
  fs.writeFileSync(${JSON.stringify(stateFile)}, JSON.stringify(state))
  console.log('Updated ok')
  process.exit(0)
}
if (state.mode === 'noop') {
  console.log('Already done')
  process.exit(0)
}
if (state.mode === 'fail') {
  process.stdout.write('START-' + 'x'.repeat(5000) + '-TAIL-REASON')
  process.exit(1)
}
if (state.mode === 'hang') {
  setTimeout(() => process.exit(0), 60000)
}
`
      )
      process.env.SHIKAKI_CLI_PATH = selfDir

      await versionOf('claude', async () => ({ version: '1.1.0' }))
      const updated = await updateProgram('claude', new AbortController().signal)
      assert.equal(updated, '1.1.0')
      assert.deepEqual(JSON.parse(fs.readFileSync(logFile, 'utf8')), ['update'])

      // Same version when a newer one is known -> Error('Same')
      fs.writeFileSync(stateFile, JSON.stringify({ version: '1.1.0', mode: 'noop' }))
      await versionOf('claude', async () => ({ version: '1.2.0' }))
      await assert.rejects(updateProgram('claude', new AbortController().signal), /^Error: Same$/)

      // Same version when NO newer one is known -> resolves with current version
      await versionOf('claude', async () => ({ version: '1.1.0' }))
      assert.equal(await updateProgram('claude', new AbortController().signal), '1.1.0')

      // Failure keeps only the last 4000 characters
      fs.writeFileSync(stateFile, JSON.stringify({ version: '1.1.0', mode: 'fail' }))
      await assert.rejects(updateProgram('claude', new AbortController().signal), (err: unknown) => {
        if (!(err instanceof Error)) return false
        assert.ok(err.message.length <= 4000)
        assert.ok(err.message.endsWith('-TAIL-REASON'))
        assert.equal(err.message.includes('START-'), false)
        return true
      })

      // AbortSignal stops a hanging update
      fs.writeFileSync(stateFile, JSON.stringify({ version: '1.1.0', mode: 'hang' }))
      const ac = new AbortController()
      setTimeout(() => ac.abort(), 100)
      await assert.rejects(updateProgram('claude', ac.signal), /abort/i)

      // 3. npm update runs <prefix>/bin/npm install -g @openai/codex@latest
      const npmPrefix = path.join(base, 'npm')
      const codexVer = path.join(npmPrefix, 'ver.txt')
      const npmArgs = path.join(npmPrefix, 'npm-args.json')
      const codexTarget = path.join(npmPrefix, 'lib', 'node_modules', '@openai', 'codex', 'bin', 'codex.js')
      fs.mkdirSync(path.join(npmPrefix, 'bin'), { recursive: true })
      fs.writeFileSync(codexVer, '0.1.0')
      writeExecutable(
        codexTarget,
        `#!/usr/bin/env node\nconsole.log(require('node:fs').readFileSync(${JSON.stringify(codexVer)}, 'utf8').trim())\n`
      )
      fs.symlinkSync(codexTarget, path.join(npmPrefix, 'bin', 'codex'))
      writeExecutable(
        path.join(npmPrefix, 'bin', 'npm'),
        `#!/usr/bin/env node
const fs = require('node:fs')
fs.writeFileSync(${JSON.stringify(npmArgs)}, JSON.stringify(process.argv.slice(2)))
fs.writeFileSync(${JSON.stringify(codexVer)}, '0.2.0')
`
      )
      process.env.SHIKAKI_CLI_PATH = path.join(npmPrefix, 'bin')
      await versionOf('codex', async () => ({ version: '0.2.0' }))
      assert.equal(await updateProgram('codex', new AbortController().signal), '0.2.0')
      assert.deepEqual(JSON.parse(fs.readFileSync(npmArgs, 'utf8')), [
        'install',
        '-g',
        '@openai/codex@latest'
      ])

      // 4. brew update runs brew upgrade <formula>
      const brewRoot = path.join(base, 'brew')
      const brewVer = path.join(brewRoot, 'ver.txt')
      const brewArgs = path.join(brewRoot, 'brew-args.json')
      const cellarCodex = path.join(brewRoot, 'Cellar', 'codex-cli', '0.1.0', 'bin', 'codex')
      fs.mkdirSync(path.join(brewRoot, 'bin'), { recursive: true })
      fs.writeFileSync(brewVer, '0.1.0')
      writeExecutable(
        cellarCodex,
        `#!/usr/bin/env node\nconsole.log(require('node:fs').readFileSync(${JSON.stringify(brewVer)}, 'utf8').trim())\n`
      )
      fs.symlinkSync(cellarCodex, path.join(brewRoot, 'bin', 'codex'))
      writeExecutable(
        path.join(brewRoot, 'bin', 'brew'),
        `#!/usr/bin/env node
const fs = require('node:fs')
fs.writeFileSync(${JSON.stringify(brewArgs)}, JSON.stringify(process.argv.slice(2)))
fs.writeFileSync(${JSON.stringify(brewVer)}, '0.3.0')
`
      )
      process.env.SHIKAKI_CLI_PATH = path.join(brewRoot, 'bin')
      await versionOf('codex', async () => ({ version: '0.3.0' }))
      assert.equal(await updateProgram('codex', new AbortController().signal), '0.3.0')
      assert.deepEqual(JSON.parse(fs.readFileSync(brewArgs, 'utf8')), ['upgrade', 'codex-cli'])
    } finally {
      if (oldPath === undefined) delete process.env.SHIKAKI_CLI_PATH
      else process.env.SHIKAKI_CLI_PATH = oldPath
      fs.rmSync(base, { recursive: true, force: true })
    }
  }
)

test(
  'default reach blocks cross-host redirects and responses larger than 1 MB without touching network',
  { skip: process.platform === 'win32' },
  async () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'shikaki-reach-'))
    const oldPath = process.env.SHIKAKI_CLI_PATH
    const oldFetch = globalThis.fetch
    try {
      writeExecutable(path.join(base, 'claude'), `#!/usr/bin/env node\nconsole.log('1.0.0')\n`)
      process.env.SHIKAKI_CLI_PATH = base

      // Cross-host redirect is refused
      globalThis.fetch = (async () =>
        new Response(null, {
          status: 302,
          headers: { location: 'https://other.example.org/latest' }
        })) as typeof fetch
      const cross = await versionOf('claude')
      assert.equal(cross?.latest, undefined)
      assert.equal(cross?.behind, false)

      // Oversized body (> 1 MB) is refused
      globalThis.fetch = (async () =>
        new Response(JSON.stringify({ version: '2.0.0', pad: 'a'.repeat(1024 * 1024 + 10) }), {
          status: 200
        })) as typeof fetch
      const large = await versionOf('claude')
      assert.equal(large?.latest, undefined)

      // Valid same-host response succeeds and sends no identifying headers
      let capturedInit: RequestInit | undefined
      globalThis.fetch = (async (_input, init) => {
        capturedInit = init
        return new Response(JSON.stringify({ version: '2.0.0' }), { status: 200 })
      }) as typeof fetch
      const ok = await versionOf('claude')
      assert.equal(ok?.latest, '2.0.0')
      assert.equal(ok?.behind, true)
      assert.equal(capturedInit?.credentials, 'omit')
      assert.equal(capturedInit?.redirect, 'manual')
    } finally {
      globalThis.fetch = oldFetch
      if (oldPath === undefined) delete process.env.SHIKAKI_CLI_PATH
      else process.env.SHIKAKI_CLI_PATH = oldPath
      fs.rmSync(base, { recursive: true, force: true })
    }
  }
)
