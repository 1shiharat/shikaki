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
  ) => { calls: () => { args: string[]; input: string }[] }
}
/** Waits for what no locator can say. */
async function until(is: () => unknown) {
  const start = Date.now()
  while (!(await is())) {
    if (Date.now() - start > 12000) throw Error('Timed out waiting for ' + String(is))
    await new Promise((next) => setTimeout(next, 25))
  }
}
/** Settles conflicts, looks back at what a file was, and answers the people who review the work. */
async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'merge-')))
  const bin = path.join(home, 'bin')
  const project = path.join(home, 'Orbit')
  const far = path.join(home, 'acme', 'orbit.git')
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Mika', '-c', 'user.email=mika@example.org', ...args], {
      cwd: project,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    }).trim()
  const write = (name: string, body: string) => fs.writeFileSync(path.join(project, name), body)
  const rest = Array.from({ length: 60 }, (_, i) => `// line ${i + 1}`).join('\n')
  const hours = (one: string, two: string) =>
    `export const hours = ${one}\n${rest}\nexport const label = ${two}\n`
  fs.mkdirSync(project)
  execFileSync('git', ['init', '-q', '--bare', far])
  git('init', '-qb', 'main')
  git('config', 'user.name', 'Mika')
  git('config', 'user.email', 'mika@example.org')
  write('hours.js', hours('(m) => m / 60', "'hours'"))
  write('gone.txt', 'one\n')
  git('add', '.')
  git('commit', '-qm', 'Count hours')
  git('switch', '-qc', 'theirs')
  write('hours.js', hours('(m) => Math.ceil(m / 30) / 2', "'half hours'"))
  write('gone.txt', 'two\n')
  git('commit', '-qam', 'Round up to half hours')
  git('switch', '-q', 'main')
  write('hours.js', hours('(minutes) => minutes / 60', "'time'"))
  fs.rmSync(path.join(project, 'gone.txt'))
  git('commit', '-qam', 'Say minutes in full')
  try {
    git('merge', 'theirs')
  } catch {
    // This is the conflict the test is about.
  }
  const sha = 'a'.repeat(40)
  const web = 'https://github.com/acme/orbit/'
  const job = web + 'actions/runs/41/job/52'
  const remark = (id: string, login: string, body: string) => ({
    id,
    author: { login },
    body,
    createdAt: new Date(Date.now() - 3600000).toISOString(),
    url: web + 'pull/12#r' + id,
    diffHunk: '@@ -1 +1 @@\n-export const hours = (m) => m / 60\n+export const hours = (m) => m / 30'
  })
  const thread = (id: string, isResolved: boolean, ...nodes: object[]) => ({
    id,
    path: 'hours.js',
    line: 1,
    diffSide: 'RIGHT',
    isOutdated: false,
    isResolved,
    viewerCanResolve: true,
    viewerCanUnresolve: true,
    viewerCanReply: true,
    comments: { nodes }
  })
  const gh = ghDouble(bin, {
    'pr view': {
      number: 12,
      title: 'Round to half hours',
      url: web + 'pull/12',
      state: 'OPEN',
      headRefOid: sha,
      isDraft: false,
      body: 'Rounds up.',
      author: { login: 'mika' },
      baseRefName: 'main',
      headRefName: 'half',
      additions: 1,
      deletions: 1,
      changedFiles: 1,
      statusCheckRollup: [{ name: 'unit', workflowName: 'Tests', conclusion: 'FAILURE', detailsUrl: job }]
    },
    'pr view 12': { url: web + 'pull/12', headRefOid: sha },
    'pr diff 12': {
      text: 'diff --git a/hours.js b/hours.js\n--- a/hours.js\n+++ b/hours.js\n@@ -1,3 +1,3 @@\n-export const hours = (m) => m / 60\n+export const hours = (m) => m / 30\n // line 1\n // line 2\n'
    },
    'api POST repos/acme/orbit/pulls/12/reviews': { id: 9, html_url: web + 'pull/12#review' },
    'api graphql ReadTalk': {
      data: {
        repository: {
          pullRequest: {
            headRefOid: sha,
            reviewThreads: {
              nodes: [
                thread('T_1', false, remark('1', 'noa', 'Please say why this is **30**.')),
                thread('T_2', true, remark('2', 'ren', 'Fine now.'))
              ]
            },
            comments: { nodes: [remark('3', 'aki', 'Thanks for this.')] },
            reviews: { nodes: [] }
          }
        }
      }
    },
    'api graphql AnswerThread': { data: { addPullRequestReviewThreadReply: { comment: { id: 'N' } } } },
    'api graphql ResolveThread': { data: { resolveReviewThread: { thread: { id: 'T_1' } } } },
    'run view': {
      text: 'unit\tRun tests\t2026-12-31T00:00:00.000Z expected 0.5\nunit\tRun tests\t2026-12-31T00:00:01.000Z got 0.51\n'
    }
  })
  claudeDouble(bin)
  const say = (value: object) => fs.writeFileSync(path.join(bin, 'words'), JSON.stringify(value))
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
    const id = (value: string) => page.locator('[data-id="' + value + '"]').first()
    const shot = async (name: string) => {
      if (process.env.SCENE_DIR) await picture(page, path.join(process.env.SCENE_DIR, name + '.png'))
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }
    const file = (name: string) => page.locator('.changeRow', { hasText: name })
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.locator('button[data-mode=development]').click()
    await page.keyboard.press('ControlOrMeta+g')
    await file('hours.js').locator('button.grow').click()

    // Two places. One side is taken, and the way back stays open.
    const places = page.locator('.conflictPlace')
    await places.first().waitFor()
    assert.equal(await places.count(), 2)
    await shot('merge-conflict')
    await places.nth(0).locator('[data-side=ours]').click()
    await page.locator('.conflictPlace[data-answer=ours]').waitFor()
    await page.locator('.conflictFoot', { hasText: 'あと 1 箇所' }).waitFor()
    // What is staged says it is settled, so a file with marks in it is refused.
    const refused = await page.evaluate(
      (sid) =>
        window.shikaki.call('stage', { sid, file: 'hours.js', staged: false }).catch((e: Error) => e.message),
      sid
    )
    assert.match(String(refused), /Conflict markers/)
    // The second place gets the focus, and a number decides it.
    await until(() => places.nth(1).evaluate((x) => x === document.activeElement))
    await page.keyboard.press('3')
    await page.locator('.conflictSaid', { hasText: 'half hours' }).waitFor()
    await places.nth(1).locator('[data-id=undecide]').click()
    say({ title: 'Kept the new wording.', body: "export const label = 'half hours of time'" })
    await places.nth(1).locator('[data-id=askWords]').click()
    const text = places.nth(1).locator('textarea')
    await text.waitFor()
    assert.equal(await text.inputValue(), "export const label = 'half hours of time'\n")
    await places.nth(1).locator('p', { hasText: 'Kept the new wording.' }).waitFor()
    await shot('merge-ask')
    await id('useText').click()
    await page.locator('.conflictFoot', { hasText: 'すべて選びました' }).waitFor()
    await id('saveConflicts').click()
    await page.locator('.conflicts').waitFor({ state: 'detached' })
    // The ends of lines are those that Git on this machine writes.
    const now = fs.readFileSync(path.join(project, 'hours.js'), 'utf8')
    assert.equal(now.replaceAll('\r\n', '\n'), hours('(minutes) => minutes / 60', "'half hours of time'"))
    assert.match(git('status', '--porcelain'), /^M {2}hours.js$/m)
    // A file that one side deleted has no places. It is still decided as a whole.
    await file('gone.txt').locator('button.grow').click()
    await page.locator('.conflictBar').waitFor()
    execFileSync('git', ['rm', '-q', '--', 'gone.txt'], { cwd: project, stdio: 'pipe' })

    // The AI writes the message from what is staged. What was there can be brought back.
    await id('refreshChanges').click()
    const message = page.locator('.commitBox textarea')
    await message.fill('wip')
    say({ title: 'Merge the half hours', body: 'Keeps the long name.' })
    await page.locator('.commitBox [data-id=askWords]').click()
    await until(async () => (await message.inputValue()) === 'Merge the half hours\n\nKeeps the long name.')
    const asked = fs
      .readFileSync(path.join(bin, 'log'), 'utf8')
      .trim()
      .split('\n')
      .map((x) => JSON.parse(x) as { words?: string })
      .filter((x) => x.words)
    assert.match(asked.at(-1)!.words!, /half hours of time/)
    assert.match(asked.at(-1)!.words!, /Say minutes in full/)
    await shot('merge-message')
    await page.locator('.toast button', { hasText: /^元に戻す$/ }).click()
    assert.equal(await message.inputValue(), 'wip')
    await message.fill('Merge the half hours')
    await id('commit').click()
    await until(() => git('log', '-1', '--format=%s') === 'Merge the half hours')

    // Between the changes the rest of the file opens, and changes of spaces step aside.
    write('hours.js', now.replace('// line 30', '// line thirty').replace('// line 50', '  // line 50'))
    await id('refreshChanges').click()
    await page.locator('.patch .plus', { hasText: 'thirty' }).waitFor()
    const lines = () => page.locator('.patch .line').count()
    const before = await lines()
    await id('unfold').click()
    await until(async () => (await lines()) > before + 10)
    await shot('merge-unfold')
    await id('calm').click()
    // What was unfolded goes as soon as the other patch is there.
    await until(async () => (await lines()) <= before)
    await page.locator('.patch .plus', { hasText: 'line 50' }).waitFor({ state: 'detached' })
    assert.equal(await page.locator('.patch .plus').count(), 1)
    await id('calm').click()
    await page.locator('.patch .plus', { hasText: 'line 50' }).waitFor()

    // The file tells its own story, and each line who changed it last.
    await file('hours.js').locator('button.grow').dblclick()
    await page.locator('.editorPane .cm-content').waitFor()
    await id('editorMenu').click()
    await page.locator('.menu [data-id=fileStory]').click()
    await page.locator('.storyList button[data-hash]', { hasText: 'Count hours' }).click()
    await page.locator('.fileStory .plus', { hasText: 'export const hours' }).waitFor()
    await id('closeStory').click()
    await id('editorMenu').click()
    await page.locator('.menu [data-id=whoChanged]').click()
    await page.locator('.whoLine', { hasText: 'たった今' }).first().waitFor()
    await shot('merge-who')
    await page.locator('.whoLine', { hasText: 'たった今' }).first().click()
    await page.locator('.fileStory').waitFor()
    await shot('merge-story')
    await id('closeStory').click()

    // What the reviewers said can be answered, settled and handed on. Each word goes out only when sent.
    git('remote', 'add', 'origin', web.slice(0, -1) + '.git')
    await page.keyboard.press('ControlOrMeta+k')
    await page.locator('.palette input').fill('プルリクエスト')
    await page.keyboard.press('Enter')
    const card = page.locator('.talkThread[data-thread=T_1]')
    await card.waitFor()
    await page.locator('.talkThread strong', { hasText: '30' }).waitFor()
    await shot('merge-talk')
    await id('readLog').click()
    await page.locator('.checkLog pre', { hasText: 'got 0.51' }).waitFor()
    await id('logToAI').click()
    const composer = writing(page)
    await until(async () => /Tests \/ unit[^]*got 0\.51/.test(await composer.inputValue()))
    await card.locator('textarea').fill('Because people bill in half hours.')
    await card.locator('[data-id=sendReply]').click()
    await until(async () => (await card.locator('textarea').inputValue()) === '')
    await card.locator('[data-id=settle]').click()
    await until(() => gh.calls().some((x) => x.args.join(' ').includes('resolveReviewThread')))
    const reply = gh.calls().find((x) => x.args.join(' ').includes('addPullRequestReviewThreadReply'))
    assert.ok(reply?.args.includes('body=Because people bill in half hours.'))
    await composer.fill('')
    await id('talkAll').click()
    await until(async () => /hours\.js:1[^]*> noa: Please say why/.test(await composer.inputValue()))
    // Notes on lines wait together, and one review carries them all to the place they are about.
    const line = page.locator('.pullDiff .plus')
    await line.scrollIntoViewIfNeeded()
    await line.hover()
    await line.locator('[data-id=noteLine]').click()
    await page.locator('.pullDiff .context', { hasText: 'line 2' }).hover()
    await page
      .locator('.pullDiff .context', { hasText: 'line 2' })
      .locator('[data-id=noteLine]')
      .click({ modifiers: ['Shift'] })
    await page.locator('.lineNote textarea').fill('Half hours need a test.')
    await id('reviewNote').click()
    await page.locator('.pendingNotes li', { hasText: 'hours.js:1' }).waitFor()
    await shot('merge-notes')
    await id('sendNotes').click()
    assert.ok(!gh.calls().some((x) => x.input))
    await id('acceptDecision').click()
    await page.locator('.pendingNotes').waitFor({ state: 'detached' })
    assert.deepEqual(JSON.parse(gh.calls().find((x) => x.input)!.input), {
      commit_id: sha,
      event: 'COMMENT',
      body: '',
      comments: [
        {
          path: 'hours.js',
          line: 3,
          side: 'RIGHT',
          start_line: 1,
          start_side: 'RIGHT',
          body: 'Half hours need a test.'
        }
      ]
    })
    process.stdout.write('Merge OK\n')
  } catch (error) {
    if (process.env.SCENE_DIR)
      await page
        .screenshot({ path: path.join(process.env.SCENE_DIR, 'merge-error.png') })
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
