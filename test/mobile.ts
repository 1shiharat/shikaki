const picture = require('./picture.ts')
const path = require('node:path')
const fs = require('node:fs')
const assert = require('node:assert/strict')
async function handset() {
  const { app, BrowserWindow } = require('electron')
  app.setPath('logs', path.join(app.getPath('userData'), 'logs'))
  await app.whenReady()
  const win = new BrowserWindow({
    width: 390,
    height: 844,
    useContentSize: true,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'handset' }
  })
  win.webContents.session.setCertificateVerifyProc(
    (
      { hostname, certificate }: { hostname: string; certificate: { data: string } },
      cb: (status: number) => void
    ) => {
      const fp = new (require('node:crypto').X509Certificate)(certificate.data).fingerprint256
      cb(hostname === '127.0.0.1' && fp === process.env.TEST_FINGERPRINT ? 0 : -2)
    }
  )
  await win.loadURL(process.env.TEST_ENDPOINT)
}
type Options = import('../shared/model').AgentOptions
const answer = [
  '検索結果の表示を直しました。',
  '',
  '- 件数が 0 の時に、空の表ではなく案内を出します',
  '- 並び順は **更新日の新しい順** に固定しました',
  '',
  '```ts',
  'const found = items.filter((x) => x.title.includes(query)).sort(byDate)',
  '```',
  '',
  '残りは、件数が多い時の読み込みです。続けますか？'
].join('\n')
async function exercise() {
  const { _electron } = require('playwright') as typeof import('playwright')
  const temp = (require('node:os') as typeof import('node:os')).tmpdir()
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(temp, 'handset-')))
  const s = require('../dist/main/storage/store').open(':memory:')
  const { runner } = require('../dist/main/sessions/runner') as typeof import('../main/sessions/runner')
  const { desk } = require('../dist/main/network/desk') as typeof import('../main/network/desk')
  const folder = (name: string) => {
    const root = path.join(dir, name)
    fs.mkdirSync(root)
    const sid = Number(s.project(root))
    s.set('trusted:' + root, 'yes')
    return { root, sid }
  }
  const site = folder('site'),
    report = folder('report'),
    strange = folder('strange')
  s.set('trusted:' + strange.root, '')
  const hour = 3600000
  const now = Date.now()
  const talk = (sid: number, title: string, provider: string, updated: number, more = '') =>
    s.run(`update threads set title=?,provider=?,updated=?${more} where id=?`, title, provider, updated, sid)
  const another = (from: number) =>
    Number(s.create(s.get('select project from threads where id=?', from).project, 'claude'))
  const old = another(report.sid),
    failed = another(site.sid),
    home = another(report.sid)
  s.add(site.sid, 'user', '検索結果の表示を確認してください。')
  for (const [name, input] of [
    ['Read', { file_path: site.root + '/src/search.ts' }],
    ['Bash', { command: 'npm test' }]
  ] as const)
    s.add(
      site.sid,
      'tool',
      JSON.stringify({ name, kind: 'tool', status: 'completed', input, output: 'ok', duration: 900 })
    )
  s.add(site.sid, 'assistant', answer, 'claude')
  s.add(report.sid, 'user', '先月の数字を表にまとめてください。')
  s.add(report.sid, 'assistant', '表にまとめました。確認をお願いします。', 'codex')
  s.add(old, 'user', '用語の一覧を作って')
  s.add(old, 'assistant', '42 語を `docs/terms.md` にまとめました。', 'claude')
  s.add(failed, 'user', '依存の更新')
  s.add(failed, 'failed', 'connect ETIMEDOUT')
  s.add(home, 'assistant', '今朝の変更は 3 件です。', 'claude')
  talk(site.sid, '検索結果の表示', 'claude', now - 60000)
  talk(report.sid, '月次の表', 'codex', now - hour / 2, ',unread=1')
  talk(old, '用語の一覧', 'claude', now - 26 * hour)
  talk(failed, '依存の更新', 'opencode', now - 2 * hour)
  talk(home, '見回り', 'claude', now - 3 * hour, ',bot=1')
  const asked: unknown[] = []
  let reply: (() => void) | undefined
  let d: ReturnType<typeof desk> | undefined
  const changed = () => d?.changed()
  const r: ReturnType<typeof runner> = runner(s, changed, {
    execute: async ({ body, ask, emit, signal }: Options) => {
      if (body.includes('ブランチ'))
        asked.push(
          await ask(
            'permission',
            {
              name: 'Bash',
              input: { command: 'git push --set-upstream origin search', description: 'ブランチを送る' }
            },
            ['allow', 'allowInChat']
          )
        )
      if (body.includes('どちら'))
        asked.push(
          await ask('question', {
            questions: [
              {
                id: '0',
                question: '並び順はどちらにしますか？',
                allowFreeText: true,
                options: [
                  { label: '更新日の新しい順', description: '今の一覧と同じ' },
                  { label: '名前の順', description: '探しやすい' }
                ]
              }
            ]
          })
        )
      for (const part of ['受け取りました。', body, ' を進めます。']) emit(part)
      await new Promise<void>((ok) => {
        reply = ok
        signal.addEventListener('abort', () => ok(), { once: true })
      })
      signal.throwIfAborted()
      emit('\n\n終わりました。')
      return {}
    }
  })
  d = desk({
    s,
    r,
    events: changed,
    bots: () =>
      [
        { id: 1, name: 'モリ', hue: 'moss', seed: 7, picture: 0, paused: false, home, line: '' },
        { id: 2, name: '見張り番', hue: 'iris', seed: 21, picture: 0, paused: true, home: 0, line: '' }
      ] as unknown as import('../shared/bots').Bot[],
    handoffs: () => [],
    providers: () => ['claude', 'codex', 'opencode'],
    trusted: (root) => root !== strange.root
  })
  const server = (require('../dist/main/network/lan') as typeof import('../main/network/lan')).lan(d, () => [
    { address: '127.0.0.1', netmask: '255.0.0.0' }
  ])
  let app: import('playwright').ElectronApplication | undefined
  try {
    const info = await server.manage({ mode: 'on', value: '127.0.0.1' })
    app = await _electron.launch({
      args: [
        __filename,
        '--user-data-dir=' + path.join(dir, 'data'),
        '--disable-background-networking',
        '--disable-backgrounding-occluded-windows',
        '--lang=ja'
      ],
      env: {
        ...(process.env as Record<string, string>),
        HOME: dir,
        TEST_FINGERPRINT: info.fingerprint,
        TEST_ENDPOINT: info.url
      }
    })
    const w = await app.firstWindow()
    w.setDefaultTimeout(20000)
    const errors: string[] = []
    w.on('pageerror', (e) => errors.push(String(e)))
    w.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
    const shot = async (name: string) => {
      if (process.env.SCENE_DIR && (name === 'mobile' || process.env.SCENE_MORE))
        await picture(w, path.join(process.env.SCENE_DIR, name + '.png'))
    }
    const fits = async () =>
      assert.ok(
        await w.evaluate(() => document.documentElement.scrollWidth <= innerWidth && !scrollY),
        'wider than the phone'
      )
    const row = (sid: number) => w.locator(`.phoneRow[data-sid="${sid}"]`)
    const back = w.locator('[data-id="back"]')
    const box = w.locator('.phoneBox textarea')
    const send = w.locator('[data-id="send"]')
    const said = (sid: number) => s.history(sid).filter((m: { role: string }) => m.role === 'user')
    const until = async (ready: () => boolean) => {
      const end = Date.now() + 7000
      while (!ready() && Date.now() < end) await new Promise((ok) => setTimeout(ok, 20))
      assert.ok(ready())
    }

    // The list says what needs the person first.
    await row(site.sid).waitFor()
    assert.equal(new URL(w.url()).hash, '')
    const groups = await w
      .locator('.phoneHome section')
      .evaluateAll((all) => all.map((x) => (x as HTMLElement).dataset.group))
    assert.deepEqual(groups.slice(0, 2), ['needed', 'unread'])
    assert.equal(await w.locator('.phoneCrew button').count(), 2)
    await fits()
    await shot('phone-list')
    await w.locator('.phoneSearch input').fill('用語')
    await row(site.sid).waitFor({ state: 'detached' })
    assert.equal(await row(old).count(), 1)
    await w.locator('.phoneSearch .iconButton').click()

    // Opening reads it. The words come as they are written.
    await row(report.sid).click()
    await w.locator('.entry.assistant').first().waitFor()
    await until(() => !s.thread(report.sid).unread)
    await back.click()
    await row(site.sid).click()
    await w.locator('.prose pre').waitFor()
    assert.match(await w.locator('.phoneTitle small').innerText(), /site/)
    await fits()
    await shot('phone-chat')
    await box.fill('次へ進めてください。')
    await w.reload()
    await w.locator('.prose pre').waitFor()
    assert.equal(await box.inputValue(), '次へ進めてください。')
    await send.click()
    await w.locator('.entry.user', { hasText: '次へ進めてください。' }).waitFor()
    assert.equal(await box.inputValue(), '')
    await w.locator('.entry.assistant', { hasText: 'を進めます。' }).waitFor()
    await w.locator('[data-id="stopLive"]').waitFor()

    // While it works: wait in line, take it back, stop, and let the rest go on.
    await box.fill('テストも足して')
    await w.locator('[data-id="sendNow"]').waitFor()
    await fits()
    await send.click()
    await w.locator('.phoneQueued').waitFor()
    await box.fill('文書も直して')
    await shot('phone-busy')
    await send.click()
    await w.locator('.phoneQueued').nth(1).waitFor()
    await w.locator('.phoneQueued [data-id="cancel"]').first().click()
    await w.locator('.phoneQueued').nth(1).waitFor({ state: 'detached' })
    await w.locator('[data-id="stopLive"]').click()
    await w.locator('[data-id="release"]').click()
    await until(() => said(site.sid).at(-1).body === '文書も直して')
    await until(() => !!reply)
    reply!()
    await w.locator('.live').waitFor({ state: 'detached' })

    // A permission and a question are answered with the same cards as at the computer.
    await box.fill('ブランチを送って')
    await send.click()
    await w.locator('.question .askCommand').waitFor()
    await fits()
    await shot('mobile')
    await back.click()
    assert.equal(await row(site.sid).getAttribute('data-state'), 'waiting')
    assert.match(await w.title(), /^\(1\)/)
    await shot('phone-waiting')
    await row(site.sid).click()
    await w.locator('.question [data-id="allow"]').click()
    await until(() => asked.length === 1)
    assert.equal(asked[0], 0)
    await w.locator('.question').waitFor({ state: 'detached' })
    await w.locator('.live').waitFor()
    await w.waitForTimeout(100)
    reply!()
    await w.locator('.live').waitFor({ state: 'detached' })
    await box.fill('どちらの順がいいか聞いて')
    await send.click()
    await w.locator('.question .choices label').nth(1).click()
    await fits()
    await shot('phone-question')
    await w.locator('.questionActions .primary').click()
    await until(() => asked.length === 2)
    assert.equal(asked[1], '{"0":"名前の順"}')
    await w.locator('.live').waitFor()
    await w.waitForTimeout(100)
    reply!()
    await w.locator('.live').waitFor({ state: 'detached' })

    // Another one begins in a trusted folder. The others are not offered.
    await back.click()
    await w.locator('[data-id="new"]').click()
    const names = await w.locator('.phoneStart option').allInnerTexts()
    assert.ok(names.includes('site') && names.includes('report') && !names.includes('strange'))
    await w.locator('.phoneStart select').selectOption({ label: 'report' })
    await w.locator('.phoneStart textarea').fill('グラフを足してください。')
    await shot('phone-new')
    await w.locator('[data-id="begin"]').click()
    await w.locator('.phoneTalk .entry.user', { hasText: 'グラフを足してください。' }).waitFor()
    await until(() => !!r.active.size)
    await w.waitForTimeout(100)
    reply!()
    await w.goBack()
    await row(site.sid).waitFor()
    await row(strange.sid).waitFor({ state: 'detached' })

    // The same in the dark, on a tablet, and in another language.
    await w.emulateMedia({ colorScheme: 'dark' })
    await shot('phone-dark-list')
    await row(site.sid).click()
    await w.locator('.prose pre').first().waitFor()
    await shot('phone-dark-chat')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1100, 800))
    await w.locator('.phone[data-wide="true"] .phoneHome').waitFor()
    await fits()
    await w.emulateMedia({ colorScheme: 'light' })
    await shot('phone-wide')
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(390, 844))
    await w.locator('.phone[data-wide="false"]').waitFor()

    // A line that broke comes back by itself. A key that was taken back does not.
    await w.context().setOffline(true)
    await w.locator('.phoneLine').waitFor({ timeout: 15000 })
    await box.fill('届かない間は残る')
    assert.ok(await send.isDisabled())
    await fits()
    await shot('phone-lost')
    await w.context().setOffline(false)
    await w.locator('.phoneLine').waitFor({ state: 'detached', timeout: 15000 })
    assert.equal(await box.inputValue(), '届かない間は残る')
    assert.deepEqual(
      errors.filter((x) => !/ERR_INTERNET_DISCONNECTED|Failed to fetch/.test(x)),
      []
    )
    const client = (await server.manage({ mode: 'get' })).devices[0]
    await server.manage({ mode: 'revoke', value: client.id })
    await w.locator('.phoneOver h1').waitFor()
    assert.equal(await w.locator('.entry, .phoneRow').count(), 0)
    await shot('phone-over')
    console.log('mobile HTTPS browser OK')
  } finally {
    await app?.close()
    server.stop()
    for (const c of r.active.values()) c.abort()
    await new Promise((ok) => setTimeout(ok, 50))
    s.db.close()
    fs.rmSync(dir, { force: true, recursive: true })
  }
}
if (process.versions.electron) void handset()
else void exercise()
