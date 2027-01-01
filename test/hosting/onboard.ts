const picture = require('../picture.ts')
const fs = require('node:fs') as typeof import('node:fs')
const { _electron } = require('playwright') as typeof import('playwright')
const assert = require('node:assert/strict')
async function onboard(url: string, claim: string, bootstrap: string, tmp: string) {
  const home = fs.mkdtempSync(tmp + '/empty-')
  const project = home + '/Studio'
  fs.mkdirSync(project)
  fs.writeFileSync(project + '/hello.txt', 'Hello')
  const app = await _electron.launch({
    args: ['.', '--user-data-dir=' + home, '--disable-background-networking'],
    env: { ...process.env, HOME: home, SHIKAKI_HOME: home, SHIKAKI_CLI_PATH: home }
  })
  try {
    await require('../fixtures.ts').memoryVault(app)
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ filePaths: [folder], canceled: false })
    }, project)
    const page = await app.firstWindow()
    page.setDefaultTimeout(16000)
    page.on('pageerror', (error) => console.error(error.message))
    const byId = (name: string) => page.locator('[data-id=' + name + ']')
    const field = (name: string) => page.locator('[name=' + name + ']')
    await byId('join').click()
    await page.locator('.guidedJoin').waitFor()
    if (process.env.SCENE_DIR && claim) await picture(page, process.env.SCENE_DIR + '/invitation.png')
    if (!claim) {
      await byId('adminGuide').click()
      await field('bootstrap').waitFor()
    }
    await field('url').fill(url)
    await page.locator('[value=check]').click()
    await page.locator('[role=status][data-ok=true]').filter({ hasText: 'v1' }).waitFor()
    if (claim) await field('invite').fill(claim)
    else {
      await field('bootstrap').fill(bootstrap)
      await field('name').fill('Orbit')
      await field('person').fill('Owner')
    }
    await page.locator('[value=register]').click()
    await byId('guideOpen').click()
    await byId('trustFolder').click()
    await byId('teamStep').click()
    await page.locator('.org-panel').waitFor()
    {
      await byId('setupLogin').click()
      await byId('loginSettings').waitFor()
      assert.equal(await field('required').isChecked(), true)
      assert.equal(await byId('loginSettings').locator('[name=days]').inputValue(), '7')
      assert.equal(await byId('loginSettings').locator('[name=mode]').inputValue(), 'approval')
      await field('required').uncheck()
      await byId('loginSettings')
        .locator('small')
        .filter({ hasText: /招待だけ|Invite-only/ })
        .waitFor()
      await field('required').check()
      assert.ok(await byId('enableLogin').isDisabled())
      assert.ok(await byId('testLogin').isDisabled())
      await byId('oidc').click()
      await field('issuer').waitFor()
      await byId('microsoft').click()
      await field('issuer').waitFor({ state: 'detached' })
      await byId('google').click()
      if (process.env.SCENE_DIR) await picture(byId('loginSettings'), process.env.SCENE_DIR + '/login.png')
      await byId('setupLogin').click()
      await page.locator('.pageView [data-id=teamStep]').click()
    }
    // A loaded report must not cover the remaining guide controls.
    await page.locator('[data-org=team][aria-current=page]').waitFor()
    await page.locator('.peoplePage').waitFor({ state: 'attached' })
    await page.locator('.pageView [data-id=teamStep]').click()
    await page.locator('[data-org=policy][aria-current=page]').waitFor()
    await page.locator('.org-panel').waitFor()
    await byId('orgMenu').waitFor()
    await page.locator('.pageMenu [data-category=theme]').click()
    await byId('locale').selectOption('en')
    const current = await page.evaluate(() => window.shikaki.call('state'))
    assert.equal(current.org!.name, 'Orbit')
    assert.equal(current.org!.access, 'owner')
    assert.equal(current.org!.consent, false)
    if (claim) {
      await page.locator('.pageMenu [data-id=library]').click()
      await page.locator('.library-panel').waitFor()
    }
    await page.locator('.pageMenu [data-id=connectors]').click()
    await page.locator('[data-service=slack]').click()
    const connect = byId('connectDialog')
    await connect.waitFor()
    await connect.locator('.unfoldLine').click()
    await connect.locator('[data-path="4"]').fill('event.text')
    await connect.locator('[name=target]').fill('Studio')
    const preset = byId('preset')
    await preset.locator('details summary').click()
    await preset.locator('select').selectOption('')
    await preset.getByRole('button', { name: 'Save as template', exact: true }).click()
    await connect.locator('[name=target]').fill('')
    await connect.locator('[data-path="4"]').fill('other')
    await preset.getByRole('button', { name: 'Fill fields' }).click()
    assert.equal(await connect.locator('[name=target]').inputValue(), 'Studio')
    assert.equal(await connect.locator('[name=org]').isChecked(), true)
    assert.equal(await connect.locator('[data-path="4"]').inputValue(), 'event.text')
    if (claim) {
      assert.equal(await connect.locator('[name=secret]').count(), 0)
      assert.equal(await connect.locator('[name=key]').count(), 0)
      assert.equal(await connect.locator('.segments button').first().getAttribute('aria-pressed'), 'true')
    }
    if (process.env.SCENE_DIR) await picture(page, process.env.SCENE_DIR + '/presets.png')
    await page.keyboard.press('Escape')
    if (await byId('acceptDecision').isVisible()) await byId('acceptDecision').click()
    await connect.waitFor({ state: 'detached' })
    const call: import('../../shared/ipc').Bridge['call'] = require('../fixtures.ts').bridge(page)
    const invite = await call('invite', { person: 'Sky', team: 'Studio', access: 'member' })
    const device = crypto.randomUUID()
    const member = async (action: string, p: object = {}, denied = false) => {
      const res = await fetch(url + '/rpc', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, p: { device, ...p } })
      })
      assert.equal(res.status, denied ? 403 : 200, action)
      return (denied ? {} : await res.json()) as {
        self: string
        exchange: import('../../core/work/handoff').SharedWork[]
      }
    }
    const colleague = await member('register', { invite })
    const save = {
      title: 'Demo.html',
      body: '<h2>Example</h2><script>document.title="unsafe"</script>',
      language: 'html',
      version: 1
    }
    await call('artifacts', { sid: current.t!.id, save })
    await byId('backToWork').click()
    await byId('files').click()
    await byId('artifacts').click()
    await byId('artifactShelf').locator('[data-id=openArtifact]').filter({ hasText: 'Demo.html' }).click()
    await byId('shareArtifact').click()
    await byId('shareArtifactWindow').locator('select').selectOption(colleague.self)
    assert.deepEqual((await member('exchange')).exchange, [])
    await byId('sendArtifact').click()
    await page.locator('.toast[data-kind=done]').first().waitFor()
    const [sent] = (await member('exchange')).exchange
    assert.deepEqual(sent.packet.artifact, save)
    assert.equal(sent.packet.files, '')
    await member('accept', { id: sent.id, revision: 1 })
    const id = crypto.randomUUID()
    const packet = {
      ...sent.packet,
      id,
      work: crypto.randomUUID(),
      from: colleague.self,
      artifact: { ...save, title: 'Return.html' }
    }
    const offer = { id, to: current.org!.self, approver: colleague.self, packet }
    await member(
      'offer',
      { ...offer, packet: { ...packet, artifact: { ...save, body: 'x'.repeat(32001) } } },
      true
    )
    await member('offer', offer)
    await byId('artifacts').click()
    await byId('receiveArtifact').click()
    await page.locator('.tabChip.on').filter({ hasText: 'Return.html' }).waitFor()
    assert.equal(await page.locator('.staticHtml').innerText(), 'Example')
    assert.equal(await page.locator('.staticHtml script').count(), 0)
    await byId('artifacts').click()
    await byId('receiveArtifact').click()
    await byId('artifactShelf').waitFor({ state: 'detached' })
    assert.equal((await call('artifacts', { sid: current.t!.id })).list.length, 2)
    await byId('shareArtifact').click()
    await byId('shareArtifactWindow').locator('select').selectOption(colleague.self)
    await byId('sendArtifact').click()
    await page.locator('.toast[data-kind=done]').first().waitFor()
    await byId('artifacts').click()
    await byId('cancelShare').click()
    await byId('acceptDecision').waitFor()
    if (process.env.SCENE_DIR) await picture(page, process.env.SCENE_DIR + '/share-cancel.png')
    await byId('acceptDecision').click()
    await byId('cancelShare').waitFor({ state: 'detached' })
    const cancelled = (await member('exchange')).exchange.find((w) => w.state === 'cancelled')!
    assert.equal(cancelled.packet.goal, 'Return.html')
    await member('accept', { id: cancelled.id, revision: cancelled.revision }, true)
    await page.keyboard.press('Escape')
    console.log('Artifact round trip, repeat open and cancellation OK')
    await byId('org').click()
    await page.locator('[data-org=team]').click()
    const second = await member('register', {
      device: crypto.randomUUID(),
      invite: await call('invite', { person: 'River', team: 'Studio', access: 'member' })
    })
    await byId('addUnit').click()
    await byId('unitDialog').locator('input[name=name]').fill('Design')
    await byId('unitDialog').locator('button.primary').click()
    await page.locator('[data-unit]').first().waitFor()
    await byId('addRole').click()
    await byId('roleDialog').locator('input[name=role]').fill('Project reader')
    await byId('roleDialog').locator('[type=checkbox]').nth(2).check()
    await byId('roleDialog').locator('button.primary').click()
    await page.locator('.roleRow').filter({ hasText: 'Project reader' }).waitFor()
    await byId('invite').click()
    await byId('inviteDialog').locator('textarea[name=people]').fill('Guest')
    await byId('inviteDialog').locator('button.primary').click()
    await byId('inviteDialog').locator('code').first().waitFor()
    await byId('inviteDialog').locator('button.primary').click()
    await page.locator('[data-org=shared]').click()
    await byId('shareNote').click()
    const shareDialog = byId('shareDialog')
    await shareDialog.locator('[role=radio]').nth(1).click()
    await shareDialog.locator('textarea').fill('Check keyboard focus')
    await shareDialog.locator('button.primary').click()
    await page.locator('.noteRow').filter({ hasText: 'Check keyboard focus' }).waitFor()
    await page.keyboard.press('Escape')
    await page.locator('.org-panel').waitFor({ state: 'detached' })
    console.log('Saved departments, roles, invitations and shared actions leave without a discard prompt')
    await byId('org').click()
    await page.locator('[data-org=team]').click()
    await byId('invite').click()
    const unsent = byId('inviteDialog').locator('[name=people]')
    await unsent.fill('Draft')
    await page.keyboard.press('Escape')
    await byId('cancelDecision').click()
    assert.equal(await unsent.inputValue(), 'Draft')
    await unsent.fill('')
    await page.keyboard.press('Escape')
    await byId('inviteDialog').waitFor({ state: 'detached' })
    const person = page.locator('[data-person="' + colleague.self + '"]')
    const other = page.locator('[data-person="' + second.self + '"]')
    const openEdit = async () => {
      await page.locator('.pickedBar button.primary').click()
      await byId('editPeople').waitFor()
    }
    const saveMembers = async () => {
      await byId('editPeople').locator('.changeList li').filter({ hasText: 'Sky' }).waitFor()
      if (process.env.SCENE_DIR && (await other.isChecked()))
        await picture(page, process.env.SCENE_DIR + '/members-confirm.png')
      await byId('saveMembers').click()
      await byId('editPeople').waitFor({ state: 'detached' })
    }
    await person.check()
    await openEdit()
    await byId('editPeople').locator('.chips button').filter({ hasText: 'Design' }).click()
    await saveMembers()
    await person.check()
    await openEdit()
    await byId('editPeople')
      .locator('[role=radio]')
      .filter({ hasText: /Admin|管理者/ })
      .click()
    await saveMembers()
    await person.check()
    await openEdit()
    assert.equal(
      await byId('editPeople')
        .locator('.chips button')
        .filter({ hasText: 'Design' })
        .getAttribute('aria-pressed'),
      'true'
    )
    await byId('editPeople').locator('.chips button').filter({ hasText: 'Design' }).click()
    await saveMembers()
    await person.check()
    await other.check()
    await openEdit()
    assert.equal(
      await byId('editPeople').locator('[role=radio]').first().getAttribute('aria-checked'),
      'true'
    )
    assert.ok(await byId('saveMembers').isDisabled())
    await byId('editPeople').getByText('Replace memberships', { exact: false }).locator('input').check()
    await byId('editPeople').locator('.chips button').filter({ hasText: 'Design' }).click()
    await saveMembers()
    await person.check()
    await openEdit()
    assert.equal(
      await byId('editPeople')
        .locator('[role=radio]')
        .filter({ hasText: /Admin|管理者/ })
        .getAttribute('aria-checked'),
      'true'
    )
    assert.equal(
      await byId('editPeople')
        .locator('.chips button')
        .filter({ hasText: 'Design' })
        .getAttribute('aria-pressed'),
      'true'
    )
    await page.keyboard.press('Escape')
    await person.uncheck()
    await other.check()
    await openEdit()
    assert.equal(
      await byId('editPeople')
        .locator('[role=radio]')
        .filter({ hasText: /Member|メンバー/ })
        .getAttribute('aria-checked'),
      'true'
    )
    assert.equal(
      await byId('editPeople')
        .locator('.chips button')
        .filter({ hasText: 'Design' })
        .getAttribute('aria-pressed'),
      'true'
    )
    await page.keyboard.press('Escape')
    console.log('Independent and bulk role and department updates OK')
    const body = 'Check keyboard focus'
    await page.locator('[data-org=shared]').click()
    const noteRow = page.locator('.noteRow').filter({ hasText: body })
    await noteRow.locator('button[aria-haspopup=menu]').click()
    await page.locator('.menu [role=menuitem]').first().click()
    await page.locator('.toast[data-kind=done]').filter({ hasText: 'Added to the chat draft' }).waitFor()
    await noteRow.locator('button[aria-haspopup=menu]').click()
    await page.locator('.menu [role=menuitem]').first().click()
    await page.locator('.toast[data-kind=done]').filter({ hasText: 'Already in the chat draft' }).waitFor()
    assert.equal((await page.locator('main .composer textarea').inputValue()).split(body).length, 2)
    console.log('Shared operations show draft feedback and ignore duplicate clicks')
    await byId('orgMenu').click()
    await page.locator('.menu [data-id=disconnect]').click()
    await byId('cancelDecision').click()
    assert.ok((await call('state')).org)
    await byId('orgMenu').click()
    await page.locator('.menu [data-id=disconnect]').click()
    await byId('acceptDecision').click()
    await page.locator('.joinCard').waitFor()
    assert.ok(await page.evaluate(async () => !(await window.shikaki.call('state')).org))
    await byId('createOrg').click()
    const checkForm = page.locator('.joinCard')
    await field('name').fill('Unregistered')
    for (const [address, ok] of [
      [url, 'true'],
      ['http://127.0.0.1:0', 'false']
    ]) {
      await field('url').fill(address)
      await checkForm.locator('[value=check]').click()
      await checkForm.locator('[role=status][data-ok="' + ok + '"]').waitFor()
      await page.keyboard.press('Escape')
      await byId('cancelDecision').click()
      assert.equal(await field('name').inputValue(), 'Unregistered')
      assert.equal(await field('url').inputValue(), address)
    }
    console.log('Connection checks and failed submissions keep the unsent form protected')
    console.log('Fresh owner, template and personal mode OK')
  } finally {
    await app.close()
  }
}
module.exports = { onboard }
