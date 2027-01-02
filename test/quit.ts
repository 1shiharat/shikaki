const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs'),
  assert = require('node:assert/strict')
async function quit() {
  const home = fs.mkdtempSync((require('node:os') as typeof import('node:os')).tmpdir() + '/quit-')
  const root = home + '/Studio'
  const launch = () =>
    _electron.launch({
      args: ['.', '--user-data-dir=' + home, '--disable-background-networking'],
      env: { ...process.env, HOME: home, SHIKAKI_HOME: home, SHIKAKI_CLI_PATH: home }
    })
  let app: import('playwright').ElectronApplication | undefined
  try {
    fs.mkdirSync(root)
    fs.writeFileSync(root + '/notes.txt', 'start')
    const s = require('../dist/main/storage/store.js').open(home + '/studio.db')
    const sid = s.project(fs.realpathSync(root))
    require('./fixtureTrust.ts')(s, fs.realpathSync(root))
    s.db.close()
    app = await launch()
    const w = await app.firstWindow()
    w.setDefaultTimeout(20000)
    const call: import('../shared/ipc').Bridge['call'] = require('./fixtures.ts').bridge(w)
    const click = (name: string) => w.locator('[data-id=' + name + ']').click()
    const id = (
      await call('artifacts', { sid, save: { title: 'Memo.txt', language: 'txt', body: 'memo', version: 1 } })
    ).document!.id
    await click('files')
    await w.locator('.explorer button[title="notes.txt"]').first().click()
    const edit = async () => {
      await w.locator('.editorPane .cm-content').press('End')
      await w.locator('.editorPane .cm-content').pressSequentially('!')
      await w.locator('[role=tab][aria-selected=true] .editedDot').waitFor()
    }
    await edit()
    await click('artifacts')
    await w.locator('[data-id=artifactShelf] [data-id=openArtifact]').filter({ hasText: 'Memo.txt' }).click()
    await click('render')
    await edit()
    const closeWindow = () => app!.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
    await closeWindow()
    await w.locator('[data-id=quitDialog] li').nth(1).waitFor()
    if (process.env.SCENE_DIR) await picture(w, process.env.SCENE_DIR + '/quit.png')
    assert.match(await w.locator('[data-id=quitDialog] li').first().innerText(), /notes\.txt/)
    assert.match(await w.locator('[data-id=quitDialog] li').nth(1).innerText(), /Memo\.txt/)
    await click('cancelQuit')
    assert.equal(fs.readFileSync(root + '/notes.txt', 'utf8'), 'start')
    fs.writeFileSync(root + '/notes.txt', 'external')
    await closeWindow()
    await click('saveQuit')
    await w.locator('[data-id=quitDialog] .notice[role=alert]').waitFor()
    assert.equal(fs.readFileSync(root + '/notes.txt', 'utf8'), 'external')
    fs.writeFileSync(root + '/notes.txt', 'start')
    await Promise.all([app.waitForEvent('close', { timeout: 30000 }), click('saveQuit')])
    app = await launch()
    const next: import('../shared/ipc').Bridge['call'] = require('./fixtures.ts').bridge(
      await app.firstWindow()
    )
    assert.equal((await next('artifacts', { sid, id })).document?.body, 'memo!')
    assert.equal(fs.readFileSync(root + '/notes.txt', 'utf8'), 'start!')
    const restarted = await app.firstWindow()
    restarted.setDefaultTimeout(20000)
    await restarted.locator('.workArea').waitFor()
    if (!(await restarted.locator('[data-id=artifacts]').isVisible()))
      await restarted.locator('[data-id=treeToggle]').click()
    await restarted.locator('[data-id=artifacts]').click()
    await restarted
      .locator('[data-id=artifactShelf] [data-id=openArtifact]')
      .filter({ hasText: 'Memo.txt' })
      .click()
    const versions = restarted.locator('[data-id=version]')
    await versions.selectOption('1')
    await restarted
      .locator('.editorPane .rendered pre')
      .filter({ hasText: /^memo$/ })
      .waitFor()
    assert.equal(await versions.inputValue(), '1')
    if (!(await restarted.locator('.explorer button[title="notes.txt"]').isVisible()))
      await restarted.locator('[data-id=treeToggle]').click()
    await restarted.locator('.explorer button[title="notes.txt"]').first().click()
    await restarted.locator('.editorPane .cm-content').press('End')
    await restarted.locator('.editorPane .cm-content').pressSequentially('discard')
    await restarted.locator('[role=tab][aria-selected=true] .editedDot').waitFor()
    await app.evaluate(({ app }) => app.quit())
    await restarted.locator('[data-id=quitDialog]').waitFor()
    assert.equal(
      await restarted.locator('[data-id=quitDialog] li').count(),
      1,
      'viewing #1 must not dirty an artifact'
    )
    await Promise.all([
      app.waitForEvent('close', { timeout: 30000 }),
      restarted.locator('[data-id=saveQuit]').click()
    ])
    app = await launch()
    const last = await app.firstWindow()
    last.setDefaultTimeout(20000)
    const read: import('../shared/ipc').Bridge['call'] = require('./fixtures.ts').bridge(last)
    const latest = (await read('artifacts', { sid, id })).document!
    assert.equal(latest.version, 2)
    assert.equal(latest.body, 'memo!')
    await last.locator('.workArea').waitFor()
    if (!(await last.locator('[data-id=artifacts]').isVisible()))
      await last.locator('[data-id=treeToggle]').click()
    await last.locator('[data-id=artifacts]').click()
    await last
      .locator('[data-id=artifactShelf] [data-id=openArtifact]')
      .filter({ hasText: 'Memo.txt' })
      .click()
    await last.locator('[data-id=version]').selectOption('1')
    await last
      .locator('.editorPane .rendered pre')
      .filter({ hasText: /^memo$/ })
      .waitFor()
    await last.locator('[data-id=render]').click()
    await last.locator('.editorPane .cm-content').press('End')
    await last.locator('.editorPane .cm-content').pressSequentially('edited')
    await last.locator('[role=tab][aria-selected=true] .editedDot').waitFor()
    await app.evaluate(({ app }) => app.quit())
    await last.locator('[data-id=quitDialog] li').filter({ hasText: 'Memo.txt' }).waitFor()
    await Promise.all([
      app.waitForEvent('close', { timeout: 30000 }),
      last.locator('[data-id=discardQuit]').click()
    ])
    app = undefined
    assert.equal(fs.readFileSync(root + '/notes.txt', 'utf8'), 'start!discard')
    console.log('Viewing an old revision preserves the latest revision. Editing it blocks quit.')
    console.log(
      'Window close, conflict protection, restart with a file and artifact, and app quit with discard OK'
    )
  } finally {
    if (app) {
      for (const page of app.windows())
        await page
          .evaluate(() => {
            window.onbeforeunload = null
          })
          .catch(() => {})
      await app.close().catch(() => {})
    }
    fs.rmSync(home, { recursive: true, force: true })
  }
}
quit().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
