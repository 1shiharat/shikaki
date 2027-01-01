const picture = require('./picture.ts')
const until = require('../test/until.ts')
const { _electron } = require('playwright') as typeof import('playwright'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict'),
  { execFileSync } = require('node:child_process')
const matrix: import('./matrix').Matrix = require('./matrix.ts').matrix
const scene = process.argv[2] || 'chat'
// SCENE_LANG=en repeats a scene for English readers.
const english = process.env.SCENE_LANG === 'en'
const say = (ja: string, en: string) => (english ? en : ja)
const home = fs.mkdtempSync(
    path.join((require('node:os') as typeof import('node:os')).tmpdir(), 'shikaki-scene-')
  ),
  root = path.join(home, 'Studio'),
  images = process.env.SCENE_DIR || home
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' })
async function prepare() {
  fs.mkdirSync(root + '/src', { recursive: true })
  git('init', '-qb', 'main')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.invalid')
  fs.writeFileSync(root + '/README.md', '# Studio\n\n- Local first\n- Offline search\n')
  fs.writeFileSync(
    root + '/src/search.ts',
    'export function matches(label: string, text: string) {\n  return label.includes(text)\n}\n\nexport const limit = 12\n'
  )
  git('add', '.')
  git('commit', '-qm', 'Add search utility')
  if (scene === 'pr') {
    const remote = path.join(home, 'remote.git')
    execFileSync('git', ['init', '-q', '--bare', remote])
    git('remote', 'add', 'origin', remote)
    git('push', '-q', '-u', 'origin', 'main')
  }
  git('switch', '-qc', 'search')
  fs.appendFileSync(root + '/README.md', '- Highlight matches\n')
  fs.writeFileSync(
    root + '/src/search.ts',
    'export function matches(label: string, text: string) {\n  const query = text.trim().toLowerCase()\n  if (!query) return false\n  return label.toLowerCase().includes(query)\n}\n\nexport const limit = 24\n'
  )
  fs.writeFileSync(root + '/src/results.ts', 'export const pageSize = 32\n')
  const s = require('../dist/main/storage/store.js').open(home + '/studio.db')
  if (scene !== 'welcome') {
    s.project(fs.realpathSync(root))
    require('./fixtureTrust.ts')(s, fs.realpathSync(root))
    s.run(
      "update threads set title=?,provider='local' where id=1",
      say('検索結果に一致する行を表示する', 'Show the lines that match a search')
    )
    if (['chat', 'git', 'pr', ...(english ? [scene] : [])].includes(scene))
      s.run("update threads set provider='codex',model='gpt-5',effort='medium' where id=1")
    s.add(
      1,
      'user',
      say(
        '検索で大文字と小文字を区別しないようにして、変更内容を教えてください。',
        'Make search ignore upper and lower case, then tell me what you changed.'
      )
    )
    s.add(
      1,
      'plan',
      JSON.stringify({
        name: say('検索処理を更新', 'Update search'),
        title: say('検索処理を更新', 'Update search'),
        items: [
          { text: say('既存の検索条件を確認', 'Read how search matches today'), completed: true },
          { text: say('一致判定を修正', 'Fix the comparison'), completed: true }
        ]
      })
    )
    s.add(1, 'tool', JSON.stringify({ command: 'npm run check', duration: 600, status: 'completed' }))
    s.add(
      1,
      'tool',
      JSON.stringify({
        command: 'npm test',
        status: 'completed',
        duration: 1680,
        aggregated_output: '12 tests passed'
      })
    )
    s.add(
      1,
      'diff',
      JSON.stringify({
        name: 'src/search.ts',
        path: 'src/search.ts',
        diff: '-  return label.includes(text)\n+  return label.toLowerCase().includes(query)'
      })
    )
    s.add(
      1,
      'assistant',
      say(
        '検索語と対象の文字列を小文字にそろえました。前後の空白も取り除き、空の検索語は一致しないようにしました。',
        'Search now compares both sides in lower case. It also trims spaces, and an empty search matches nothing.'
      ),
      'codex'
    )
    s.run('update messages set usage=? where id=6', JSON.stringify({ input: 1218, output: 269 }))
    s.create(
      1,
      'local',
      say(
        'ナビゲーションとキーボードショートカットのアクセシビリティを確認する',
        'Check keyboard shortcuts and navigation'
      )
    )
    s.create(1, 'local', say('README のサンプルを更新', 'Update the README sample'))
    s.set('active', 1)
  }
  s.db.close()
}
async function main() {
  let app: import('playwright').ElectronApplication | undefined,
    server: import('node:http').Server | undefined
  try {
    await prepare()
    const bin = path.join(home, 'bin')
    const synthetic = scene === 'welcome' || scene === 'providers'
    const example = ['pi', 'aider', 'gemini']
    if (synthetic) {
      fs.mkdirSync(bin)
      for (const name of example)
        fs.writeFileSync(path.join(bin, name + (process.platform === 'win32' ? '.cmd' : '')), 'exit 1', {
          mode: 0o700
        })
    }
    if (scene === 'pr') {
      fs.mkdirSync(bin)
      const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim()
      fs.symlinkSync(realGit, bin + '/git')
      fs.writeFileSync(
        bin + '/gh',
        `#!/bin/sh
printf '%s\\n' "$*" >> "$HOME/actions"
case "$2" in
view)
  [ -f "$HOME/pr-created" ] || exit 1
  printf '%s' '{"number":7,"title":"Search files","state":"OPEN","url":"https://example.org/orbit/studio/pull/7","author":{"login":"noa"},"headRefOid":"0123456","headRefName":"search","baseRefName":"main","additions":1,"deletions":1,"changedFiles":1,"statusCheckRollup":[{"name":"Build","conclusion":"SUCCESS"},{"name":"Tests","conclusion":"SUCCESS"}]}'
  ;;
create)
  : > "$HOME/pr-created"
  printf '%s' 'https://example.org/orbit/studio/pull/7'
  ;;
diff) printf '%s\\n' 'diff --git a/src/search.ts b/src/search.ts' '--- a/src/search.ts' '+++ b/src/search.ts' '@@ -1 +1 @@' '-const limit = 10' '+const limit = 20' ;;
review) printf '%s' 'OK' ;;
graphql) printf '%s' '{"data":{"repository":{"pullRequest":{"headRefOid":"0123456","reviewThreads":{"pageInfo":{"hasNextPage":false},"nodes":[{"id":"T_1","path":"src/search.ts","line":1,"originalLine":1,"startLine":null,"originalStartLine":null,"diffSide":"RIGHT","isOutdated":false,"isResolved":false,"viewerCanResolve":true,"viewerCanUnresolve":false,"viewerCanReply":true,"comments":{"pageInfo":{"hasNextPage":false},"nodes":[{"id":"C_1","author":{"login":"mika"},"body":"Is 20 enough for long lists?","createdAt":"2026-12-28T09:00:00Z","url":"https://example.org/orbit/studio/pull/7#c1","diffHunk":"@@ -1 +1 @@\\n-const limit = 10\\n+const limit = 20"}]}}]},"comments":{"pageInfo":{"hasNextPage":false},"nodes":[]},"reviews":{"pageInfo":{"hasNextPage":false},"nodes":[]}}}}}' ;;
*) exit 1;;
esac`,
        { mode: 0o700 }
      )
    }
    app = await _electron.launch({
      args: ['.', '--user-data-dir=' + home, '--disable-background-networking'],
      env: {
        ...process.env,
        ...(synthetic ? { SHIKAKI_CLI_PATH: bin } : {}),
        PATH: scene === 'pr' ? bin : process.env.PATH,
        HOME: home,
        SHELL: '/bin/sh',
        SHIKAKI_HOME: home,
        CODEX_HOME: home + '/cli'
      }
    })
    const w = await app.firstWindow(),
      errors: string[] = []
    w.on('pageerror', (e) => errors.push(String(e)))
    w.setDefaultTimeout(20000)
    const click = async (id: string) => {
      const button = w.locator('[data-id="' + id + '"]')
      if (['outline', 'search', 'export'].includes(id) && !(await button.isVisible()))
        await w.locator('[data-id=chatMenu]').click()
      await button.click()
    }
    const call: import('../shared/ipc').Bridge['call'] = require('./fixtures.ts').bridge(w)
    if (synthetic) assert.deepEqual((await call('state')).detected, example)
    const box = w.locator('.composer textarea')
    /** Has the page step aside for a still picture of itself, as it does below a menu. */
    const aside = async (on: boolean) => {
      await w.evaluate((on) => {
        if (on) document.body.append(Object.assign(document.createElement('i'), { id: 'above' }))
        else document.querySelector('#above')!.remove()
        document.querySelector<HTMLElement>('#above')?.setAttribute('data-dragged', 'true')
        document.dispatchEvent(new Event('drop'))
      }, on)
      await w.locator('.browserSurface img').waitFor({ state: on ? 'visible' : 'detached' })
    }
    /** The page itself, which no picture of the window shows, fills the place that is kept for it. */
    const inPlace = async () => {
      const place = (await w.locator('.browserSurface').boundingBox())!
      const seen = await app!.evaluate(({ BrowserWindow }: typeof import('electron')) => {
        const win = BrowserWindow.getAllWindows()[0]
        const view = win.contentView.children.find(
          (x: import('electron').View) => 'webContents' in x && x.webContents !== win.webContents
        ) as import('electron').WebContentsView
        return { on: view.getVisible(), at: view.getBounds(), url: view.webContents.getURL() }
      })
      assert.ok(seen.on && place.width > 100 && place.height > 100, JSON.stringify({ seen, place }))
      for (const side of ['x', 'y', 'width', 'height'] as const)
        assert.ok(Math.abs(seen.at[side] - place[side]) <= 1, side + JSON.stringify({ seen, place }))
      assert.match(seen.url, /\/second$/)
    }
    await w.locator('aside').waitFor()
    for (const dark of [false, true]) {
      if (dark && scene === 'access') {
        await w.locator('dialog[open] input').press('Escape')
      }
      if (dark && scene !== 'welcome') {
        if (!(await w.locator('.pageMenu').isVisible())) await click('settings')
        await w.locator('.pageMenu [data-category=theme]').click()
        await w.locator('[data-theme=dark]').click()
      }
      await app.evaluate(
        ({ BrowserWindow }, [width, height]) => BrowserWindow.getAllWindows()[0].setSize(width, height),
        [dark ? 900 : 1320, dark ? 710 : scene === 'chat' ? 950 : 850]
      )
      await w.evaluate(
        (lang) => {
          localStorage.lang = lang
        },
        english ? 'en' : dark ? 'de' : 'ja'
      )
      if (scene === 'pr') fs.rmSync(path.join(home, 'pr-created'), { force: true })
      await w.reload()
      await w.locator('aside').waitFor()
      if (scene === 'chat') {
        assert.equal(await w.locator('details.steps:not(.diffCard) summary').count(), 1)
        assert.match(await w.locator('details.steps:not(.diffCard) summary').innerText(), /2/)
        await w.locator('details.steps:not(.diffCard) summary').click()
        await w.locator('details.steps:not(.diffCard) .stepRow').last().click()
        await w.getByText('12 tests passed').waitFor()
        await w.locator('details.steps:not(.diffCard) summary').click()
        await box.fill('@sear')
        await w.locator('.suggestions button').first().click()
        await w.waitForFunction(() =>
          document.querySelector<HTMLInputElement>('.composer textarea')!.value.includes('search.ts')
        )
        assert.match(await box.inputValue(), /search.ts/)
        await box.fill('/sea')
        await w.locator('.suggestions button').click()
        await w.locator('.searchPane').waitFor()
        await click('closeArea')
        await box.fill('検索語に空白が含まれる場合もテストしてください。')
        await w.reload()
        await box.waitFor()
        assert.match(await box.inputValue(), /検索語/)
        await click('outline')
        await w.locator('[data-id=outlineDialog] .outlineList button').first().click()
        await w.locator('details.plan').waitFor()
        await w.locator('.found').waitFor()
        // Everything is on screen, so there is nothing newer to return to.
        assert.equal(await w.locator('[data-id=toLatest]').count(), 0)
        assert.match(await w.locator('details.plan summary').innerText(), /2\/2/)
        assert.match(await w.locator('details.plan').innerText(), /一致判定を修正|Fix the comparison/)
        assert.match(await w.locator('details.diffCard summary').innerText(), /search\.ts/)
      }
      if (scene === 'sessions') {
        await click('fold')
        assert.equal(await w.locator('.session').count(), 0)
        await click('fold')
        await w.locator('[data-id=checkoutMenu]').first().click()
        await w
          .locator('.menu [role=menuitem]')
          .filter({ hasText: /名前を変更|Umbenennen|Rename/ })
          .click()
        await w.locator('input.rowRename').fill('Studio')
        await w.locator('input.rowRename').press('Enter')
        await click('newWorktree')
        await w.locator('[data-id=newTreeDialog]').waitFor()
        await w.keyboard.press('Escape')
        await w.locator('[data-id=newTreeDialog]').waitFor({ state: 'detached' })
        await w.locator('.session [data-id=threadMenu]').first().click()
        await w.locator('.menu [data-id=pinned]').click()
        await w.locator('.session:not([data-active=true]) [data-id=threadMenu]').first().click()
        await w.locator('.menu [data-id=split]').click()
        await w.locator('.sidechat textarea').fill('src')
        await w.locator('.sidechat .primary').click()
        await w.locator('.sidechat .assistant').first().waitFor()
        assert.equal((await call('checkouts', {})).list[0].branch, 'search')
      }
      if (scene === 'git') {
        git('reset', '-q', '--', '.')
        if (dark) {
          await w.locator('.changesPane').waitFor()
          await click('refreshChanges')
          await w.locator('[data-id=unstageAll]').waitFor({ state: 'detached' })
        } else await click('git')
        await w.locator('.changesList .changeRow.on button').first().waitFor()
        const first = await w.locator('.changesList .changeRow.on button').first().innerText()
        await w.locator('.changesList .changeRow.on button').first().focus()
        await w.keyboard.press('Alt+ArrowDown')
        assert.notEqual(await w.locator('.changesList .changeRow.on button').first().innerText(), first)
        await w.keyboard.press('Alt+ArrowUp')
        assert.equal(await w.locator('.changesList .changeRow.on button').first().innerText(), first)
        await w.locator('.changesList .changeRow button').filter({ hasText: 'search.ts' }).click()
        await w.locator('.patch .plus').filter({ hasText: 'const query' }).waitFor()
        await w.locator('.patch .plus').filter({ hasText: 'const query' }).locator('button').first().click()
        await until(w, async () =>
          (await window.shikaki.call('changes', { sid: 1 })).files.some((f) => f.staged)
        )
        assert.match(git('diff', '--cached'), /const query/)
        await w.locator('[data-id=unstageAll]').waitFor()
        await w.locator('[data-id=layout]').click()
        await w.locator('.patch.split .minus').first().waitFor()
        await w.locator('.patch.split mark').first().waitFor()
        assert.ok(
          await w
            .locator('.patch.split code')
            .evaluateAll((list) =>
              list.every(
                (n) =>
                  n.getBoundingClientRect().right <= n.parentElement!.getBoundingClientRect().right + 1 &&
                  n.scrollWidth <= n.clientWidth + 1
              )
            )
        )
      }
      if (scene === 'pr') {
        if (!dark) {
          await click('git')
          await click('openPull')
        } else {
          await w.locator('.pullPane').waitFor()
        }
        await w.locator('.pullForm select').selectOption('main')
        await w.locator('.pullForm input[name=title]').fill('Search files')
        await w.locator('.pullForm textarea[name=body]').fill('Update result limit')
        await w.locator('.pullForm [name=draft]').check()

        const log = path.join(home, 'actions')
        const read = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '')
        // Reading the current state may happen at any time. Cancelling must not change anything.
        const writes = () =>
          read()
            .split('\n')
            .filter((line: string) => /^pr (?!view|diff)/.test(line))
        const before = writes()
        await click('openPR')
        await click('cancelDecision')
        assert.deepEqual(writes(), before)

        await click('openPR')
        await click('acceptDecision')
        await w.locator('.pullPane .paneBar').filter({ hasText: '#7 Search files' }).waitFor()
        assert.match(
          read(),
          /pr create --base main --head search --title Search files --body Update result limit --draft/
        )
        // The page of the pull request opens in the browser of the person. Here only its address is kept.
        await app.evaluate(({ shell }) => {
          Object.defineProperty(shell, 'openExternal', {
            configurable: true,
            value: async (url: string) => void Object.assign(globalThis, { opened: url })
          })
        })
        await w.locator('.pullPane .paneBar button').first().click()
        const opened = () => app!.evaluate(() => String(Reflect.get(globalThis, 'opened') ?? ''))
        for (let i = 0; i < 100 && !(await opened()); i++) await new Promise((ok) => setTimeout(ok, 50))
        assert.match(await opened(), /\/pull\/7$/)
        await w.locator('.pullPane details summary').first().click()
        await w.locator('.pullPane .checkRow').filter({ hasText: /Tests/ }).waitFor()
        if (dark) {
          // What was written before the restart still waits there.
          await w.locator('.pendingNotes li .iconButton').click()
          await w.locator('.pendingNotes').waitFor({ state: 'detached' })
        }
        const comment = async () => {
          await w.locator('.patch .plus button').first().click()
          await w.locator('.pullDiff .lineNote textarea:focus').fill('Add a limit test')
          await click('reviewNote')
          await w.locator('.pendingNotes li', { hasText: 'src/search.ts:1' }).waitFor()
        }
        await comment()
        await w.locator('.pendingNotes li .iconButton').click()
        await w.locator('[data-id=prComment]').fill('Add a limit test')
        await click('postReview')
        await click('acceptDecision')
        await w.waitForFunction(
          () => !document.querySelector<HTMLTextAreaElement>('[data-id=prComment]')!.value
        )
        assert.match(read(), /pr review 7 --comment --body Add a limit test/)
        await comment()
      }
      if (scene === 'terminal') {
        if (!dark) {
          await click('terminal')
          await click('addTab')
          await click('add-terminal')
          await w.locator('.tabChip').nth(1).click({ button: 'right' })
          await w.locator('.menu [data-id=splitTab]').click()
        }
        await w.locator('.terminalPane .xterm').nth(1).waitFor()
        for (const pane of [0, 1]) {
          const tab = w.locator('.tabChip [role=tab]').nth(pane)
          await tab.click()
          // Selecting a terminal hands it the keyboard one frame later.
          await w.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))))
          await tab.press('F2')
          await w.locator('.tabChip input').fill(pane ? 'Tests' : 'Development')
          await w.locator('.tabChip input').press('Enter')
          await call('input', {
            sid: 1,
            pane,
            value:
              "printf '\\033c' && PS1='Studio % '; clear; echo " +
              (pane ? 'TestRun' : 'LocalServer') +
              '; echo http://localhost:3000\r'
          })
        }
        // Both have answered and wait for the next line.
        const answered = async () => {
          for (const word of ['LocalServer', 'TestRun'])
            await w
              .locator('.terminalPane .xterm-rows')
              .filter({ hasText: new RegExp('^' + word + '\\s*http://localhost:3000\\s*Studio %') })
              .waitFor()
        }
        await answered()
        await w.waitForTimeout(350)
        assert.equal(await w.locator('.terminalPane:visible').count(), 2)
        await w.locator('[data-id=terminalMenu]').first().click()
        await w.locator('.menu [data-id=termAgain]').click()
        // It comes back empty at first, and what stood there is written into it a moment later.
        await w.waitForTimeout(350)
        await answered()
        await w.locator('[data-id=terminalMenu]').first().click()
        await w.locator('.menu [data-id=termFind]').click()
        await w.locator('.terminalPane input[type=search]').first().fill('LocalServer')
        // What is found is marked, and nothing comes to lie over the field.
        await w.locator('.xterm-selection div').first().waitFor({ state: 'attached' })
        await w.waitForTimeout(200)
        assert.equal(await w.locator('.pickBar').count(), 0)
        // In two narrow halves as well, a tab shows how its name begins, and the bar takes two rows at most.
        for (const chip of await w.locator('.tabStrip .tabChip.on').all())
          assert.ok(
            await chip.evaluate((x) => {
              const bar = x.closest('.tabStrip')!,
                strip = bar.getBoundingClientRect(),
                next = bar.querySelector('[data-id=addTab]')!.getBoundingClientRect(),
                box = x.getBoundingClientRect()
              return box.left >= strip.left && box.right <= next.left && box.width >= 56
            })
          )
        assert.ok((await w.locator('.terminalBar:has(.findBox)').boundingBox())!.height < 72)
        assert.match(await call('terminal', { sid: 1, pane: 0 }), /LocalServer/)
      }
      if (scene === 'files') {
        if (dark) {
          if (!(await w.locator('.explorer').isVisible())) await click('treeToggle')
        } else {
          await click('files')
        }
        await w.locator('.explorer').waitFor()
        await click('fileMenu')
        await w.locator('.menu [data-id=newNote]').click()
        await w.locator('.explorer .inlineForm input[name=name]').fill(dark ? 'Dark' : 'Notes')
        await w.locator('.explorer .inlineForm button.primary').click()
        await w.locator('.cm-content').waitFor()
        assert.ok(fs.existsSync(path.join(root, dark ? 'Dark.md' : 'Notes.md')))
        await w.locator('.tabChip').first().click({ button: 'right' })
        await w.locator('.menu [data-id=closeAll]').click()
        await w.keyboard.press(process.platform === 'darwin' ? 'Meta+Shift+T' : 'Control+Shift+T')
        await w.locator('.cm-content').waitFor()
        const file = (x: string) => w.locator('.fileRow').filter({ hasText: x }).first()
        await w.locator('.tabChip').first().click({ button: 'right' })
        await w.locator('.menu [data-id=closeAll]').click()
        if (!(await w.locator('.explorer').isVisible())) await click('treeToggle')
        await file('README').click()
        await w.locator('.editorPane').waitFor()
        if (!(await w.locator('.explorer').isVisible())) await click('treeToggle')
        await file('src').click()
        await file('search.ts').click()
        await w.locator('.cm-content').waitFor()
        await w.locator('.tabStrip [role=tab]').filter({ hasText: 'README' }).click()
        await w.locator('.tabChip.on').filter({ hasText: 'README' }).waitFor()
        await w.locator('.tabStrip [role=tab]').filter({ hasText: 'search.ts' }).click()
        await w.locator('.tabChip.on').filter({ hasText: 'search.ts' }).waitFor()
        await w.locator('.tabChip.on [role=tab]').press('Alt+ArrowLeft')
        assert.match(await w.locator('.tabChip').first().innerText(), /search.ts/)
        if (!(await w.locator('.explorer').isVisible())) await click('treeToggle')
        await click('fileMenu')
        await w.locator('.menu [data-id=find-symbol]').click()
        await w.locator('.explorer input[type=search]').fill('matches')
        await file('search.ts').click()
        if (!(await w.locator('.explorer').isVisible())) await click('treeToggle')
        await click('fileMenu')
        await w.locator('.menu [data-id=find-content]').click()
        await w.locator('.explorer input[type=search]').fill('toLowerCase')
        await file('search.ts').click()
        if (!(await w.locator('.explorer').isVisible())) await click('treeToggle')
        await w.locator('.explorer input[type=search]').fill('')
        await w.locator('.tabStrip [role=tab]').filter({ hasText: 'README' }).click()
        await w.locator('[data-id=render]').click()
        await w.locator('.rendered h3, .rendered li').first().waitFor()
        await w.locator('.tabStrip [role=tab]').filter({ hasText: 'search.ts' }).click()
        await w.locator('.cm-content').waitFor()
      }
      if (scene === 'preview') {
        if (!server) {
          server = (require('node:http') as typeof import('node:http')).createServer((req, res) => {
            res.setHeader('Content-Type', 'text/html')
            res.end(
              '<main style="padding:8%;font:22px system-ui;color:#164237;background:#eaf7ef"><h2>Studio</h2><p>Search in your workspace</p><button style="padding:12px 22px;background:#167354;color:white;border-radius:8px;border:0" id="search">Search files</button></main>'
            )
          })
          await new Promise<void>((ok) => server!.listen(0, '127.0.0.1', ok))
        }
        if (dark) await w.locator('.browserPane').waitFor()
        else await click('preview')
        const base = 'http://127.0.0.1:' + (server.address() as import('node:net').AddressInfo).port + '/'
        await w.locator('.browser-url').fill(base)
        await w.locator('.browser-url').press('Enter')
        await w.locator('.browserSurface[data-live=true]').waitFor()
        await w.waitForFunction(
          (expected) => document.querySelector<HTMLInputElement>('.browser-url')?.value === expected,
          base
        )
        await w.locator('.browser-url').fill(base + 'second')
        await w.locator('.browser-url').press('Enter')
        await w.waitForFunction(
          (expected) => document.querySelector<HTMLInputElement>('.browser-url')?.value === expected,
          base + 'second'
        )
        const nav = w.locator('.browserBar button')
        await nav.nth(0).click()
        await w.waitForFunction(
          (expected) => document.querySelector<HTMLInputElement>('.browser-url')?.value === expected,
          base
        )
        await nav.nth(1).click()
        await w.waitForFunction(
          (expected) => document.querySelector<HTMLInputElement>('.browser-url')?.value === expected,
          base + 'second'
        )
        await click('reloadPage')
        await w.locator('.browserSurface[data-live=true]').waitFor()
        await click('browserMore')
        await w.locator('.menu [data-id=findInPage]').click()
        await w.locator('.findBar input[type=search]').fill('Search')
        await w.locator('.findBar [role=status]').filter({ hasText: '1 / 2' }).waitFor()
        await w.locator('.findBar input[type=search]').press('Enter')
        await w.locator('.findBar [role=status]').filter({ hasText: '2 / 2' }).waitFor()
        await w.locator('.findBar input[type=search]').press('Escape')
        await click('browserMore')
        await w
          .locator('.menu [role=menuitem]')
          .filter({ hasText: /127\.0\.0\.1/ })
          .first()
          .waitFor()
        // Picking ends when a page begins anew, so the new one has to be there first.
        const born = () =>
          app!
            .evaluate(({ BrowserWindow }) =>
              (
                BrowserWindow.getAllWindows()[0].contentView.children[0] as import('electron').WebContentsView
              ).webContents.executeJavaScript(
                'document.readyState === "complete" ? performance.timeOrigin : 0'
              )
            )
            .catch(() => 0) as Promise<number>
        const before = await born()
        await w.locator('.menu [data-id=hardReload]').click()
        for (let i = 0; i < 60; i++) {
          const now = await born()
          if (now && now !== before) break
          assert.ok(i < 59, 'the page is loaded anew')
          await w.waitForTimeout(100)
        }
        await w.locator('.browserSurface[data-live=true]').waitFor()
        await click('pickElement')
        await w.locator('[data-id=pickElement][aria-pressed=true]').waitFor()
        await app.evaluate(async ({ BrowserWindow }) => {
          const win = BrowserWindow.getAllWindows()[0]
          const view = win.contentView.children[0] as import('electron').WebContentsView
          const pt = (await view.webContents.executeJavaScript(
            '(() => { const r = document.querySelector("#search").getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) } })()'
          )) as { x: number; y: number }
          view.webContents.sendInputEvent({
            type: 'mouseDown',
            x: pt.x,
            y: pt.y,
            button: 'left',
            clickCount: 1
          })
          view.webContents.sendInputEvent({
            type: 'mouseUp',
            x: pt.x,
            y: pt.y,
            button: 'left',
            clickCount: 1
          })
        })
        await w.locator('.shotCard img').waitFor()
        await w
          .locator('.shotCard textarea')
          .fill(say('ボタンの余白を広げてください。', 'Give the button more room.'))
        await click('attachShot')
        await w.locator('.attachments img').first().waitFor({ state: 'attached' })
        assert.match(await box.inputValue(), /#search/)
      }
      if (scene === 'schedule') {
        await click('schedule')
        await w
          .locator('[name=body]')
          .fill(
            say(
              '昨日の変更を README にまとめてください。',
              'Summarize what changed yesterday for the README.'
            )
          )
        if (!dark) {
          await w.locator('.schedule-panel form button.primary').click()
          await click('pause')
          await until(w, async () => (await window.shikaki.call('state')).jobs[0].paused === 1)
          await click('pause')
          // The English sample names Codex, which is not there to run.
          if (!english) {
            await click('now')
            await until(w, async () =>
              (await window.shikaki.call('state')).runs.some(
                (x: Record<string, unknown>) => x.state === 'done'
              )
            )
          } else await w.mouse.move(600, 700)
        }
      }
      if (scene === 'theme' || scene === 'plugins') {
        await click('settings')
        if (scene === 'theme') {
          const dest = path.join(home, dark ? 'night.json' : 'day.json')
          await app.evaluate(({ dialog }, dest) => {
            dialog.showSaveDialog = async () => ({ canceled: false, filePath: dest })
            dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dest] })
          }, dest)
          if (!dark) await w.locator('[data-theme=light]').click()
          const colors = w.locator('.colorField input[type=color]')
          await colors.nth(2).fill('#008951')
          await colors.last().fill('#208c45')
          const spacing = w.locator('[data-id=space]')
          await spacing.fill('14')
          await w.locator('.settings-panel select').nth(1).selectOption('sans-serif')
          const current = () => w.evaluate(() => JSON.parse(localStorage.options).theme)
          const theme = await current()
          assert.equal(theme.accent, '#008951')
          assert.equal(theme.terminal.green, '#208c45')
          assert.equal(theme.space, 14)
          await click('exportTheme')
          await w.waitForFunction(() => !!document.querySelector('.settings-panel'))
          await w.locator('[data-theme=contrast]').click()
          await click('importTheme')
          await w.waitForFunction(() => JSON.parse(localStorage.options).theme.accent === '#008951')
          assert.deepEqual(JSON.parse(fs.readFileSync(dest, 'utf8')), theme)
          assert.equal((await current()).font, 'sans-serif')
          await w.locator(dark ? '[data-theme=dark]' : '[data-theme=light]').click()
          await w.locator('[data-id=size]').fill('16')
          await w.waitForFunction(() => document.documentElement.style.fontSize === '16px')
        } else {
          await app.evaluate(({ dialog }, p) => {
            dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [p] })
          }, path.resolve('examples/count.json'))
          await w.locator('.pageMenu [data-category=plugins]').click()
          await click('importPlugin')
          if (!dark) {
            await w.locator('dialog.approval footer button').first().click()
            await w.locator('dialog.approval').waitFor({ state: 'detached' })
            assert.equal((await call('state')).plugins.length, 0)
            await click('importPlugin')
          }
          await w.locator('dialog.approval button.primary').click()
          await w.locator('[data-id=withdraw]').first().click()
          await until(
            w,
            async () => (await window.shikaki.call('state')).plugins[0]?.permissions.length === 1
          )
          await click('reread')
          await w.locator('dialog.approval button.primary').click()
          await until(
            w,
            async () => (await window.shikaki.call('state')).plugins[0]?.permissions.length === 2
          )
          await click('enablePlugin')
          await until(w, async () => !(await window.shikaki.call('state')).plugins.length)
          await w.locator('[data-id=enablePlugin]:not(:checked)').first().waitFor()
          await click('enablePlugin')
          await until(w, async () => !!(await window.shikaki.call('state')).plugins.length)
        }
      }
      if (scene === 'settings') {
        await click('palette')
        await w.locator('dialog.palette input').fill('search.ts')
        await w.locator('dialog.palette button[data-command="file:src/search.ts"]').click()
        await w.locator('.tabChip.on').filter({ hasText: 'search.ts' }).waitFor()
        await click('palette')
        const prompt = w.locator('dialog.palette input')
        await prompt.fill('new')
        await prompt.press('Enter')
        await until(w, async () => (await window.shikaki.call('state')).threads.length > 3)
        await click('settings')
        await w.locator('[data-id=settingsSearch]').fill('Git')
        assert.equal(await w.locator('.key:visible').count(), 1)
        await w.locator('[data-id=settingsSearch]').fill(dark ? 'Tastenkürzel' : 'ショートカット')
        assert.ok((await w.locator('.key:visible').count()) > 5)
        await w.locator('.key[data-key=sidebar]').fill('y')
        await w.waitForFunction(() => JSON.parse(localStorage.options).keys.sidebar === 'y')
        await w.locator('.key[data-key=sidebar]').fill('n')
        await w.locator('[role=alert]').first().waitFor()
        await click('resetKeys')
        await w.locator('.pageMenu [data-category=keys]').click()
      }
      if (scene === 'providers') {
        await click('settings')
        await w.locator('.pageMenu [data-id=providers]').click()
        await w.locator('.providerPicks button[data-provider=Ollama]').click()
      }
      if (scene === 'organization') {
        assert.ok(process.env.TEST_DATABASE_URL)
        if (!dark) {
          const db = require('../dist/server/db.js').database(process.env.TEST_DATABASE_URL)
          await db.migrate()
          await db.end()
          await app.evaluate(({ safeStorage }) => {
            const map = new Map()
            for (const [k, v] of Object.entries({
              isEncryptionAvailable: () => true,
              getSelectedStorageBackend: () => 'test',
              encryptString: (value: string) => {
                const id = crypto.randomUUID()
                map.set(id, value)
                return Buffer.from(id)
              },
              decryptString: (id: Buffer) => map.get(id.toString())
            }))
              Object.defineProperty(safeStorage, k, { value: v })
          })
          await call('connect', {
            kind: 'PostgreSQL',
            url: process.env.TEST_DATABASE_URL!,
            person: 'Developer',
            team: 'Studio',
            name: 'Studio',
            action: 'register'
          })
          const current = (await call('state')).org!.org
          const pool = new (require('pg').Pool)({ connectionString: process.env.TEST_DATABASE_URL })
          try {
            for (let i = 0; i < 4; i++) {
              const id = crypto.randomUUID()
              await pool.query(
                "insert into shikaki.devices(id,org,person,team,access,digest) values($1,$2,$3,$4,'member',$5)",
                [
                  id,
                  current,
                  ['Developer A', 'Developer B', 'Developer C', 'Developer D'][i],
                  ['Studio', 'Studio', 'Design', 'Tools'][i],
                  Buffer.from(crypto.randomUUID())
                ]
              )
              await pool.query(
                "insert into shikaki.events select gen_random_uuid(),$1::uuid,$2::uuid,now()-(n%5)*interval '1 day',(1+n%8)::text,$5,$3,240,114,0.12,false,1200,null from generate_series(1,$4::int) n",
                [
                  current,
                  id,
                  ['gpt-5', 'opus', 'sonnet', 'gpt-5'][i],
                  [21, 13, 6, 11][i],
                  ['codex', 'claude', 'claude', 'codex'][i]
                ]
              )
            }
            await pool.query(
              "update shikaki.events set failed=(model='opus' and project='3'),outcome=case when model='gpt-5' then 'coding' when model='sonnet' then 'testing' end where org=$1",
              [current]
            )
          } finally {
            await pool.end()
          }
          const policy = (await call('state')).org!.policy
          await call('policy', { policy: { ...policy, budget: 10, warning: 8 } })
          await w.reload()
        }
        await click('org')
        await w.locator('[data-org=usage]').click()
        await w.locator('.statTable tbody tr').first().waitFor()
        assert.equal(await w.locator('.dayBars .slot').count(), 30)
        await w
          .locator('.orgBody .chips button')
          .filter({ hasText: /メンバー|Mitglieder/ })
          .click()
        const rowA = w.locator('.statTable tbody tr').filter({ hasText: 'Developer A' })
        await rowA.waitFor()
        assert.match((await rowA.innerText()).replace(/[.,]/g, ''), /7434/)
        const dest = path.join(home, dark ? 'night.csv' : 'day.csv')
        await app.evaluate(({ dialog }, dest) => {
          dialog.showSaveDialog = async () => ({ canceled: false, filePath: dest })
        }, dest)
        await w.getByRole('button', { name: 'CSV', exact: true }).click()
        await w.waitForTimeout(150)
        const report = fs.readFileSync(dest, 'utf8')
        assert.match(report, /Developer A/)
        // The file holds what the page shows: one person's numbers stay without anybody else.
        assert.match(report, /Developer B/)
        await rowA.locator('th button').click()
        await w.locator('.crumbs button').filter({ hasText: 'Developer A' }).waitFor()
        await w.locator('.statTable[data-reading=false] tbody tr').first().waitFor()
        fs.rmSync(dest)
        await w.getByRole('button', { name: 'CSV', exact: true }).click()
        await w.waitForTimeout(150)
        assert.ok(!fs.readFileSync(dest, 'utf8').includes('Developer B'))
        // A long list can be searched.
        await w.locator('.crumbs button').filter({ hasText: 'Developer A' }).click()
        await w
          .locator('.orgBody .chips button')
          .filter({ hasText: /プロジェクト|Projekt/ })
          .click()
        const listed = w.locator('.statTable[data-reading=false] tbody tr')
        await listed.nth(7).waitFor()
        await click('usageFind')
        await w.keyboard.type('3')
        await listed.nth(1).waitFor({ state: 'detached' })
        assert.equal(await listed.first().locator('th').innerText(), '3')
        // The share of what failed, and how many that were.
        assert.match(await listed.first().locator('td').nth(3).innerText(), /^\d+\s?% 2$/)
        await w.keyboard.type('x')
        await listed.first().waitFor({ state: 'detached' })
        await w.locator('[data-org=audit]').click()
        await w.locator('[data-org=policy]').click()
        await w.locator('[name=budget]').waitFor()
        await w.locator('[data-org=usage]').click()
        await w.locator('.statTable tbody tr').first().waitFor()
      }
      if (scene === 'welcome' && dark) await w.locator('[data-id=appearance]').selectOption('dark')
      if (scene === 'access') {
        for (const lang of ['en', 'zh-CN', 'zh-TW', 'ko', 'es', 'fr', 'pt-BR', 'ja', 'de']) {
          await w.locator('[data-id=settings]').focus()
          await w.locator('[data-id=settings]').press('Enter')
          await w.locator('[data-id=locale]').selectOption(lang)
          await w.waitForFunction((l) => document.documentElement.lang === l, lang)
          await w.locator('.pageView[role=region]').waitFor()
          await w.locator('.pageView[role=region]').press('Escape')
          await w.waitForFunction(() => (document.activeElement as HTMLElement)?.dataset.id === 'settings')
          assert.ok((await w.locator('main').ariaSnapshot()).length > 100)
        }
        await click('settings')
        await w.locator('[data-theme=contrast]').click()
        await w.locator('[data-id=reduce]').check()
        await w.waitForFunction(() => document.body.classList.contains('reduce'))
        await w.locator('.pageView[role=region]').press('Escape')
        await click('palette')
      }
      if (scene === 'layout') {
        await click('collapse')
        if (dark) await w.locator('.workArea').waitFor()
        else await click('files')
        if (!dark) {
          const handle = w.locator('.areaHandle')
          await handle.focus()
          await handle.press('ArrowLeft')
          await w.waitForFunction(() => !!localStorage.getItem('areaWidth'))
          await handle.press('Enter')
          await w.waitForFunction(() => localStorage.getItem('areaWidth') === '48')
        }
        await click('sidebar')
        await w.locator('aside[data-hidden=false]').waitFor()
      }
      if (await w.locator('.pageView').count()) {
        assert.ok(await w.locator('.pages').evaluate((el) => el.getBoundingClientRect().width === innerWidth))
        assert.ok(await w.locator('.pageView').evaluate((el) => el.scrollWidth <= el.clientWidth))
        assert.equal(await w.locator('main').isVisible(), false)
      }
      if (await w.locator('header.chatHeader').isVisible())
        assert.ok(
          await w
            .locator('header.chatHeader')
            .evaluate((n) => n.clientHeight <= 56 && n.scrollWidth <= n.clientWidth)
        )
      assert.doesNotMatch(
        await w.locator('body').innerText(),
        /\b(?:completed|in_progress|SUCCESS|OPEN|MERGED|CLOSED)\b/
      )
      if (await w.locator('.sendBar .identity').isVisible())
        assert.ok(
          await w.locator('.sendBar .identity').evaluate((n) => n.scrollWidth <= n.clientWidth + 1),
          'Provider controls overflow'
        )
      const audit = await w.evaluate(() => {
        const issues = new Set()
        for (const el of document.querySelectorAll<HTMLElement>('button, input, select, textarea')) {
          if (!el.checkVisibility() || el.closest('.xterm, [inert]')) continue
          if (
            !el.title &&
            !el.getAttribute('aria-label') &&
            !el.getAttribute('aria-labelledby') &&
            !(el as HTMLInputElement).labels?.length &&
            !(el as HTMLInputElement).placeholder &&
            !(el.tagName === 'BUTTON' && el.textContent.trim())
          )
            issues.add(el.outerHTML.slice(0, 100))
        }
        return [...issues]
      })
      assert.deepEqual(audit, [], 'Unnamed controls in ' + scene + ': ' + audit.join(', '))
      if (scene === 'access') {
        assert.equal(await w.locator('[role=log]').getAttribute('aria-live'), 'polite')
        assert.ok((await w.locator('[role=status][aria-atomic=true]').innerText()).length > 0)
      }
      if (process.env.SCENE_MATRIX) await matrix(app, w, scene, [dark])
      await w.waitForTimeout(310)
      // The system draws the page above the window, where a picture of the window does not see it.
      if (scene === 'preview') {
        await inPlace()
        await aside(true)
      }
      await picture(w, path.join(images, scene + (dark ? '-dark' : '') + (english ? '-en' : '') + '.png'))
      if (scene === 'preview') {
        await aside(false)
        await inPlace()
      }
      assert.equal(await w.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      // An area that is too narrow for its controls slides sideways and hides the first of them.
      assert.deepEqual(
        await w.evaluate(() =>
          [...document.querySelectorAll<HTMLElement>('.workArea, .workArea :is(.tabGroup, .paneBar)')]
            .filter(
              (el) => el.scrollLeft > 0 || (el.matches('.paneBar') && el.scrollWidth > el.clientWidth + 1)
            )
            .map((el) => el.className + ' ' + el.scrollWidth + ' > ' + el.clientWidth)
        ),
        []
      )
    }
    if (scene === 'welcome') {
      await app.evaluate(({ dialog }, root) => {
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [root] })
      }, root)
      await click('solo')
      await click('guideOpen')
      await click('trustFolder')
      await w.locator('.introSamples button').first().click()
      assert.ok(await box.inputValue())
    }
    assert.deepEqual(errors, [])
    console.log(scene, 'OK', images)
  } finally {
    server?.close()
    await app?.close()
    if (process.env.SCENE_DIR) fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
