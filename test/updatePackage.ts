// Updates one real package to the next over HTTPS, then checks refusal and rollback.
// Everything lives in a temporary directory, with a throwaway publisher key and certificate.
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const https = require('node:https') as typeof import('node:https')
const { join } = require('node:path') as typeof import('node:path')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { execFileSync, spawn, spawnSync } =
  require('node:child_process') as typeof import('node:child_process')
const { generateKeyPairSync } = require('node:crypto') as typeof import('node:crypto')
const { setTimeout: wait } = require('node:timers/promises') as typeof import('node:timers/promises')
const launchPackage = require('./packaged.ts') as import('./packaged').LaunchPackage
const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
type Page = import('playwright').Page
if (process.platform !== 'darwin') process.exit(0)

const root = fs.realpathSync(fs.mkdtempSync(join(os.tmpdir(), 'update-package-')))
const source = join(root, 'source')
const home = join(root, 'profile')
const user = join(root, 'user')
const place = join(root, 'installed')
const installed = join(place, 'Shikaki.app')
const executable = join(installed, 'Contents/MacOS/Shikaki')
const shots = process.env.SCENE_DIR
const run = (file: string, args: string[], options: import('node:child_process').ExecFileSyncOptions = {}) =>
  execFileSync(file, args, { stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1024 ** 3, ...options })
const version = (app: string) =>
  String(
    run('/usr/bin/plutil', [
      '-extract',
      'CFBundleShortVersionString',
      'raw',
      '-o',
      '-',
      join(app, 'Contents/Info.plist')
    ])
  ).trim()
const remains = () => fs.readdirSync(place).filter((name) => name.startsWith('.shikaki-'))
const running = () =>
  String(spawnSync('/bin/ps', ['-axo', 'pid=,command=']).stdout)
    .split('\n')
    .map((line) => line.trim().match(/^(\d+) (.*)$/))
    .filter((match) => match?.[2].startsWith(executable))
    .map((match) => ({ pid: Number(match![1]), command: match![2] }))
async function until(message: string, check: () => boolean, seconds = 60) {
  for (let i = 0; i < seconds * 10; i++) {
    if (check()) return
    await wait(100)
  }
  assert.fail(message)
}
async function quit() {
  for (const { pid } of running()) process.kill(pid)
  await until('The app did not quit', () => !running().length, 15)
}

