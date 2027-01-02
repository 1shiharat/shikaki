const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const until = require('../test/until.ts')
const { noteLayer, writeNote } = require('./noteLayer.ts') as import('./noteLayer').NoteLayers
const { execFileSync } = require('node:child_process'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path')
async function exercise(
  app: import('playwright').ElectronApplication,
  w: import('playwright').Page,
  root: string,
  tmp: string
) {
  const test: import('../shared/ipc').Bridge['call'] = require('./fixtures.ts').bridge(w)
  for (const [k, p] of [
    ['read', { sid: 1, file: '../profile/studio.db' }],
    ['__proto__', {}],
    ['terminal', { sid: 1, pane: 0, cmd: 'bad' }],
    ['preview', { sid: 1, url: 'file:///' }],
    ['update', { url: 'javascript:bad', open: true }],
    ['configure', { provider: 'OpenAI', url: 'http://example.org', key: '', models: [] }]
  ] as const) {
    await assert.rejects(
      w.evaluate(
        ([key, value]) => window.shikaki.call(key as import('../shared/ipc').Action, value as never),
        [k, p] as const
      )
    )
  }
  assert.equal(await w.evaluate(() => typeof window.require), 'undefined')
  const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.invalid')
  git('add', 'hello.txt')
  git('commit', '-qm', 'Start')
  fs.writeFileSync(root + '/hello.txt', 'Hello from the workspace\n')
  await test('branch', { sid: 1, branch: 'review', create: true })
  assert.match((await test('git', { sid: 1 })).diff, /workspace/)
  await w.locator('[data-id=git]').click()
  await w.locator('.changesPane .patch .plus').first().waitFor()
  await picture(w, path.join(tmp, 'git.png'))
  await test('commit', { sid: 1, message: 'Update' })
  assert.equal(git('log', '-1', '--format=%s'), 'Update')
  const choose = async (file: string) =>
    app.evaluate(({ dialog }, p) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] })
    }, file)
  const project = (await test('state')).t!.project
  const options = await test('treeOptions', { project })
  assert.ok(options.branches.includes('review'))
  const created = await test('startTree', {
    project,
    branch: 'side',
    base: 'review',
    access: 'read',
    agents: [{ provider: 'local', model: '', effort: '' }]
  })
  assert.equal(created.length, 1)
  assert.equal((await test('state')).projects.length, 2)
  const checkouts = await test('checkouts', {})
  assert.equal(checkouts.list.length, 2)
  assert.equal(checkouts.list.find((x) => x.main)?.branch, 'review')
  const child = checkouts.list.find((x) => x.branch === 'side')
  if (!child) throw Error('worktree not found')
  assert.equal(child.main, false)
  await test('select', { sid: 1 })
  await w.reload()
  await w.locator('button[data-mode=development]').click()
  await w.locator('.sideRow.checkout button.rowMain').filter({ hasText: 'side' }).click()
  await until(
    w,
    async (root: string) => (await window.shikaki.call('state')).t?.root === root,
    fs.realpathSync(child.root)
  )
  await w.locator('.sideRow.checkout button.rowMain').filter({ hasText: 'review' }).click()
  await until(w, async () => (await window.shikaki.call('state')).t?.id === 1)
  await assert.rejects(test('openTree', { project, path: '..' }))
  const review = await test('treeReview', { project: child.project })
  assert.equal(review.branch, 'side')
  assert.deepEqual(review.changes, [])
  const untracked = path.join(child.root, 'unsaved.txt')
  fs.writeFileSync(untracked, 'keep')
  await assert.rejects(test('treeRemove', { project: child.project, token: review.token, discard: false }))
  assert.ok(fs.existsSync(untracked))
  const dirty = await test('treeReview', { project: child.project })
  assert.ok(dirty.changes.includes('unsaved.txt'))
  await assert.rejects(test('treeRemove', { project: child.project, token: dirty.token, discard: false }))
  assert.ok(fs.existsSync(untracked))
  fs.unlinkSync(untracked)
  await w.reload()
  await w.locator('button[data-mode=development]').click()
  const sideRow = w.locator('.sideRow.checkout').filter({ hasText: 'side' })
  await sideRow.hover()
  await sideRow.locator('[data-id=checkoutMenu]').click()
  await w.locator('.menu [data-id=removeTree]').click()
  await w.locator('[data-id=removeTreeDialog]').waitFor()
  await w.locator('[data-id=confirmRemoveTree]').click()
  await until(
    w,
    async () =>
      (await window.shikaki.call('checkouts', {})).list.filter((x) => x.state === 'ready').length === 1
  )
  assert.equal(fs.existsSync(child.root), false)
  await w.locator('button[data-mode=chat]').click()
  await choose(path.resolve('examples/count.json'))
  const ext = await test('importJson', { kind: 'plugin' })
  if (!ext || !('name' in ext)) throw Error('missing plugin')
  await assert.rejects(test('transform', { name: ext.name, input: 'xyz' }))
  await test('approve', { name: ext.name })
  assert.equal(await test('transform', { name: ext.name, input: 'xyz' }), '3')
  await test('remove', { name: ext.name })
  await choose(root + '/hello.txt')
  const files = await test('attach', { sid: 1 })
  assert.equal(files?.length, 1)
  const server = (require('node:http') as typeof import('node:http')).createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html')
    res.end('<button id="example">Preview</button>')
  })
  await new Promise<void>((ok) => server!.listen(0, '127.0.0.1', ok))
  try {
    const port = (server.address() as import('node:net').AddressInfo).port
    // PowerShell suggests lines of earlier runs while one is typed, so their ports may be seen there as well.
    const powershell = process.platform === 'win32'
    if (!powershell) assert.deepEqual(await test('ports', { sid: 1 }), [])
    await test('terminal', { sid: 1, pane: 1 })
    await test('input', { sid: 1, pane: 1, value: 'echo http://localhost:' + port + '/\r' })
    await until(
      w,
      async (port: number) => (await window.shikaki.call('ports', { sid: 1 })).includes(port),
      port
    )
    assert.deepEqual((await test('ports', { sid: 1 })).slice(powershell ? -1 : 0), [port])
    await test('kill', { sid: 1, pane: 1 })
    await w.locator('[data-id=preview]').click()
    await w.locator('.browserPane .browser-url').fill('http://127.0.0.1:' + port)
    await w.locator('.browserPane .browser-url').press('Enter')
    await w.locator('.browserSurface[data-live=true]').waitFor()
    const isolated = await app.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]
      const view = win.contentView.children[0] as Electron.WebContentsView | undefined
      if (!view) throw Error('missing preview view')
      return {
        shikaki: await view.webContents.executeJavaScript('typeof window.shikaki'),
        require: await view.webContents.executeJavaScript('typeof window.require')
      }
    })
    assert.equal(isolated.shikaki, 'undefined')
    assert.equal(isolated.require, 'undefined')
    await w.locator('[data-id=pickElement]').click()
    await w.locator('[data-id=pickElement][aria-pressed=true]').waitFor()
    const spot = await app.evaluate(({ BrowserWindow }) => {
      const view = BrowserWindow.getAllWindows()[0].contentView.children[0] as Electron.WebContentsView
      return view.webContents.executeJavaScript(
        '(() => { const r = document.querySelector("button").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()'
      ) as Promise<{ x: number; y: number }>
    })
    const layer = await noteLayer(app)
    await writeNote(layer, spot, 'Larger')
    await layer.locator('[data-id=note-hand]').click()
    await writing(w).until((x) => x.includes('#example'))
    await test('closeBrowser', { sid: 1 })
  } finally {
    server.close()
  }
  await test('fork', { sid: 1, until: 1 })
  const data = await test('state')
  assert.equal(data.messages.length, 1)
  await test('select', { sid: 1 })
  await app.evaluate(
    ({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ filePath: file, canceled: false })
    },
    path.join(tmp, 'thread.md')
  )
  await test('export', { sid: 1 })
  assert.match(fs.readFileSync(path.join(tmp, 'thread.md'), 'utf8'), /hello.txt/)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(900, 650))
  await w.locator('[data-id=settings]').click()
  await w.locator('.settings-panel').waitFor()
  for (const lang of ['en', 'zh-CN', 'zh-TW', 'ko', 'es', 'fr', 'de', 'pt-BR', 'ja']) {
    await w.locator('[data-id=locale]').selectOption(lang)
    await w.waitForFunction((l) => document.documentElement.lang === l, lang)
    assert.ok(
      await w.evaluate(
        () => document.body.scrollWidth <= innerWidth && document.body.scrollHeight <= innerHeight
      ),
      lang
    )
    if (lang === 'de') await picture(w, path.join(tmp, 'de.png'))
  }
  await w.locator('[data-id=backToWork]').click()
  console.log('Desktop, preview isolation, Git and 9 locales OK')
}
module.exports = { exercise }
