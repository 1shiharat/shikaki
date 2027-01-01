import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { strict as assert } from 'node:assert'
import { secretNames, signer, verifyApp } from './mac-signing.mjs'
const require = createRequire(import.meta.url)
const args = process.argv.slice(2)
const target = args.includes('--win')
  ? 'win32'
  : args.includes('--linux')
    ? 'linux'
    : args.includes('--mac')
      ? 'darwin'
      : process.platform
const arch = args.includes('--x64') ? 'x64' : args.includes('--arm64') ? 'arm64' : process.arch
const mac = target === 'darwin'
if (!args.includes('--x64') && !args.includes('--arm64')) args.push('--' + arch)
// Downloaded build tools have no reason to see the certificate or its password.
const env = { ...process.env, NATIVE_TARGET: target + '-' + arch }
for (const name of secretNames) delete env[name]
const node = (...command) => execFileSync(process.execPath, command, { stdio: 'inherit', env })
const builder = (...options) =>
  node(require.resolve('electron-builder/cli.js'), '--publish', 'never', ...options)

const output = args.find((a) => a.startsWith('-c.directories.output='))?.split('=')[1] || 'out'
const suffix = arch === 'x64' ? '' : '-' + arch
const binary = join(
  output,
  mac
    ? 'mac' + suffix + '/Shikaki.app'
    : target === 'win32'
      ? 'win' + suffix + '-unpacked/Shikaki.exe'
      : 'linux' + suffix + '-unpacked/shikaki'
)
const directoryOnly = args.includes('--dir')

// The ticket is attached to the app first. Archives made earlier would not contain it.
async function finishMac(signing) {
  node('scripts/brand.mjs', binary)
  await signing.app(binary)
  const kind = signing.team ? 'Developer ID, notarized' : 'ad hoc signature, not notarized'
  console.log('Signed files:', verifyApp(binary, signing.team), '·', kind)
  if (directoryOnly) return
  const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
  const name = 'Shikaki-' + version + '-mac-' + arch
  const zip = join(output, name + '.zip')
  rmSync(zip, { force: true })
  execFileSync('/usr/bin/ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', binary, zip])
  const work = mkdtempSync(join(tmpdir(), 'shikaki-archive-'))
  try {
    execFileSync('/usr/bin/ditto', ['-x', '-k', zip, work])
    verifyApp(join(work, 'Shikaki.app'), signing.team)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
  const dmg = join(output, name + '.dmg')
  rmSync(dmg, { force: true })
  builder(...args, '--prepackaged', resolve(binary))
  await signing.image(dmg)
  const sums = [zip, dmg].map(
    (file) => createHash('sha256').update(readFileSync(file)).digest('hex') + '  ' + file.split('/').at(-1)
  )
  writeFileSync(join(output, name + '.sha256'), sums.join('\n') + '\n')
  console.log(sums.join('\n'))
}

// Incomplete signing settings stop here, before the long build.
const signing = mac ? await signer() : undefined
try {
  node('scripts/runtime.mjs', ...args)
  builder(...args, ...(mac && !directoryOnly ? ['--dir'] : []))
  const { getCurrentFuseWire, FuseV1Options } = require('@electron/fuses')
  const wire = await getCurrentFuseWire(binary)
  for (const [name, enabled] of Object.entries({
    RunAsNode: false,
    EnableNodeOptionsEnvironmentVariable: false,
    EnableNodeCliInspectArguments: false,
    EnableEmbeddedAsarIntegrityValidation: true,
    OnlyLoadAppFromAsar: true
  }))
    assert.equal(wire[FuseV1Options[name]], enabled ? 49 : 48, name)
  console.log('Five Electron fuses verified')
  if (mac) await finishMac(signing)
} finally {
  signing?.close()
}
