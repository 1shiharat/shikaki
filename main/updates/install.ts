import { execFile, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtemp, realpath, lstat, access, chmod, rename, open } from 'node:fs/promises'
import { join, dirname, basename } from 'node:path'
import { promisify } from 'node:util'
import type { Release } from './feed'
const command = promisify(execFile)
const codesign = '/usr/bin/codesign'
async function signer(bundle: string) {
  await command(codesign, ['--verify', '--deep', '--strict', bundle])
  const { stderr } = await command(codesign, ['-dv', '--verbose=2', bundle])
  const team = stderr.match(/^TeamIdentifier=([A-Z0-9]{10})$/m)?.[1]
  if (!team && !stderr.includes('Signature=adhoc')) throw Error('Signature')
  return team
}
async function property(bundle: string, key: string) {
  const { stdout } = await command('/usr/bin/plutil', [
    '-extract',
    key,
    'raw',
    '-o',
    '-',
    join(bundle, 'Contents/Info.plist')
  ])
  return stdout.trim()
}
export type Prepared = { cancel: () => Promise<void>; launch: () => Promise<void> }
export async function prepareMac(
  file: string,
  release: Release,
  executable: string,
  home: string
): Promise<Prepared> {
  const current = dirname(dirname(dirname(await realpath(executable))))
  if (
    basename(current) !== 'Shikaki.app' ||
    current.includes('/AppTranslocation/') ||
    current.startsWith('/Volumes/')
  )
    throw Error('Location')
  const root = await mkdtemp(join(dirname(current), '.shikaki-'))
  const next = join(root, 'Shikaki.app')
  // Electron's fs treats app.asar as a folder and cannot delete it, so another process has to.
  const cancel = async () => void (await command('/bin/rm', ['-rf', root]))
  try {
    await chmod(root, 0o700)
    const unpacked = join(root, 'unpacked')
    await command('/usr/bin/ditto', ['-x', '-k', file, unpacked], { timeout: 120000 })
    await rename(join(unpacked, 'Shikaki.app'), next)
    await command('/bin/rm', ['-rf', unpacked])
    if (!(await lstat(next)).isDirectory() || (await realpath(next)) !== next) throw Error('Bundle')
    if (
      (await property(next, 'CFBundleIdentifier')) !== release.app ||
      (await property(next, 'CFBundleShortVersionString')) !== release.version ||
      (await property(next, 'CFBundleExecutable')) !== 'Shikaki'
    )
      throw Error('Identity')
    // Electron distributions here are thin Mach-O executables. No developer tools on end user Macs.
    const binary = await open(join(next, 'Contents/MacOS/Shikaki'), 'r')
    try {
      const header = Buffer.alloc(8)
      await binary.read(header)
      if (
        header.readUInt32LE(0) !== 0xfeedfacf ||
        header.readUInt32LE(4) !== (process.arch === 'arm64' ? 0x0100000c : 0x01000007)
      )
        throw Error('CPU')
    } finally {
      await binary.close()
    }
    // The feed signature already names the publisher. An ad hoc build may therefore gain a Developer ID,
    // but a Developer ID can neither change nor disappear.
    const team = await signer(current)
    const nextTeam = await signer(next)
    if (team && team !== nextTeam) throw Error('Publisher')
    if (nextTeam) await command('/usr/sbin/spctl', ['--assess', '--type', 'execute', next])
    const helper = join(current, 'Contents/Resources/shikaki-update')
    await access(helper)
    const token = randomUUID()
    const launch = () =>
      new Promise<void>((resolve, reject) => {
        const child = spawn(helper, [String(process.pid), current, next, home, token], {
          detached: true,
          stdio: 'ignore'
        })
        child.once('error', reject)
        child.once('spawn', () => {
          child.unref()
          resolve()
        })
      })
    return { cancel, launch }
  } catch (error) {
    await cancel()
    throw error
  }
}
