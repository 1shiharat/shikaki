import { createHash } from 'node:crypto'
import { execFileSync, spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import fs from 'node:fs'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { inspectSource } from './privacy.mjs'
import { unsafe } from './safety.mjs'

const manifest = 'docs/screens.json'
const directory = 'docs/images'
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
function files(dir) {
  return fs
    .readdirSync(dir, { recursive: true })
    .filter((f) => fs.statSync(join(dir, f)).isFile())
    .map((f) => f.replaceAll('\\', '/'))
    .sort()
}
function revision() {
  return digest(
    JSON.stringify(
      ['renderer', 'mobile'].flatMap((dir) =>
        files(dir).map((name) => [dir + '/' + name, digest(fs.readFileSync(join(dir, name)))])
      )
    )
  )
}
const ui = revision()
const expected = files(directory)
function inventory(dir) {
  return Object.fromEntries(expected.map((name) => [name, digest(fs.readFileSync(join(dir, name)))]))
}
// Capturing and accepting are separate steps so the images can be reviewed in between.
const option = (name) => {
  const at = process.argv.indexOf(name)
  return at < 0 ? '' : process.argv[at + 1] || ''
}
async function capture() {
  assert(
    process.env.TEST_DATABASE_URL &&
      process.env.TEST_PDO_DIR &&
      !process.env.TEST_PACKAGE &&
      !process.env.TEST_CODEX,
    'Use isolated test databases and the development app'
  )
  const shots = fs.mkdtempSync(join(tmpdir(), 'screens-'))
  const env = { ...process.env, SCENE_DIR: shots, TEST_OFFLINE: '1' }
  execFileSync(process.execPath, ['scripts/build.mjs'], { env, stdio: 'inherit' })
  const run = (command, args, extra = {}) =>
    new Promise((resolve, reject) => {
      const child = spawn(command, args, { env: { ...env, ...extra }, stdio: 'inherit' })
      child.on('error', reject)
      child.on('exit', (code) => (code === 0 ? resolve() : reject(Error(args.join(' ') + ' ' + code))))
    })
  const node = (...args) => run(process.execPath, args)
  // Each lane keeps its own order and database. app.ts shares one with the organization scene, so it runs last.
  const lanes = [
    async () => {
      await node('scripts/scenes.mjs')
      if (!fs.existsSync(join(process.env.TEST_PDO_DIR, 'scale-pg.json')))
        await run('php', ['test/hosting/scale.php', 'pg', 'small'])
      await run('php', ['test/hosting/scale.php', 'pg', 'replay'])
      await node('test/hosting/measure.ts', 'pg')
    },
    async () => {
      for (const suite of ['introduction', 'controls', 'quit']) await node('test/' + suite + '.ts')
      await run(process.execPath, ['test/hosting/contract.ts'], { TEST_SETUP_ONLY: '1' })
      for (const suite of ['studio', 'mobile', 'states', 'conditions']) await node('test/' + suite + '.ts')
    }
  ]
  const results = await Promise.allSettled(lanes.map((lane) => lane()))
  const failed = results.filter((result) => result.status === 'rejected')
  if (failed.length) throw Error(failed.map((result) => result.reason.message).join('\n') + '\n' + shots)
  await node('test/app.ts')
  assert.equal(revision(), ui, 'Screen sources changed during capture')
  fs.writeFileSync(join(shots, 'revision'), ui)
  console.log('Review the images, then run node scripts/screens.mjs --accept ' + shots)
}
function accept(shots) {
  assert.equal(
    fs.readFileSync(join(shots, 'revision'), 'utf8'),
    ui,
    'These images show other screen sources. Capture them again.'
  )
  fs.mkdirSync(join(shots, 'states'), { recursive: true })
  const montage = (names, columns, name) => {
    const images = names.flatMap((panel) =>
      ['empty', 'loading', 'error', 'denied', 'many'].map((state) =>
        join(shots, panel + '-' + state + '.png')
      )
    )
    execFileSync('magick', [
      'montage',
      ...images,
      '-tile',
      columns + 'x',
      '-geometry',
      '430x340+2+2',
      '-background',
      '#eeeeee',
      '-strip',
      '-quality',
      '92',
      join(shots, name)
    ])
  }
  for (const panel of ['providers', 'plugins', 'pr', 'schedule']) montage([panel], 5, panel + '-states.png')
  for (const [i, group] of [
    'work library connectors',
    'inbox org directory',
    'operations handoff simulate',
    'provenance git files',
    'preview terminal trees',
    'search sessions chat'
  ].entries())
    montage(group.split(' '), 5, 'states/' + (i + 1) + '.jpg')
  for (const name of expected) {
    const image = join(shots, name)
    const strip = ['mogrify', '-strip', '-define', 'png:exclude-chunks=all']
    execFileSync('magick', [...strip, image])
    // Compressed bytes can look like a key or an address to the scan. Pack the same picture differently then.
    for (let level = 9; unsafe(directory + '/' + name, fs.readFileSync(image).toString('utf8')); level--) {
      assert.ok(level > 5, 'Review ' + image)
      const setting = name.endsWith('.png')
        ? ['-define', 'png:compression-level=' + level, '-define', 'png:compression-filter=' + (level % 5)]
        : ['-quality', String(82 + level)]
      execFileSync('magick', [...strip, ...setting, image])
    }
    inspectSource(name, fs.readFileSync(image))
  }
  for (const name of expected) fs.copyFileSync(join(shots, name), join(directory, name))
  fs.writeFileSync(manifest, JSON.stringify({ ui, images: inventory(shots) }, null, 2) + '\n')
}
if (process.argv.includes('--capture')) {
  await capture()
  process.exit()
}
if (process.argv.includes('--accept')) accept(option('--accept'))
const saved = JSON.parse(fs.readFileSync(manifest, 'utf8'))
assert.equal(saved.ui, ui, 'UI changed. Recapture the documentation screens.')
assert.deepEqual(
  inventory(directory),
  saved.images,
  'Documentation screenshots differ from the recorded capture'
)
console.log('Screens verified', expected.length)