const files = new Map<string, Buffer>()
let feed = ''
async function exercise() {
  fs.mkdirSync(source)
  for (const folder of [home, user, place]) fs.mkdirSync(folder)
  const listed = fs.readFileSync('scripts/public-files.txt', 'utf8').trim().split('\n')
  for (const file of listed) fs.cpSync(file, join(source, file))
  fs.mkdirSync(join(source, 'runtime'))
  for (const item of ['node_modules', 'dist']) run('/bin/cp', ['-Rc', item, source])
  for (const item of fs.readdirSync('runtime').filter((name) => name.startsWith('macos-')))
    run('/bin/cp', ['-c', join('runtime', item), join(source, 'runtime')])

  const certificate = join(root, 'server.pem')
  const serverKey = join(root, 'server.key')
  const config = join(root, 'server.cnf')
  fs.writeFileSync(
    config,
    '[req]\ndistinguished_name=n\nx509_extensions=v\nprompt=no\n[n]\nCN=localhost\n[v]\nsubjectAltName=DNS:localhost\nbasicConstraints=critical,CA:true\n'
  )
  run(
    '/usr/bin/openssl',
    ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-config', config].concat([
      '-keyout',
      serverKey,
      '-out',
      certificate
    ]),
    { stdio: 'ignore' }
  )
  const pem = fs.readFileSync(certificate, 'utf8')
  const servers: import('node:https').Server[] = []
  const serve = async (handler: import('node:http').RequestListener) => {
    const server = https.createServer({ key: fs.readFileSync(serverKey), cert: pem }, handler)
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    return 'https://localhost:' + (server.address() as import('node:net').AddressInfo).port
  }
  const storage = await serve((request, response) => {
    const body = request.url === '/feed.json' ? Buffer.from(feed) : files.get(request.url!.slice(1))
    response.writeHead(body ? 200 : 404).end(body)
  })
  // Like a release page: every file is handed over to another host.
  const origin = await serve((request, response) =>
    response.writeHead(302, { location: storage + request.url }).end()
  )

  const signingKey = join(root, 'publisher.pem')
  fs.writeFileSync(
    signingKey,
    generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }),
    { mode: 0o600 }
  )
  const publisher = (...args: string[]) =>
    String(
      run(process.execPath, ['scripts/update-feed.mjs', ...args], {
        cwd: source,
        env: { ...process.env, SHIKAKI_SIGNING_KEY: signingKey }
      })
    )
  const channelFile = join(root, 'channel.json')
  fs.writeFileSync(channelFile, publisher('channel', origin + '/feed.json'))
  const manifest = join(source, 'package.json')
  const rename = (next: string) =>
    fs.writeFileSync(
      manifest,
      fs.readFileSync(manifest, 'utf8').replace(/"version": "[^"]+"/, '"version": "' + next + '"')
    )
  // The one change made for the test: only this copy trusts the throwaway certificate.
  const trust = "require('node:tls').setDefaultCACertificates([" + JSON.stringify(pem) + '])\n'
  const pack = (next: string, entry?: string) => {
    rename(next)
    const log = join(root, 'pack.log')
    const out = fs.openSync(log, 'w')
    try {
      const options = {
        cwd: source,
        stdio: ['ignore', out, out] as import('node:child_process').StdioOptions,
        env: { ...process.env, SHIKAKI_UPDATE_CONFIG: channelFile }
      }
      run(process.execPath, ['scripts/identity.mjs', '--write'], options)
      run(process.execPath, ['scripts/build.mjs'], options)
      const main = join(source, 'dist/main/main.js')
      fs.writeFileSync(main, entry ?? trust + fs.readFileSync(main, 'utf8'))
      run(process.execPath, ['scripts/pack.mjs', '--mac', '--' + process.arch, '--dir'], options)
    } catch (error) {
      console.error(fs.readFileSync(log, 'utf8').slice(-4000))
      throw error
    } finally {
      fs.closeSync(out)
    }
    const app = join(source, 'out/mac' + (process.arch === 'x64' ? '' : '-' + process.arch), 'Shikaki.app')
    assert.equal(version(app), next)
    return app
  }
  const publish = (next: string, zip: string, change = (bytes: Buffer) => bytes) => {
    rename(next)
    const notes = join(root, 'notes.txt')
    fs.writeFileSync(notes, 'Rehearsal ' + next)
    const name = 'Shikaki-' + next + '.zip'
    const target = process.platform + '-' + process.arch
    feed = publisher(
      'release',
      origin + '/' + name,
      target,
      zip,
      notes,
      '2020-01-01T00:00:00Z',
      new Date(Date.now() + 3600000).toISOString()
    )
    files.set(name, change(fs.readFileSync(zip)))
  }
  const archive = (app: string, name: string) => {
    const zip = join(root, name)
    run('/usr/bin/ditto', ['-c', '-k', '--sequesterRsrc', '--keepParent', app, zip])
    return zip
  }

  const project = join(root, 'Studio')
  fs.mkdirSync(project)
  const db = open(join(home, 'studio.db'))
  db.run('update threads set title=? where id=?', 'Kept conversation', db.project(project))
  require('./fixtureTrust.ts')(db, project)
  db.db.close()
  const start = async () => {
    const app = await launchPackage(executable, user, home)
    const page = await app.firstWindow()
    page.setDefaultTimeout(20000)
    await page.locator('.composer textarea').first().waitFor()
    return { app, page }
  }
  const status = (page: Page) => page.evaluate(() => window.shikaki.call('update', { action: 'status' }))
  const reached = async (page: Page, phase: string) => {
    for (let i = 0; i < 300; i++) {
      const state = await status(page)
      if (state.phase === phase) return state
      await wait(100)
    }
    return assert.fail('Expected ' + phase + ', got ' + JSON.stringify(await status(page)))
  }
  const check = (page: Page) => page.evaluate(() => window.shikaki.call('update', { action: 'check' }))
  const install = async (page: Page) => {
    await page.locator('.updateBadge').click()
    if (shots) await page.screenshot({ path: join(shots, 'update-ready.png') })
    await page.locator('[data-id=installUpdate]').click()
    await page.locator('[data-id=acceptDecision]').click()
  }

  try {
    const [current, next, broken] = ['1.0.0', '1.0.1', '1.0.2']
    run('/bin/cp', ['-Rc', pack(current), installed])
    const update = archive(pack(next), 'next.zip')
    const failing = archive(pack(broken, 'process.exit(1)\n'), 'broken.zip')
    fs.rmSync(source + '/out', { recursive: true })
    console.log('Packages ready')

    // A changed byte must never reach the disk as an update. The check starts by itself.
    publish(next, update, (bytes) => {
      const copy = Buffer.from(bytes)
      copy[copy.length >> 1] ^= 1
      return copy
    })
    const first = await start()
    assert.equal((await reached(first.page, 'failed')).error, 'updateInvalid')
    assert.ok(!fs.readdirSync(join(home, 'updates')).some((name) => name.endsWith('.zip')))
    console.log('Changed download refused')

    // Signed by the publisher, but not the version it claims to be.
    publish('1.0.9', update)
    await check(first.page)
    await reached(first.page, 'ready')
    await install(first.page)
    assert.equal((await reached(first.page, 'failed')).error, 'updateInstallError')
    assert.equal(version(installed), current)
    assert.deepEqual(remains(), [], 'Refused update left files behind')
    console.log('Mislabelled release refused')

    publish(next, update)
    await check(first.page)
    assert.equal((await reached(first.page, 'ready')).version, next)
    await first.page.locator('[data-id=backToWork]').click()
    await first.page.locator('.composer textarea').first().fill('Unsent words survive the update')
    await wait(1200)
    await install(first.page)
    await until(
      'The new version did not confirm its start',
      () => version(installed) === next && !remains().length
    )
    await first.app.close()
    assert.equal(running().length > 0, true, 'The new version is not running')
    assert.ok(!fs.readdirSync(home).some((name) => /^update-[0-9a-f-]{36}$/.test(name)))
    await quit()
    console.log('Updated', current, '→', next)

    publish(broken, failing)
    const second = await start()
    assert.equal((await status(second.page)).current, next)
    assert.equal(
      await second.page.locator('.composer textarea').first().inputValue(),
      'Unsent words survive the update'
    )
    await second.page.getByText('Kept conversation').first().waitFor()
    await reached(second.page, 'ready')
    await install(second.page)
    await until('The previous version did not return', () =>
      running().some(({ command }) => command.includes('--update-rollback'))
    )
    await second.app.close()
    assert.equal(version(installed), next)
    await until('The failed version was left behind', () => !remains().length, 5)
    await quit()
    const third = await start()
    assert.equal((await status(third.page)).current, next)
    await third.app.close()
    console.log('Failed start rolled back to', next)

    // Leaving during startup used to end in an error window that kept the app alive.
    for (const delay of [350, 450, 500, 550, 650, 800]) {
      const child = spawn(executable, ['--user-data-dir=' + home], {
        env: { ...process.env, HOME: user, SHIKAKI_HOME: home },
        stdio: 'ignore'
      })
      await wait(delay)
      child.kill()
      await until('Stuck when leaving after ' + delay + ' ms', () => !running().length, 8)
    }
    console.log('Leaves cleanly during startup')
  } finally {
    await quit()
    for (const server of servers) {
      server.close()
      server.closeAllConnections()
    }
  }
}
exercise()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => fs.rmSync(root, { recursive: true, force: true }))
