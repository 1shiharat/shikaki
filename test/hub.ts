const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const { execFileSync } = require('node:child_process') as typeof import('node:child_process')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { claudeDouble } = require('./claudeDouble.ts') as { claudeDouble: (dir: string) => string }
const { ghDouble } = require('./ghDouble.ts') as {
  ghDouble: (
    dir: string,
    answers: Record<string, unknown>
  ) => { say: (next: Record<string, unknown>) => void; asked: () => string[][] }
}
const { bridge } = require('./fixtures.ts') as {
  bridge: (page: import('playwright').Page) => import('../shared/ipc').Bridge['call']
}
/** Goes from the reviews that wait and the issues of a repository to the work on them. */
async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'hub-')))
  const bin = path.join(home, 'bin')
  const project = path.join(home, 'Orbit')
  const far = path.join(home, 'acme', 'orbit.git')
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Mika', '-c', 'user.email=mika@example.org', ...args], {
      cwd: project,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    }).trim()
  fs.mkdirSync(project)
  fs.writeFileSync(project + '/hours.js', 'export const hours = (minutes) => minutes / 60\n')
  execFileSync('git', ['init', '-q', '--bare', far])
  git('init', '-qb', 'main')
  git('add', '.')
  git('commit', '-qm', 'Count hours')
  git('remote', 'add', 'origin', far.replaceAll('\\', '/'))
  git('push', '-qu', 'origin', 'main')
  git('switch', '-qc', 'half-hours')
  fs.appendFileSync(project + '/hours.js', 'export const half = (minutes) => Math.round(minutes / 30) / 2\n')
  git('commit', '-qam', 'Round to half hours')
  const sha = git('rev-parse', 'HEAD')
  git('push', '-q', 'origin', 'half-hours', 'HEAD:refs/pull/12/head')
  git('switch', '-q', 'main')
  git('branch', '-qD', 'half-hours')

  const web = 'https://example.org/acme/orbit/'
  const ago = (hours: number) => new Date(Date.now() - hours * 3600000).toISOString()
  const pull = (number: number, title: string, login: string, more: object = {}) => ({
    number,
    title,
    url: web + 'pull/' + number,
    author: { login },
    labels: [],
    updatedAt: ago(number / 4),
    headRefName: 'branch-' + number,
    baseRefName: 'main',
    isDraft: false,
    reviewDecision: '',
    statusCheckRollup: [{ conclusion: 'SUCCESS' }],
    ...more
  })
  const half = pull(12, 'Round to half hours', 'noa', {
    headRefName: 'half-hours',
    labels: [{ name: 'billing' }]
  })
  const totals = pull(9, 'Show totals per week', 'ren', {
    statusCheckRollup: [{ conclusion: 'FAILURE' }],
    reviewDecision: 'CHANGES_REQUESTED'
  })
  const own = pull(15, 'Speed up the search', 'mika', {
    isDraft: true,
    statusCheckRollup: [{ state: 'PENDING' }]
  })
  const issue = {
    number: 31,
    title: 'Hours are wrong after midnight',
    url: web + 'issues/31',
    author: { login: 'aki' },
    labels: [{ name: 'bug' }],
    updatedAt: ago(5)
  }
  const pullDetail = {
    ...half,
    body: '## Why\n\nPeople bill in **half hours**.\n\n- rounds up\n- keeps the minutes',
    state: 'OPEN',
    headRefOid: sha,
    isCrossRepository: false,
    changedFiles: 1,
    additions: 1,
    deletions: 0
  }
  const answers = {
    reviews: [half, totals],
    mine: [own],
    open: [own, half, totals],
    issues: [
      issue,
      { ...issue, number: 28, title: 'Export the list as CSV', labels: [], updatedAt: ago(80) }
    ],
    'pr view 12': pullDetail,
    'issue view 31': { ...issue, state: 'OPEN', body: 'A shift from 23:30 to 00:30 counts as **-23 hours**.' }
  }
  const gh = ghDouble(bin, answers)
  claudeDouble(bin)
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const sid: number = Number(store.project(project))
  store.run("update threads set provider='claude',title='Hours' where id=?", sid)
  require('./fixtureTrust.ts')(store, project)
  store.set('active', sid)
  store.db.close()
  const app = await _electron.launch({
    args: ['.', '--user-data-dir=' + home, '--disable-background-networking'],
    env: {
      ...process.env,
      LANG: 'ja_JP.UTF-8',
      HOME: home,
      PATH: bin + path.delimiter + process.env.PATH,
      SHIKAKI_HOME: home,
      SHIKAKI_TEST_AI: '1',
      SHIKAKI_CLI_PATH: bin,
      SHIKAKI_DISABLE_LOCAL_MODEL: '1',
      SHELL: '/bin/sh'
    }
  })
  const page = await app.firstWindow()
  try {
    page.setDefaultTimeout(15000)
    page.on('pageerror', (error) => {
      throw error
    })
    const call = bridge(page)
    const id = (value: string) => page.locator('[data-id="' + value + '"]').first()
    const shot = async (name: string) => {
      if (process.env.SCENE_DIR) await picture(page, path.join(process.env.SCENE_DIR, name + '.png'))
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }

    // The sidebar tells how many reviews wait, and leads to them.
    await page.locator('button[data-mode=development]').click()
    const badge = page.locator('[data-id=openHub][data-count="2"]')
    await badge.waitFor()
    await shot('hub-badge')
    await badge.click()
    await page.locator('.hubRow[data-number="12"]').waitFor()
    await page.locator('[data-list=issues] b', { hasText: '2' }).waitFor()
    await shot('hub-reviews')
    await page.locator('[data-list=open]').click()
    assert.equal(await page.locator('.hubRow').count(), 3)
    await page.locator('.hubBar input').fill('ren totals')
    assert.equal(await page.locator('.hubRow').count(), 1)
    await page.locator('.hubBar input').fill('')

    // An issue becomes a request that the person reads before it is sent.
    await page.locator('[data-list=issues]').click()
    await page.locator('.hubRow[data-number="28"]').focus()
    await page.keyboard.press('ArrowDown')
    await page.locator('.hubDetail h2', { hasText: '#31' }).waitFor()
    await page.locator('.hubBody strong', { hasText: '-23 hours' }).waitFor()
    await shot('hub-issue')
    await id('startIssue').click()
    const dialog = id('newTreeDialog')
    assert.match(await dialog.locator('textarea').inputValue(), /#31 Hours are wrong[^]*23:30 to 00:30/)
    assert.equal(
      await dialog.locator('[name=branch]').inputValue(),
      'issue-31-hours-are-wrong-after-midnight'
    )
    await shot('hub-issue-tree')
    await id('startTree').click()
    await dialog.waitFor({ state: 'detached' })
    await page.locator('[data-id=began]', { hasText: '#31' }).waitFor()
    // The pull request that follows closes the issue.
    await page.keyboard.press('ControlOrMeta+k')
    await page.locator('.palette input').fill('プルリクエスト')
    await page.keyboard.press('Enter')
    await page.waitForFunction(() =>
      /Closes #31/.test(document.querySelector<HTMLTextAreaElement>('.pullForm textarea')?.value || '')
    )

    // A pull request waits for trust, and the request to review it is only a draft.
    await page.locator('[data-id=openHub]').first().click()
    await page.locator('.hubRow[data-number="12"]').click()
    await id('reviewPull').waitFor()
    await shot('hub-pull')
    await id('reviewPull').click()
    await id('trustPull').waitFor()
    await shot('hub-trust')
    let state = await call('state')
    assert.equal(await id('readPull').count(), 1)
    assert.deepEqual([state.began?.number, state.access, state.messages.length], [12, 'read', 0])
    assert.equal(
      execFileSync('git', ['rev-parse', 'HEAD'], { cwd: state.t!.root, encoding: 'utf8' }).trim(),
      sha
    )
    await id('trustFolder').click()
    const box = writing(page)
    await box.waitFor()
    assert.match(await box.inputValue(), /PR #12「Round to half hours」をレビュー/)
    await shot('hub-review')
    // The same pull request again leads to the folder that is there.
    await page.locator('[data-id=openHub]').first().click()
    await page.locator('.hubRow[data-number="12"]').click()
    await id('takePull').click()
    await page.locator('.toast', { hasText: 'この PR の作業ツリーを開きました' }).waitFor()
    state = await call('state')
    assert.equal(state.t!.title, '#12 Round to half hours')

    // What stands in the way is said in words the person can act on.
    gh.say({ fail: 'To get started with GitHub CLI, please run:  gh auth login' })
    await page.locator('[data-id=openHub]').first().click()
    await id('refreshHub').click()
    await page.locator('.paneEmpty[data-state=signedOut]').waitFor()
    await shot('hub-signed-out')
    await page.locator('[data-list=reviews]').click()
    gh.say({ ...answers, reviews: [] })
    await id('refreshHub').click()
    await page.locator('.hubRows .paneEmpty', { hasText: 'レビューを待っている PR はありません' }).waitFor()
    await page.setViewportSize({ width: 900, height: 640 })
    await page.locator('[data-list=mine]').click()
    await page.locator('.hubRow').click()
    await page.locator('.hubBack').click()
    await shot('hub-narrow')
    await page.keyboard.press('Escape')
    await id('hub').waitFor({ state: 'detached' })
    console.log('HUB_OK')
  } catch (error) {
    if (process.env.SCENE_DIR)
      await page
        .screenshot({ path: path.join(process.env.SCENE_DIR, 'hub-error.png') })
        .catch(() => undefined)
    throw error
  } finally {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error)
  process.exit(1)
})
