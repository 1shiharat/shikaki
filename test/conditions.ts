const writing = require('./writing.ts') as import('./writing').Writing
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const assert = require('node:assert/strict')
const path = require('node:path')
const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
const { defaults } = require('../dist/main/organization/org') as typeof import('../main/organization/org')
const { initial, noRule } = require('../dist/core/inbox/rooms') as typeof import('../core/inbox/rooms')
const actions = {
  work: 'workItem',
  library: 'library',
  connectors: 'connectors',
  inbox: 'inbox',
  org: 'statistics',
  directory: 'directory',
  operations: 'operations',
  handoff: 'exchange',
  simulate: 'simulate',
  provenance: 'provenance',
  git: 'changes',
  files: 'list',
  preview: 'ports',
  terminal: 'terminal',
  trees: 'treeOptions',
  search: 'search',
  sessions: 'select',
  chat: 'send'
}
const modes = ['empty', 'loading', 'error', 'denied', 'many']
async function exercise() {
  const home = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'conditions-'))
  const db = open(path.join(home, 'studio.db'))
  db.project(home)
  require('./fixtureTrust.ts')(db, home)
  db.db.close()
  const app = await _electron.launch({
    args: ['.', '--user-data-dir=' + home, '--disable-background-networking'],
    env: { ...process.env, SHIKAKI_CLI_PATH: '', SHIKAKI_TEST_AI: '1', HOME: home, SHIKAKI_HOME: home }
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(20000)
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    const click = (id: string) =>
      page
        .locator('[data-id="' + id + '"]')
        .first()
        .click()
    await page.locator('aside').waitFor()
    const snapshot = await page.evaluate(async () => {
      localStorage.lang = 'ja'
      return window.shikaki.call('state')
    })
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1010, 760))
    for (const [panel, target] of Object.entries(actions)) {
      if (process.env.PANELS && !process.env.PANELS.split(',').includes(panel)) continue
      for (const mode of modes) {
        const count = mode === 'many' ? 120 : mode === 'empty' ? 0 : 1
        const ids = Array.from({ length: count }, (_, i) => i + 1)
        const self = crypto.randomUUID()
        const rows = ids.map((n) => ({
          value: String(n),
          name: 'Studio ' + n,
          active: n,
          calls: n * 4,
          failures: n % 2,
          denials: 0,
          retries: 0,
          cost: null,
          tokens: n * 90,
          ms: 110 * n,
          retained: null,
          prior: n
        }))
        const unit = crypto.randomUUID()
        const members = ids.map((n) => ({
          id: crypto.randomUUID(),
          person: 'Example ' + n,
          revoked: false,
          editable: true,
          access: 'member',
          units: panel === 'inbox' ? [unit] : []
        }))
        const now = Date.now()
        const account = crypto.randomUUID()
        const links = ids.map((n) => ({
          id: crypto.randomUUID(),
          rev: 1,
          revision: 1,
          sent: Math.floor(now / 1000),
          state: 'pending',
          from: 'other',
          to: self,
          owner: 'other',
          approver: 'other',
          packet: {
            goal: 'Review ' + n,
            progress: 'Tests',
            files: 'a.ts',
            decisions: '',
            unresolved: '',
            from: 'Team'
          },
          result: '',
          evidence: []
        }))
        const entries = ids.map((n) => ({
          kind: 'skill',
          name: 'Review ' + n,
          version: 1,
          description: 'Example',
          body: 'Read the tests',
          permissions: ['instructions'],
          author: 'Studio',
          state: 'published',
          eligible: true,
          installs: 0,
          rating: null,
          mode: 'optional',
          digest: String(n).padStart(64, '0')
        }))
        const current = {
          ...snapshot,
          org: ['org', 'directory', 'operations', 'handoff', 'inbox'].includes(panel)
            ? {
                org: self,
                name: 'Studio',
                self,
                access: 'owner',
                person: 'Example',
                rights: ['read', 'use', 'manage', 'audit', 'govern', 'publish'],
                policy: defaults,
                schema: 2,
                funds: [],
                pending: 0,
                spent: null,
                known: 0,
                minimum: 1
              }
            : null,
          threads:
            panel === 'sessions'
              ? ids.map((n) => ({ ...snapshot.t!, id: n, title: 'Review ' + n }))
              : snapshot.threads,
          messages:
            panel === 'chat'
              ? ids.map((n) => ({
                  id: n,
                  sid: 1,
                  role: n % 2 ? 'user' : 'assistant',
                  body: 'Review ' + n,
                  created: now,
                  provider: 'local'
                }))
              : []
        }
        const data: Record<string, unknown> = {
          state: current,
          workItem: {
            ...snapshot.focus,
            request: 'Review',
            evidence: ids.map((n) => ({ kind: 'testing', value: 'Example ' + n }))
          },
          library: { entries, active: [], local: [], damaged: 0 },
          skills: {
            list: entries.map((x) => ({
              ref: x.digest,
              name: x.name,
              description: x.description,
              tags: [],
              version: x.version,
              group: 'shared',
              author: x.author,
              enabled: false,
              usable: true,
              recommended: false,
              files: 1,
              note: '',
              created: now,
              updated: now,
              times: 0,
              used: 0,
              placed: []
            }))
          },
          connectors: ids.map((n) => ({
            id: n === 1 ? account : crypto.randomUUID(),
            config: { name: 'Studio ' + n, target: 'Room', service: 'slack' }
          })),
          inbox: {
            items: ids.map((n) => ({
              id: String(n),
              account,
              room: String(n),
              preference: initial,
              rule: noRule,
              recipient: 'Team',
              sender: 'Example ' + n,
              subject: 'Review ' + n,
              at: now,
              body: 'Test ' + n,
              link: '',
              unread: true
            })),
            digest: count,
            quiet: { start: 21, end: 7 }
          },
          statistics: {
            rows,
            hidden: false,
            inactive: 0,
            attention: { pending: count, reviews: count, older: 0, failed: null, inbox: null }
          },
          directory: {
            departments:
              panel === 'inbox' ? [{ id: unit, name: 'Studio', path: [unit], kind: 'department' }] : [],
            roles: [],
            people: members,
            links: []
          },
          operations: {
            history: [],
            shared: links.map((v, i) => ({
              ...v,
              kind: 'inbox',
              unit,
              owner: self,
              body: 'Review ' + i,
              created: now / 1000,
              due: now / 1000
            }))
          },
          exchange: links,
          simulate: {
            allowed: true,
            approvals: [],
            issues: [],
            conflicts: [],
            sources: rows.map((x) => ({ name: x.name, rules: { version: 1 } }))
          },
          provenance: count
            ? { status: 'check', record: { agent: 'local', tests: members.map((m) => m.person) } }
            : { status: 'unknown' },
          changes: {
            branch: 'main',
            branches: ['main'],
            files: ids.map((n) => ({ file: 'src/test' + n + '.ts', staged: false, code: 'M' })),
            history: []
          },
          patch: { version: '1', text: '@@ -1 +1 @@\n-hello\n+world' },
          list: ids.map((n) => ({ name: 'file' + n + '.ts', dir: false })),
          fileHistory: { undo: '', redo: '' },
          browse: { entries: [], url: '' },
          downloads: [],
          marks: [],
          often: [],
          siteIcons: {},
          ports: ids.slice(0, 18).map((n) => 3000 + n),
          terminal: ids.map((n) => 'Studio ' + n).join('\r\n'),
          terminals: [],
          checkouts: {
            list: [
              {
                project: snapshot.t!.project,
                root: home,
                state: 'ready',
                repo: home,
                name: 'Studio',
                main: true,
                branch: 'main',
                changes: 0,
                conflicts: 0,
                ahead: 0,
                behind: 0,
                upstream: ''
              }
            ],
            unopened: []
          },
          treeOptions: {
            base: ids.length ? 'fix/1' : 'main',
            branches: ids.map((n) => 'fix/' + n),
            folder: '/studio',
            commands: { setup: '', start: '', test: '', copy: [], auto: false }
          },
          search: ids.map((id) => ({ id, at: now, who: {}, before: '', hit: 'Studio', after: ' ' + id })),
          outline: [],
          history: []
        }
        await app.evaluate(
          ({ ipcMain }, { data, target, mode }) => {
            ipcMain.removeHandler('request')
            let first = true
            ipcMain.handle('request', async (_, key: string, request?: { command?: { action?: string } }) => {
              if (key === 'operations' && request?.command?.action === 'share')
                throw Error('Unexpected sharing')
              if (key === target && (first || (key === 'inbox' && request?.command?.action === 'refresh'))) {
                if (request?.command?.action !== 'refresh') first = false
                if (mode === 'loading') await new Promise((resolve) => setTimeout(resolve, 3500))
                if (mode === 'denied') throw Error('EACCES')
                if (mode === 'error') throw Error('Timeout')
              }
              return data[key]
            })
          },
          { data, target, mode }
        )
        // Each fixture starts without a previously selected workspace tab.
        await page.evaluate((sid) => {
          localStorage.removeItem(`pane:${sid}`)
          localStorage.removeItem(`area:${sid}`)
          localStorage.setItem('mode', 'development')
        }, snapshot.t?.id)
        await page.reload()
        await page.locator('aside').waitFor()
        const trigger = !['many', 'empty'].includes(mode)
        console.log(panel, mode)
        if (panel === 'sessions') {
          if (trigger) await page.locator('.session .thread').first().click()
        } else if (panel === 'chat') {
          if (trigger) {
            const box = writing(page)
            await box.fill('Example')
            await box.press('Enter')
          }
        } else if (panel === 'inbox') {
          await page.locator('button[data-mode=inbox]').click()
        } else if (['library', 'connectors'].includes(panel)) {
          await click('settings')
          await page.locator('.pageMenu [data-id=' + panel + ']').click()
        } else if (panel === 'org') {
          await click('org')
          if (mode === 'many') await page.locator('[data-org=usage]').click()
        } else if (panel === 'directory') {
          await click('org')
          await page.locator('[data-org=team]').click()
        } else if (['operations', 'handoff'].includes(panel)) {
          await click('org')
          await page.locator('[data-org=shared]').click()
        } else if (['work', 'simulate', 'provenance'].includes(panel)) {
          await click('chatMenu')
          await page.locator('.menu [data-id=work]').click()
          if (panel === 'simulate' || panel === 'provenance') {
            const container = page.locator('[data-id=' + panel + ']')
            await container.locator('summary').first().click()
            if (panel === 'simulate') await container.locator('.checkNow').click()
            if (panel === 'provenance') {
              await container.locator('[name=path]').fill('demo.ts')
              await container.locator('button').first().click()
            }
          }
        } else if (panel === 'search') {
          await click('chatMenu')
          await page.locator('.menu [data-id=search]').click()
          await page.locator('.searchPane input').fill('Studio')
          // What is found follows the typing after a moment.
          if (mode === 'empty') await page.locator('.searchPane [role=status]').waitFor()
          if (mode === 'many') await page.locator('.searchHit').nth(20).waitFor()
        } else if (panel === 'trees') {
          await click('newWorktree')
        } else {
          await click(panel)
        }
        if (trigger && panel !== 'preview')
          await page
            .locator(mode === 'loading' ? '.progressLine[data-on=true]' : '.toast[data-kind=error]')
            .first()
            .waitFor({ state: mode === 'loading' ? 'attached' : 'visible' })
        if (trigger && panel === 'preview') await page.locator('.browserPane .startPage p').first().waitFor()
        await page.evaluate(
          () =>
            new Promise<void>((resolve) =>
              requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
            )
        )
        const subject =
          panel === 'org'
            ? '.statTable tbody tr'
            : panel === 'directory'
              ? '.people'
              : panel === 'handoff'
                ? '[data-id=handoffs]'
                : panel === 'simulate'
                  ? '[data-id=simulate]'
                  : panel === 'provenance'
                    ? '[data-id=provenance]'
                    : ''
        if (subject && (panel !== 'org' || mode === 'many')) {
          await page
            .locator(subject)
            .first()
            .evaluate((e) => e.scrollIntoView({ block: 'start' }))
          if (panel === 'directory' && mode === 'many')
            assert.equal((await page.locator('.people > li').count()) >= 100, true)
        }
        if (panel === 'library' && mode === 'many')
          await page.locator('.shelfCard').first().scrollIntoViewIfNeeded()
        if (panel === 'handoff' && mode === 'many')
          await page.locator('[data-id=handoffs] article').first().scrollIntoViewIfNeeded()
        assert.equal(
          await page.evaluate(() => document.body.scrollWidth > innerWidth + 1),
          false,
          panel + ' ' + mode
        )
        // What could not be read is not told as nothing.
        if (panel === 'inbox')
          assert.equal(
            await page.locator('[data-filter=needed] b').count(),
            ['empty', 'many'].includes(mode) ? 1 : 0,
            mode
          )
        if (process.env.SCENE_DIR)
          await picture(page, path.join(process.env.SCENE_DIR, panel + '-' + mode + '.png'))
        if (
          ['work', 'inbox', 'connectors', 'library', 'files', 'git', 'search'].includes(panel) &&
          ['error', 'denied'].includes(mode)
        ) {
          await click('retryRead')
          await page.locator('[data-id=retryRead]').waitFor({ state: 'detached' })
        }
        if (panel === 'operations' && ['error', 'denied'].includes(mode)) {
          await click('retryNotes')
          await page.locator('[data-id=retryNotes]').waitFor({ state: 'detached' })
        }
        if (panel === 'inbox' && mode === 'many') {
          await page.locator('[data-filter=unneeded]').click()
          await page.locator('[data-id=chatTitle]').filter({ hasText: 'Review 1' }).waitFor()
          await click('contactMenu')
          await page.locator('.menu [data-id=giveTeam]').click()
          const dialog = page.locator('[data-id=shareDialog]')
          await dialog.waitFor()
          assert.match(await dialog.locator('textarea').inputValue(), /Review 1[\s\S]*Test 1$/)
          await dialog.locator('select').nth(0).selectOption(unit)
          await dialog.locator('select').nth(1).selectOption(members[0].id)
          await dialog.locator('input[type=datetime-local]').fill('2027-01-02T10:00')
          if (process.env.SCENE_DIR) await picture(page, path.join(process.env.SCENE_DIR, 'assignment.png'))
          assert.equal(await dialog.locator('select').nth(1).inputValue(), members[0].id)
          // A refresh can revoke access without changing the organization or thread ID.
          await app.evaluate(
            ({ ipcMain, BrowserWindow }, { data, current }) => {
              ipcMain.removeHandler('request')
              const blocked: Record<string, unknown> = {
                ...data,
                state: { ...current, org: { ...current.org, blocked: true } },
                connectors: [],
                inbox: { items: [], digest: 0, quiet: { start: 21, end: 7 } }
              }
              ipcMain.handle('request', (_, key: string) => blocked[key])
              BrowserWindow.getAllWindows()[0].webContents.send('event', 'refresh')
            },
            { data, current }
          )
          await dialog.waitFor({ state: 'detached' })
          await page.locator('.mailroom').waitFor()
          assert.doesNotMatch(await page.locator('.mailroom').innerText(), /Review 1/)
        }
        assert.deepEqual(errors, [])
      }
    }
  } finally {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
void exercise()
