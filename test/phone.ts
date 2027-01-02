const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const https = require('node:https') as typeof import('node:https')
const { randomUUID } = require('node:crypto') as typeof import('node:crypto')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { claudeDouble } = require('./claudeDouble.ts') as { claudeDouble: (dir: string) => string }
type News = import('../shared/phone').PhoneNews

/** The other side of the phone: the window lets one in, and both see the same conversations. */
async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'phone-')))
  const bin = path.join(home, 'bin')
  const project = path.join(home, 'Orbit')
  fs.mkdirSync(project)
  claudeDouble(bin)
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const sid: number = Number(store.project(project))
  store.run("update threads set provider='claude',title='Hours' where id=?", sid)
  store.add(sid, 'user', '時間の丸めを直して')
  store.add(sid, 'assistant', '直しました。', 'claude')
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
      SHIKAKI_TEST_LAN: '1',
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
    await page.locator('.entry.assistant').first().waitFor()
    await page.evaluate(() => window.shikaki.call('mobile', { mode: 'get' }))
    await id('settings').click()
    await page.locator('.pageMenu [data-category=mobile]').click()
    await id('mobileOn').click()
    await page.locator('.pairing img').waitFor()
    const info = await page.evaluate(() => window.shikaki.call('mobile', { mode: 'get' }))
    function post<T = News>(route: string, body: object, token = '') {
      return new Promise<T>((ok, no) => {
        const req = https.request(
          'https://' + info.endpoint + '/' + route,
          {
            method: 'POST',
            rejectUnauthorized: false,
            headers: {
              'Content-Type': 'application/json',
              'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 20_0 like Mac OS X)',
              Origin: 'https://' + info.endpoint,
              Authorization: 'Bearer ' + token
            }
          },
          (res) => {
            let content = ''
            res.on('data', (s) => (content += s))
            res.on('end', () =>
              res.statusCode === 200 ? ok(JSON.parse(content)) : no(Error(res.statusCode + content))
            )
          }
        )
        req.on('error', no)
        req.end(JSON.stringify(body))
      })
    }
    // The page of the phone comes from the app itself.
    for (const [url, type] of [
      ['/', 'text/html'],
      ['/mobile.js', 'application/javascript'],
      ['/mobile.css', 'text/css']
    ])
      await new Promise<void>((ok, no) =>
        https
          .get('https://' + info.endpoint + url, { rejectUnauthorized: false }, (res) => {
            res.resume()
            assert.ok(res.headers['content-type']?.startsWith(type))
            res.on('end', ok)
          })
          .on('error', no)
      )
    const { token } = await post<{ token: string }>('pair', { code: new URL(info.url).hash.slice(1) })
    await page.getByText('iPhone · 127.0.0.1').waitFor()
    await page.getByText('つながっています').waitFor()
    if (process.env.SCENE_DIR) await picture(page, path.join(process.env.SCENE_DIR, 'phone-settings.png'))
    await page.keyboard.press('Escape')

    const first = await post('sync', { at: 0, sid }, token)
    assert.equal(first.chat?.title, 'Hours')
    assert.equal(first.list?.projects.find((p) => p.trusted)?.root, project)
    // The answer waits until the window changes something.
    const waits = post('sync', { at: first.at, sid }, token)
    await page.evaluate((sid) => window.shikaki.call('organize', { sid, title: 'Hours and minutes' }), sid)
    assert.equal((await waits).chat?.title, 'Hours and minutes')

    // What begins on the phone appears in the list, and the window stays where it is.
    const made = await post<number>(
      'create',
      { project: first.list!.projects[0].id, body: '集計の丸めも見て', key: randomUUID() },
      token
    )
    await page.locator('.sideRow, .rowBox').filter({ hasText: '集計の丸めも見て' }).first().waitFor()
    const state = await page.evaluate(() => window.shikaki.call('state', {}))
    assert.equal(state.t?.id, sid)
    let at = 0
    const talk = new Map<number, import('../shared/model').ChatMessage>()
    for (let i = 0; i < 60; i++) {
      const news = await post('sync', { at, sid: made }, token)
      at = news.at
      for (const m of news.messages ?? []) if (typeof m === 'object') talk.set(m.id, m)
      if ([...talk.values()].some((m) => m.role === 'assistant')) break
    }
    assert.ok([...talk.values()].some((m) => m.role === 'assistant' && m.body))
    console.log('phone and window OK')
  } finally {
    await app.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
void main()
