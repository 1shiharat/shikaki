const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process') as typeof import('node:child_process')
const { pdf } = require('./samplePdf.ts') as { pdf: (hex: string) => Buffer }
const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
const { connection } =
  require('../dist/shared/integrations/catalog') as typeof import('../shared/integrations/catalog')
const { initial } = require('../dist/core/inbox/rooms') as typeof import('../core/inbox/rooms')

async function macTerminal(
  w: import('playwright').Page,
  project: string,
  screen: (name: string) => Promise<void>
) {
  const panel = w.locator('.terminalPane').first()
  const rows = panel.locator('.xterm-rows')
  const ready = () => panel.locator('.xterm.focus').waitFor()
  const displayed = (text: string) => rows.filter({ hasText: text }).waitFor()
  const read = (file: string) => fs.readFileSync(path.join(project, file), 'utf8').trim()
  const run = async (value: string) => {
    const input = panel.locator('.xterm textarea')
    await input.focus()
    await input.pressSequentially(value, { delay: 8 })
    await input.press('Enter')
  }
  const reconnect = async () => {
    const old = await panel.locator('.xterm').elementHandle()
    const direct = panel.locator('[data-id=reconnect]')
    if (await direct.isVisible()) await direct.click()
    else {
      await panel.locator('[data-id=terminalMenu]').click()
      await w.locator('[data-id=termAgain]').click()
    }
    await w.waitForFunction((node) => !node.isConnected, old)
    await ready()
  }
  const toggle = w.locator('[data-id=terminal]').first()
  await toggle.click()
  await ready()
  await run('echo $$ > pid; tag=ready')
  await run('printf \'pack-%s\\n\' "$tag" > check; cat check')
  await displayed('pack-ready')
  assert.equal(read('check'), 'pack-ready')
  assert.match(read('pid'), /^\d+$/)
  await reconnect()
  await displayed('pack-ready')
  await run('echo $$ > same; echo still-$tag')
  await displayed('still-ready')
  assert.equal(read('same'), read('pid'))
  await screen('packaged-terminal')
  await run('exit')
  await panel.locator('[data-id=reconnect]').waitFor()
  await reconnect()
  await run("echo $$ > next; printf 'fresh-%s\\n' shell")
  await displayed('fresh-shell')
  assert.notEqual(read('next'), read('pid'))
  await run('exit')
  await panel.locator('[data-id=reconnect]').waitFor()
  await toggle.click()
  await panel.waitFor({ state: 'hidden' })
  console.log('macOS package shell, file, output, live reconnect and new process OK')
}

/** The reader of documents is a file of its own, with tables beside it that a package can lose. */
async function readsDocuments(w: import('playwright').Page, project: number) {
  const data = [...pdf('93fa967b8cea82cc8e9197bf')]
  const { sources, unread } = await w.evaluate(
    ({ project, data }) =>
      window.shikaki.call('place', {
        project,
        command: { do: 'upload', name: 'words.pdf', data: new Uint8Array(data) }
      }),
    { project, data }
  )
  assert.deepEqual(unread ?? [], [])
  assert.deepEqual(
    sources.map((x) => [x.title, x.state, x.size]),
    [['words.pdf', 'ready', '日本語の資料'.length]]
  )
  await w.evaluate(
    ({ project, id }) => window.shikaki.call('place', { project, command: { do: 'drop', id } }),
    { project, id: sources[0].id }
  )
  console.log('Package reads documents OK')
}

