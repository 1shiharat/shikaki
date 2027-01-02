const writing = require('../writing.ts') as import('../writing').Writing
const picture = require('../picture.ts')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const { spawn } = require('node:child_process') as typeof import('node:child_process')
const { _electron } = require('playwright') as typeof import('playwright')
const assert = require('node:assert/strict')
const { open } = require('../../dist/main/storage/store') as typeof import('../../main/storage/store')
const engine = process.argv[2]
assert.ok(['mysql', 'maria', 'pg'].includes(engine))
const state = JSON.parse(fs.readFileSync(process.env.TEST_PDO_DIR + '/scale-' + engine + '.json', 'utf8'))
const { device, people, events, config } = state
const current = events - Math.floor(events / people / 4) * people
const local = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'team-'))
const connection = path.join(local, 'private', 'connection.json')
fs.cpSync('hosting', local, { recursive: true })
fs.writeFileSync(connection, JSON.stringify(config), { mode: 0o600, flag: 'wx' })

async function measure(kind: 'php' | 'node') {
  const address = '127.0.0.1:' + Math.floor(41000 + Math.random() * 9000)
  const url = 'http://' + address
  const child =
    kind === 'php'
      ? spawn(
          'php',
          [
            '-d',
            'memory_limit=64M',
            '-d',
            'max_execution_time=10',
            '-S',
            address,
            '-t',
            local + '/public',
            local + '/public/index.php'
          ],
          { stdio: 'ignore' }
        )
      : spawn(process.execPath, ['dist/server/index.js'], {
          env: {
            ...process.env,
            SHIKAKI_CLI_PATH: '',
            SHIKAKI_TEST_AI: '1',
            SHIKAKI_CONFIG: connection,
            SHIKAKI_BIND: '127.0.0.1',
            PORT: address.split(':')[1]
          },
          stdio: 'ignore'
        })
  try {
    const rpc = async (action: string, p: object = {}) => {
      const response = await fetch(url + '/rpc', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, p: { device, ...p } })
      })
      assert.equal(response.status, 200, action)
      return (await response.json()) as { statistics: import('../../shared/ipc').Reply<'statistics'> }
    }
    for (let i = 0; i < 80; i++) {
      try {
        await rpc('check')
        break
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
    }
    const org = await rpc('sync', { events: [] })
    const date = (days: number) => new Date(Date.now() - days * 86400000).toISOString().slice(0, 10)
    const query = { axis: 'org', mine: false, filters: {}, from: date(29), until: date(0) }
    const before = performance.now()
    const totals = (await rpc('statistics', query)).statistics.rows[0]
    const api = Math.round(performance.now() - before)
    assert.equal(totals.active, people)
    assert.equal(totals.calls, current)
    assert.equal(totals.prior, events - current)
    assert.equal(totals.tokens, current * 24)
    assert.equal(totals.retained, people)
    const home = path.join(local, kind)
    fs.mkdirSync(home)
    const project = path.join(home, 'Studio')
    fs.mkdirSync(project)
    const db = open(path.join(home, 'studio.db'))
    db.project(project)
    require('../fixtureTrust.ts')(db, project)
    db.set('org', org)
    db.set('connection', 'dummy')
    db.db.close()
    const app = await _electron.launch({
      args: ['.', '--user-data-dir=' + home, '--disable-background-networking'],
      env: {
        ...process.env,
        SHIKAKI_CLI_PATH: '',
        SHIKAKI_TEST_AI: '1',
        SHIKAKI_HOME: home,
        HOME: home,
        LANG: 'ja_JP.UTF-8'
      }
    })
    try {
      const win = await app.firstWindow()
      win.on('pageerror', (err) => console.error(err.message))
      win.setDefaultTimeout(20000)
      await app.evaluate(
        ({ safeStorage, BrowserWindow }, stored) => {
          BrowserWindow.getAllWindows()[0].setSize(1330, 900)
          for (const [key, value] of Object.entries({
            isEncryptionAvailable: (): boolean => true,
            getSelectedStorageBackend: (): string => 'test',
            decryptString: () => stored
          }))
            Object.defineProperty(safeStorage, key, { value })
        },
        JSON.stringify({ kind: 'Gateway', device, url })
      )
      await win.locator('[data-id=org]').waitFor()
      const data = await win.evaluate(async () => {
        const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
        const measure = async (selector: string) => {
          const start = performance.now()
          while (
            !document.querySelector(selector) ||
            // The cost is known at once. The other figures arrive with the statistics.
            (selector.startsWith('.monthCard') &&
              document.querySelector('.monthCard .figureWait, .monthCard .noBars')) ||
            (selector.endsWith('button') &&
              !/^Studio [0-9]/.test(document.querySelector(selector)?.textContent || ''))
          ) {
            await frame()
            if (performance.now() - start > 7000)
              throw Error(selector + ' ' + document.body.innerText.slice(-200))
          }
          await frame()
          await frame()
          return Math.round(performance.now() - start)
        }
        document.querySelector<HTMLButtonElement>('[data-id=org]')!.click()
        const home = await measure('.monthCard .figures b')
        const first = document.querySelector('.monthCard .figures')!.textContent ?? ''
        document.querySelector<HTMLButtonElement>('[data-org=usage]')!.click()
        const statistics = await measure('.statTable tbody tr th button')
        return { home, statistics, first }
      })
      assert.ok(data.first.includes(current.toLocaleString('ja-JP')), data.first)
      console.log(
        JSON.stringify({ engine, people, events, kind, api, home: data.home, departments: data.statistics })
      )
      const matrix: import('../matrix').Matrix = require('../matrix.ts').matrix
      const screen = async (key: string) => {
        await win.locator('.dayBars').first().waitFor()
        await win
          .locator(':is(.figureWait, .progressLine[data-on=true])')
          .first()
          .waitFor({ state: 'detached' })
        await win
          .locator('[data-id=attention] .calmLine')
          .filter({ hasText: '読み込み中' })
          .waitFor({ state: 'detached' })
        if (process.env.SCENE_MATRIX && kind === 'php') await matrix(app, win, key)
        if (process.env.SCENE_DIR) await picture(win, path.join(process.env.SCENE_DIR, key + '.png'))
      }
      assert.ok(
        (await win.locator('.statTable tbody tr th button').first().innerText()).startsWith('Studio ')
      )
      await screen('departments')
      await win.locator('.statTable tbody tr th button').first().click()
      await win.locator('.statTable tbody tr th button').filter({ hasText: 'Group ' }).first().waitFor()
      await win.locator('.crumbs button').first().click()
      await win.locator('.statTable tbody tr th button').first().waitFor()
      await win.keyboard.press('Escape')
      await win.locator('[data-id=org]').click()
      await win.locator('.monthCard .figures').first().waitFor()
      await screen('administrator')
      await win.locator('[data-org=usage]').click()
      await win
        .locator('.orgBody .chips button')
        .filter({ hasText: /手順|Playbook/ })
        .click()
      await win.locator('.versionCard').first().waitFor()
      await screen('versions')
      const directory = await win.evaluate(() =>
        window.shikaki.call('directory', { command: { action: 'directory' } })
      )
      assert.equal(directory.people.length, people)
      assert.equal(Math.max(...directory.departments.map((unit) => unit.path.length)), people === 5 ? 1 : 3)
      await win.locator('[data-id=orgMenu]').click()
      await win.locator('.menu [data-id=disconnect]').click()
      await win.locator('[data-id=acceptDecision]').click()
      await win.locator('.joinCard').waitFor()
      await win.locator('[data-id=backToWork]').click()
      await writing(win).fill('Private draft')
      console.log('department drill-down, directory, resume personal OK')
    } finally {
      await app.close()
    }
  } finally {
    child.kill()
  }
}
void (async () => {
  try {
    await measure('php')
    await measure('node')
  } finally {
    fs.rmSync(local, { recursive: true, force: true })
  }
})()
