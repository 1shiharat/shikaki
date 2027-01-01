const picture = require('./picture.ts')
const until = require('../test/until.ts')
const assert = require('node:assert/strict')
async function dashboard(
  app: import('playwright').ElectronApplication,
  w: import('playwright').Page,
  tmp: string,
  home: string
) {
  await require('./fixtures.ts').memoryVault(app)
  const call: import('../shared/ipc').Bridge['call'] = require('./fixtures.ts').bridge(w)
  const profile = {
    provider: 'Ollama',
    url: 'http://127.0.0.1:11434/v1/chat/completions',
    models: ['small', 'medium']
  }
  const key = crypto.randomUUID()
  await call('configure', { ...profile, key })
  await call('configure', { ...profile, key: '' })
  assert.ok((await call('state')).configured.includes(profile.provider))
  assert.deepEqual((await call('state')).models.Ollama, ['small', 'medium'])
  assert.ok(!JSON.stringify(await call('state')).includes(key))
  await call('configure', { ...profile, key: '', url: 'http://127.0.0.1:1234/v1/chat/completions' })
  assert.ok(!(await call('state')).configured.includes(profile.provider))
  await call('configure', { ...profile, key })
  await call('clearKey', { provider: 'Ollama' })
  assert.ok(!(await call('state')).configured.includes(profile.provider))
  await call('cliModels', { provider: 'codex', models: ['a', ' b'] })
  assert.deepEqual((await call('state')).models.codex, ['a', 'b'])
  await w.locator('[name=name]').fill('Studio')
  await w.locator('[name=person]').fill('Developer')
  await w.locator('[name=team]').fill('Engineering')
  await w.locator('[value=register]').click()
  await w.locator('[data-org=policy]').click()
  await w.locator('input[name=budget]').waitFor()
  await w.locator('input[name=warning]').fill('75')
  await w.locator('input[name=budget]').fill('100')
  await w
    .locator('.orgBody .group')
    .filter({ has: w.locator('p.groupEmpty') })
    .last()
    .locator('header button')
    .click()
  const priceRow = w.locator('.priceTable [role=row]').nth(1)
  await priceRow.locator('input.mono').fill('local/default')
  assert.equal(await w.locator('[data-id=savePolicy]').isDisabled(), true)
  await w.keyboard.press('Escape')
  await w.locator('[data-id=cancelDecision]').click()
  assert.equal(await priceRow.locator('input.mono').inputValue(), 'local/default')
  await priceRow.locator('input[type=number]').nth(0).fill('1')
  await priceRow.locator('input[type=number]').nth(1).fill('2')
  const policy = {
    instructions: 'Example only',
    skills: 'Testing',
    days: 31,
    pluginsUrl: 'https://example.org/plugins',
    themeUrl: 'https://example.org/theme'
  }
  for (const [name, value] of Object.entries(policy))
    await w.locator('[name=' + name + ']').fill(String(value))
  await w.locator('[data-id=allow-content]').click()
  await w.locator('[data-id=savePolicy]').click()
  await until(w, async () => (await window.shikaki.call('state')).org?.policy.budget === 100)
  const saved = (await call('state')).org!.policy
  for (const [k, v] of Object.entries({ ...policy, warning: 75 }))
    assert.equal(saved[k as keyof typeof policy], v)
  assert.deepEqual(saved.prices['local/default'], [1, 2])
  await w.locator('[data-org=overview]').click()
  // Where the name of the organization stands, it says when prompts and replies go there as well.
  const foot = w.locator('.orgButton small')
  assert.equal(await foot.textContent(), 'Developer')
  const share = w.locator('[data-id=shareContent]')
  // Records the server refused are missing from the figures, and the figures say so.
  assert.equal(await w.locator('.leftOut').count(), 0)
  const db = new (require('node:sqlite').DatabaseSync)(require('node:path').join(home, 'studio.db'))
  const joined = (await call('state')).org!.org
  db.prepare('insert or replace into settings(k,v) values(?,?)').run('skipped:' + joined, '3')
  db.close()
  await share.click()
  // The list on the left is behind this page.
  await foot.filter({ hasText: '指示と応答を共有' }).waitFor({ state: 'attached' })
  assert.match((await w.locator('.orgButton').getAttribute('title'))!, /指示と応答を共有/)
  await share.click()
  await foot.filter({ hasText: 'Developer' }).waitFor({ state: 'attached' })
  await w.locator('.leftOut').filter({ hasText: '3' }).waitFor()
  await picture(w, require('node:path').join(tmp, 'overview.png'))
  await w.locator('[data-note=instructions]').click()
  await w.locator('.toast[data-kind=done]').first().waitFor()
  await w.keyboard.press('Escape')
  await w.locator('.composer textarea').waitFor()
  assert.match(await w.locator('.composer textarea').inputValue(), /Example only/)
  await w.locator('.composer textarea').fill('hello')
  await w.locator('.composer textarea').press('Enter')
  await until(w, async () => (await window.shikaki.call('report')).rows?.length === 1)
  await w.locator('[data-id=files]').click()
  await w.locator('[data-id=org]').click()
  await w.locator('[data-org=usage]').click()
  await w.locator('.statTable tbody tr').first().waitFor()
  // The same use, asked for by model and by project.
  const cut = (name: string) => w.locator('.chips button', { hasText: new RegExp('^' + name + '$') })
  const cells = w.locator('.statTable tbody tr').first().locator('td')
  for (const [name, label] of [
    ['モデル', 'default'],
    ['プロジェクト', ''],
    ['チーム', 'Engineering']
  ]) {
    await cut(name).click()
    await w.locator('.statTable tbody tr', { hasText: label }).first().waitFor()
    assert.equal(await cells.first().textContent(), '1')
  }
  // A long list can be searched, a short one needs no field for it.
  assert.equal(await w.locator('[data-id=usageFind]').count(), 0)
  // How far the budget is used, and where its warning stands.
  await w.locator('[data-org=overview]').click()
  await w.locator('.limitLine .limitBar').waitFor()
  assert.match((await w.locator('.limitLine .limitBar span').getAttribute('style'))!, /left: 75%/)
  assert.match((await w.locator('.limitLine').textContent())!, /\$100/)
  // Money is written the way the chosen language does it.
  await w.locator('.pageMenu [data-id=settings], .pageMenu [data-category=theme]').first().click()
  await w.locator('[data-id=locale]').selectOption('de')
  await w.locator('.pageMenu [data-id=org]').click()
  await w.locator('.limitLine', { hasText: /100\s\$/ }).waitFor()
  await w.locator('.pageMenu [data-id=settings], .pageMenu [data-category=theme]').first().click()
  await w.locator('[data-id=locale]').selectOption('ja')
  await w.locator('.pageMenu [data-id=org]').click()
  assert.equal((await w.evaluate(() => window.shikaki.call('state'))).org!.consent, false)
  await picture(w, require('node:path').join(tmp, 'organization.png'))
  await w.locator('[data-id=orgMenu]').click()
  await w.locator('.menu [data-id=disconnect]').click()
  await w.locator('[data-id=acceptDecision]').first().click()
  await until(w, async () => !(await window.shikaki.call('state')).org)
  console.log('PostgreSQL dashboard with memory-only vault OK')
}
module.exports = { dashboard }