async function exercise() {
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'studio-'))
  const home = path.join(tmp, 'profile')
  fs.mkdirSync(home)
  const db = open(path.join(home, 'studio.db'))
  const project = path.join(tmp, 'Studio')
  fs.mkdirSync(project)
  if (process.env.SCENE_DIR) fs.writeFileSync(path.join(project, 'README.md'), '# Studio\n')
  const sid = db.project(project)
  const place = Number(db.thread(sid).project)
  require('./fixtureTrust.ts')(db, project)
  db.run('update threads set title=? where id=?', 'Improve keyboard navigation', sid)
  const accounts = (['slack', 'github', 'gmail'] as const).map((service, i) => ({
    id: crypto.randomUUID(),
    organization: '',
    scope: '',
    next: 0,
    config: connection.parse({
      service,
      name: ['Design', 'Review', 'Studio'][i],
      target: 'Example',
      allowWrite: i === 0
    })
  }))
  db.set('accounts', accounts)
  for (const [i, account] of accounts.entries()) {
    db.set('letters:' + account.id, [
      {
        id: '1',
        sender: ['River', 'Sky', 'Morgan'][i],
        recipient: 'Example',
        subject: i === 2 ? 'Release checklist' : 'Keyboard navigation',
        at: Date.now() - i * 360000,
        body: [
          'Can we test the focus order before merging?',
          'I added a keyboard-only test for the dialog.',
          'The new build is ready for review.'
        ][i],
        link: '',
        unread: true
      }
    ])
  }
  db.set('Anthropic', { url: 'https://api.anthropic.com/v1/messages', secret: 'x' })
  db.db.close()
  const executablePath = process.env.TEST_PACKAGE
  const checkTerminal = !!executablePath && process.platform === 'darwin'
  if (checkTerminal) process.env.SHELL = '/bin/sh'
  const packaged = require('./packaged.ts') as import('./packaged').LaunchPackage
  const dev = executablePath
    ? null
    : await _electron.launch({
        args: ['.', '--user-data-dir=' + home, '--disable-background-networking'],
        env: {
          ...process.env,
          SHIKAKI_CLI_PATH: '',
          SHIKAKI_TEST_AI: '1',
          HOME: tmp,
          SHIKAKI_HOME: home,
          LANG: 'ja_JP.UTF-8'
        }
      })
  const app = dev ?? (await packaged(executablePath!, tmp, home))
  try {
    const w = await app.firstWindow()
    w.setDefaultTimeout(20000)
    w.on('pageerror', console.error)
    const click = (k: string) =>
      w
        .locator('[data-id="' + k + '"]')
        .first()
        .click()
    const matrix: import('./matrix').Matrix = require('./matrix.ts').matrix
    const screen = async (name: string) => {
      if (dev && process.env.SCENE_MATRIX) await matrix(dev, w, name)
      if (process.env.SCENE_DIR) await picture(w, path.join(process.env.SCENE_DIR, name + '.png'))
    }
    if (dev) {
      await require('./fixtures.ts').memoryVault(dev)
      await dev.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1230, 802))
    }
    await writing(w).waitFor()
    // The sample services do not exist, so the documentation images leave the automatic reading off.
    if (process.env.SCENE_DIR) await w.evaluate(() => localStorage.setItem('poll', 'off'))
    await screen('home')
    if (dev && process.env.SCENE_DIR) {
      await click('modelPicker')
      await w.locator('[data-route=Anthropic]').click()
      await w.locator('[data-owner=Anthropic]').first().waitFor()
      await screen('model-picker')
      await w.keyboard.press('Escape')
      await click('chatSchedule')
      await click('quickAdd')
      const jobs = w.locator('#chatJobs')
      await jobs.locator('[role=group] button').nth(1).click()
      await jobs.locator('.quickWeek button').nth(1).click()
      await jobs.locator('.quickWeek button').nth(4).click()
      await jobs.locator('textarea').fill('Review changes to keyboard navigation.')
      await screen('chat-schedule')
      await w.keyboard.press('Escape')
      await w.evaluate(async () => {
        const state = await window.shikaki.call('state')
        await window.shikaki.call('artifacts', {
          sid: state.t!.id,
          save: {
            title: 'Review.md',
            version: 1,
            language: 'md',
            body: '## Keyboard navigation\n\n- Tab moves between controls.\n- Escape returns to the conversation.'
          }
        })
      })
      await click('files')
      await w.locator('.fileRow').filter({ hasText: 'README.md' }).click()
      await w.locator('.tabStrip [role=tab]').filter({ hasText: 'README.md' }).waitFor()
      await click('artifacts')
      await w
        .locator('[data-id=artifactShelf] [data-id=openArtifact]')
        .filter({ hasText: 'Review.md' })
        .click()
      await w.locator('.rendered h3').filter({ hasText: 'Keyboard navigation' }).waitFor()
      await screen('artifact')
      await click('files')
    }
    if (checkTerminal) await macTerminal(w, project, screen)
    if (checkTerminal)
      execFileSync(path.join(path.dirname(executablePath!), '../Resources/dictate'), ['--check'])
    if (executablePath) await readsDocuments(w, place)
    if (dev) {
      await w.evaluate(async () => {
        const state = await window.shikaki.call('state')
        await window.shikaki.call('configure', {
          provider: 'Google',
          url: state.apis.Google,
          key: 'demo-key',
          models: ['demo']
        })
      })
      await w.reload()
      await writing(w).waitFor()
    }
    await writing(w).fill('Keep this')
    await w.locator('button[data-mode=inbox]').click()
    await w.locator('.mailLetter').first().waitFor()
    assert.equal(await w.locator('.mailLetter').count(), 2)
    assert.ok(await w.locator('.mailRow[data-active=true] [data-provider=slack]').isVisible())
    await w.locator('[data-filter=unneeded]').click()
    await w.locator('#contactList [data-provider=gmail]').waitFor()
    await w.locator('[data-filter=needed]').click()
    await click('contactMenu')
    await click('quoteContact')
    assert.match(await writing(w).inputValue(), /Keep this[\s\S]*Can we test/)
    await writing(w).fill('')
    await w.locator('button[data-mode=inbox]').click()
    await w.locator('.mailLetter').first().waitFor()
    await click('contactMenu')
    await click('splitTopic')
    await w.waitForFunction(() => document.querySelectorAll('.mailLetter').length === 1)
    await click('contactMenu')
    assert.equal(await w.locator('.menu [data-id=splitTopic]').count(), 0)
    await click('joinTopic')
    await w.locator('[data-id=joinDialog] button').filter({ hasText: 'Keyboard navigation' }).click()
    await w.waitForFunction(() => document.querySelectorAll('.mailLetter').length === 2)
    const draft = w.locator('[data-id=replyText]')
    await draft.fill('I will check the dialog and confirm the tab order.')
    await draft.blur()
    await w.locator('.savedMark').waitFor()
    if (dev) {
      await click('replyAI')
      await w.locator('.menu button').filter({ hasText: 'Google' }).click()
      await w.locator('.replyModel').fill('demo')
      await click('makeDraft')
      const request = w.locator('[data-id=aiPreview]')
      await request.waitFor()
      assert.match(await w.locator('[data-id=consentDialog]').innerText(), /models\/demo/)
      assert.match(await request.innerText(), /confirm the tab order/)
      assert.doesNotMatch(await request.innerText(), /keyboard-only test/)
      await w.keyboard.press('Escape')
      await request.waitFor({ state: 'detached' })
    }
    await click('reviewReply')
    const preview = w.locator('[data-id=sendDialog]')
    await preview.waitFor()
    assert.equal(await preview.locator('bdi').innerText(), 'Example')
    assert.equal(await preview.locator('pre').innerText(), await draft.inputValue())
    await screen('reply')
    await click('cancelReply')
    await preview.waitFor({ state: 'detached' })
    await draft.fill('I will test the dialog again.')
    await draft.blur()
    await w.locator('.savedMark').waitFor()
    await click('inboxMenu')
    await click('pauseReplies')
    await w.locator('.mailAlert:not([data-kind=bad])').waitFor()
    await click('inboxMenu')
    assert.equal(await w.locator('.menu [data-id=pauseReplies]').getAttribute('aria-checked'), 'true')
    await click('pauseReplies')
    await w.locator('.mailAlert:not([data-kind=bad])').waitFor({ state: 'detached' })
    await w.locator('button[data-mode=chat]').click()
    await w.locator('button[data-mode=inbox]').click()
    await draft.waitFor()
    assert.equal(await draft.inputValue(), 'I will test the dialog again.')
    await screen('inbox')
    const search = w.locator('#contactList input[type=search]')
    await search.fill('navigation')
    await w.locator('[data-id=threadMatch]').waitFor()
    await search.fill('Rivさんから連絡が来たから続きをお願い')
    await search.press('Enter')
    assert.equal(await w.locator('.mailroom').count(), 1)
    await search.fill('Riverさんから連絡が来たから続きをお願い')
    await search.press('Enter')
    await writing(w).waitFor()
    await w.locator('.toast .toastAction').first().click()
    await w.waitForFunction(async (expected) => (await window.shikaki.call('state')).t?.id === expected, sid)
    await w.locator('button[data-mode=inbox]').click()
    await search.fill('River さんから連絡')
    await w.locator('.mailRow').first().click()
    await draft.waitFor()
    await w.reload()
    await w.locator('button[data-mode=inbox]').click()
    await draft.waitFor()
    assert.match(await draft.inputValue(), /dialog/)
    await click('inboxMenu')
    await w.locator('.menu [data-id=connectors]').click()
    await w.locator('[data-service=slack]').click()
    await w.locator('[data-id=connectDialog] form').waitFor()
    await w.locator('[data-id=connectDialog] .unfoldLine').click()
    const mapping = w.locator('[data-id=mapFields]')
    const textPath = mapping.locator('[data-path="4"]')
    assert.equal(await textPath.inputValue(), 'text')
    await textPath.fill('message.text')
    await mapping.locator('button').waitFor()
    await w.keyboard.press('Escape')
    await click('cancelDecision')
    assert.equal(await textPath.inputValue(), 'message.text')
    await mapping.locator('button').click()
    assert.equal(await textPath.inputValue(), 'text')
    await screen('connectors')
    await w.keyboard.press('Escape')
    if (await w.locator('[data-id=acceptDecision]').isVisible()) await click('acceptDecision')
    await w.locator('[data-id=connectDialog]').waitFor({ state: 'detached' })
    await click('backToWork')
    await w.locator('button[data-mode=chat]').click()
    await click('chatMenu')
    await w.locator('.menu [data-id=work]').click()
    if (await w.locator('[data-id=workRequest]').isVisible()) {
      await w.locator('[data-id=workRequest]').fill('Improve keyboard navigation')
      await w.locator('.workForm button.primary').first().click()
    }
    await w.locator('[data-id=workText]').fill('Keyboard-only navigation · 4 checks passed')
    await click('addEvidence')
    await w.locator('.workPanel article.proof').waitFor()
    await w.locator('[data-id=workResult]').fill('Focus returns to the button on close.')
    await screen('work')
    await click('submitWork')
    await click('approveWork')
    await w.locator('.workPanel .approvedBy').waitFor()
    await click('handOver')
    await w.locator('[data-id=handOverDialog]').waitFor()
    if (process.env.SCENE_DIR) {
      const note = w.locator('[data-id=handOverDialog] textarea')
      await note.nth(1).fill('Tab order works in every dialog. The menu still needs a check.')
      await note.nth(2).fill('Focus returns to the button on close.')
      await note.nth(3).fill('Should Escape also close the menu?')
      await note.nth(4).fill('src/dialog.ts')
    }
    const check = w.locator('[data-id=handOverDialog] .proof')
    assert.match(await check.innerText(), /4 checks passed/)
    await check.locator('input').uncheck()
    assert.equal(await check.getAttribute('data-off'), 'true')
    await check.locator('input').check()
    await screen('handoff')
    await w.keyboard.press('Escape')
    if (await w.locator('[data-id=acceptDecision]').isVisible()) await click('acceptDecision')
    await w.locator('[data-id=handOverDialog]').waitFor({ state: 'detached' })
    await click('settings')
    await w.locator('.pageMenu [data-id=library]').click()
    await click('makeItem')
    await click('make-skill')
    const editor = w.locator('[data-id=itemEditor]')
    await editor.locator('[name=itemName]').fill('Keyboard check')
    await editor.locator('[name=itemBody]').fill('Verify focus order with Tab and Shift+Tab.')
    await click('makeSkill')
    // A skill is a folder from the beginning, so it opens as one.
    await w.locator('[data-id=skillPage]').waitFor()
    await click('skillBack')
    const card = w.locator('.shelfCard').filter({ hasText: 'Keyboard check' })
    await card.waitFor()
    await screen('library')
    await card.locator('.shelfOpen').click()
    await click('useSkill')
    const composer = writing(w)
    await composer.waitFor()
    // It goes along beside the words and leaves them alone.
    const after = await composer.inputValue()
    const chip = w.locator('main .composer .skillChip').filter({ hasText: 'Keyboard check' })
    await chip.waitFor()
    await chip.locator('button').click()
    await click('settings')
    await w.locator('.pageMenu [data-id=library]').click()
    await w.locator('.shelfCard [data-id=useSkillCard]').first().click()
    await composer.waitFor()
    await chip.waitFor()
    assert.equal(await composer.inputValue(), after)
    await w.locator('button[data-mode=inbox]').click()
    await w.locator('.mailLetter').first().waitFor()
    await click('startWork')
    await writing(w).waitFor()
    await click('chatMenu')
    await w.locator('.menu [data-id=work]').click()
    await click('openSource')
    await w.locator('.mailLetter').first().waitFor()
    await click('startWork')
    await writing(w).waitFor()
    assert.equal(
      await w.evaluate(
        async () => (await window.shikaki.call('state')).threads.filter((t) => !t.archived).length
      ),
      2
    )
    console.log('Inbox, offline draft, accounts and evidence OK', initial.stage)
  } finally {
    await app.close()
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}
exercise().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
