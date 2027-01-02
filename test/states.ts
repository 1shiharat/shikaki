const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const home = fs.mkdtempSync(path.join((require('node:os') as typeof import('node:os')).tmpdir(), 'views-'))
async function views() {
  const s = require('../dist/main/storage/store.js').open(home + '/studio.db')
  s.project(home)
  require('./fixtureTrust.ts')(s, home)
  s.db.close()
  const app = await (require('playwright') as typeof import('playwright'))._electron.launch({
    args: ['.', '--user-data-dir=' + home],
    env: { ...process.env, SHIKAKI_CLI_PATH: '', SHIKAKI_TEST_AI: '1', HOME: home, SHIKAKI_HOME: home }
  })
  try {
    const w = await app.firstWindow()
    const errors: string[] = []
    w.on('pageerror', (e) => errors.push(e.message))
    w.setDefaultTimeout(20000)
    const click = (id: string) => w.locator('[data-id="' + id + '"]').click()
    await w.locator('aside').waitFor()
    const snapshot = await w.evaluate(() => {
      localStorage.lang = 'ja'
      return window.shikaki.call('state')
    })
    // Exercise the real renderer and preload without requesting OS privileges.
    await app.evaluate(({ ipcMain }, state) => {
      ipcMain.removeHandler('request')
      const calls: { key: string; p: unknown }[] = []
      globalThis.exerciseCalls = calls
      ipcMain.handle('request', (_, key, p) => {
        if (key === 'state') return { ...state, canDictate: true }
        if (key === 'outline') return []
        if (key === 'checkouts') return { list: [], unopened: [] }
        calls.push({ key, p })
        if (key === 'voice') {
          if (calls.filter((c) => c.key === 'voice').length === 1) return 'テスト入力'
          throw Error('Voice')
        }
      })
    }, snapshot)
    await w.reload()
    await w.locator('[data-id=voice]').waitFor()
    const calls = (name: string) =>
      app.evaluate((_, name) => globalThis.exerciseCalls.filter((c) => c.key === name).map((c) => c.p), name)
    assert.equal((await calls('voice')).length, 0)
    await click('voice')
    await writing(w).until((x) => x === 'テスト入力')
    assert.deepEqual(await calls('voice'), [{ lang: 'ja', stop: false }])
    await click('voice')
    await w
      .locator('[role=alert]')
      .getByText(/マイク/)
      .waitFor()
    assert.equal(await writing(w).inputValue(), 'テスト入力')
    assert.equal((await calls('send')).length, 0)
    const finish = () =>
      app.evaluate(({ BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0].webContents.send('event', 'finish', 1)
      })
    await w.evaluate(() => (document.hasFocus = () => false))
    await finish()
    await click('settings')
    const notify = w.locator('.settings-panel [role=switch]').first()
    assert.equal(await notify.isChecked(), false)
    assert.equal((await calls('notify')).length, 0)
    await notify.check()
    await w.waitForFunction(() => JSON.parse(localStorage.options).notify)
    await finish()
    await w.waitForTimeout(500)
    const [told, ...more] = (await calls('notify')) as { sid: number; title: string; message: string }[]
    assert.equal(more.length, 0)
    assert.equal(told.sid, 1)
    assert.ok(told.title && told.message)
    await notify.uncheck()
    await w.evaluate(() => localStorage.removeItem('draft:1'))
    console.log('voice draft, denied access and opt-in notification via mock IPC OK')
    for (const id of ['schedule', 'plugins', 'providers', 'pr'])
      for (const mode of ['empty', 'loading', 'error', 'denied', 'many']) {
        await app.evaluate(
          ({ ipcMain, BrowserWindow }, { snapshot, id, mode }) => {
            BrowserWindow.getAllWindows()[0].setSize(1120, 800)
            ipcMain.removeHandler('request')
            ipcMain.handle('request', async (_, key) => {
              const ids = Array.from(
                { length: mode === 'many' ? 121 : mode === 'empty' ? 0 : 1 },
                (_, i) => i + 1
              )
              if (key === 'outline') return []
              if (key === 'state')
                return {
                  ...snapshot,
                  detected: ids.map((x) => 'CLI ' + x),
                  installed: ids.map((x) => 'Plugin ' + x),
                  jobs: ids.map((id) => ({
                    id,
                    provider: 'local',
                    kind: 'interval',
                    expr: '60',
                    zone: 'UTC',
                    body: 'README'
                  }))
                }
              if (key === 'checkouts') return { list: [], unopened: [] }
              if (key === 'terminals') return []
              if (key === 'due') return [Date.now() + 60000]
              if (key === 'changes') return { branch: 'main', branches: ['main'], files: [], history: [] }
              if (key === 'prDiff') return ''
              if (key === 'pr' && id === 'pr' && mode === 'empty') return null
              if (key === 'pr' && id === 'pr' && ['error', 'denied', 'many'].includes(mode))
                return {
                  number: 12,
                  title: 'Search',
                  state: 'OPEN',
                  url: 'https://example.org/pull/12',
                  statusCheckRollup: ids.map((x) => ({ name: 'Check ' + x, status: 'completed' }))
                }
              if (mode === 'loading') return new Promise((r) => setTimeout(r, 3000))
              if (mode === 'error') throw Error('Timeout')
              if (mode === 'denied') throw Error('EACCES')
            })
          },
          { snapshot, id, mode }
        )
        await w.evaluate((sid) => {
          localStorage.removeItem('area:' + sid)
          localStorage.removeItem('pane:' + sid)
        }, snapshot.t?.id)
        await w.reload()
        await w.locator('aside').waitFor()
        const trigger = !['empty', 'many'].includes(mode)
        if (id === 'schedule') {
          await click(id)
          if (trigger) {
            await w.locator('[name=body]').fill('README')
            await w.locator('.schedule-panel form button.primary').click()
          }
        } else if (id === 'plugins') {
          await click('settings')
          await w.locator('.pageMenu [data-category=plugins]').click()
          if (trigger) await click('importPlugin')
        } else if (id === 'providers') {
          await click('settings')
          await w.locator('.pageMenu [data-id=providers]').click()
          if (trigger) await w.locator('[data-id=probe]').first().click()
        } else {
          await click('git')
          await click('addTab')
          await click('add-pull')
          if (['error', 'denied'].includes(mode)) {
            await w.locator('[data-id=prComment]').fill('Check limits')
            await click('postReview')
            await click('acceptDecision')
          }
        }
        if (mode === 'empty') {
          const empty =
            id === 'schedule'
              ? w.locator('.emptyCard')
              : id === 'plugins'
                ? w.locator('.groupEmpty')
                : id === 'providers'
                  ? w.locator('.providers-panel code')
                  : w.locator('.pullForm')
          await empty.first().waitFor()
          if (id === 'providers') assert.equal(await w.locator('[data-id=probe]').count(), 0)
        } else if (mode === 'loading') {
          const loading =
            id === 'pr' ? w.locator('.blankPane[role=status]') : w.locator('.progressLine[data-on=true]')
          await loading.waitFor({ state: 'attached' })
        } else if (mode === 'many') {
          if (id === 'schedule') {
            const view = w.locator('.pageNav:visible').first()
            await view.waitFor()
            await view.locator('button').last().click()
            assert.match(await view.innerText(), /21–40/)
          } else if (id === 'plugins') {
            assert.equal(await w.locator('.pluginItem').count(), 121)
          } else if (id === 'providers') {
            assert.equal(await w.locator('.providers-panel .provider[data-provider^="CLI "]').count(), 121)
          } else {
            await w.locator('.pullPane .checkRow').first().waitFor()
            assert.equal(await w.locator('.pullPane .checkRow').count(), 121)
          }
        } else {
          const view = w.locator('.toast[data-kind=error]').first()
          await view.waitFor()
          if (mode === 'error') assert.match(await view.innerText(), /再試行/)
          if (mode === 'denied') assert.match(await view.innerText(), /権限/)
        }
        if (process.env.SCENE_DIR)
          await picture(w, path.join(process.env.SCENE_DIR, id + '-' + mode + '.png'))
        console.log(id, mode)
      }
    assert.deepEqual(errors, [])
  } finally {
    await app.close()
  }
}
views()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => fs.rmSync(home, { recursive: true, force: true }))
