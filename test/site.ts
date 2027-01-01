const { _electron } = require('playwright') as typeof import('playwright')
const { pathToFileURL } = require('node:url') as typeof import('node:url')
const fs = require('node:fs') as typeof import('node:fs')
const assert = require('node:assert/strict')
async function site() {
  const home = fs.mkdtempSync(require('node:os').tmpdir() + '/site-')
  const app = await _electron.launch({
    args: ['test/hosting/window.ts', '--user-data-dir=' + home, '--disable-background-networking']
  })
  try {
    const page = await app.firstWindow()
    const external: string[] = []
    const broken: string[] = []
    page.on('request', (r) => {
      if (!r.url().startsWith('file:')) external.push(r.url())
    })
    page.on('pageerror', (error) => broken.push(error.message))
    for (const [lang, file] of [
      ['en', 'site/index.html'],
      ['ja', 'site/ja.html']
    ]) {
      const html = fs.readFileSync(file, 'utf8')
      for (const [, name] of html.matchAll(/(?:href|src)="([^":#]+)"/g))
        assert.ok(fs.existsSync('site/' + name), name)
      assert.ok(fs.existsSync('site/share-' + lang + '.png'))
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' })
      await page.goto(pathToFileURL(file).href)
      assert.equal(await page.locator('html').getAttribute('lang'), lang)
      for (const [, id] of html.matchAll(/href="#([a-z]+)"/g))
        assert.equal(await page.locator('[id="' + id + '"]').count(), 1, id)
      for (const width of [320, 390, 768, 1024, 1440]) {
        await page.setViewportSize({ width, height: 800 })
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), lang + width)
        for (const step of [1, 2, 3, 4]) {
          await page.locator('[data-go="' + step + '"]').click()
          assert.ok(
            await page.locator('.log').evaluate((log) => log.scrollHeight <= log.clientHeight + 1),
            [lang, width, step].join(' ')
          )
        }
      }
      // The same work, another person and another agent.
      await page.locator('[data-go="3"]').click()
      assert.match(await page.locator('.person').innerText(), /Morgan/)
      assert.match(await page.locator('.composer').innerText(), /Claude Code/)
      await page.locator('[data-go="4"]').click()
      assert.match(await page.locator('.person').innerText(), /Sky/)
      assert.ok(await page.locator('.stamp').isVisible())

      const answers = () =>
        page.locator('.gate li b').evaluateAll((all) => all.map((b) => b.className).join(' '))
      for (const [level, expected] of [
        ['read', 'go no no no'],
        ['full', 'go go go go'],
        ['edit', 'go go ask ask']
      ]) {
        await page.locator('.gate button[data-level=' + level + ']').click()
        assert.equal(await answers(), expected)
      }
      await page.locator('.border button[data-mode=solo]').click()
      assert.equal(await page.locator('.leave li:visible').count(), 0)
      await page.locator('.border button[data-mode=team]').click()
      assert.equal(await page.locator('.leave li:visible').count(), 5)

      const find = page.locator('.find input')
      await find.fill('ｇｉｔｈｕｂ')
      assert.equal(await page.locator('.palette li:visible').count(), 1)
      await find.fill('zzz')
      assert.ok(await page.locator('.empty').isVisible())
      await find.fill('')
      assert.equal(await page.locator('.palette li:visible').count(), 14)
    }
    // It moves by itself until someone stops it.
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.reload()
    const demo = page.locator('#demo')
    await demo.scrollIntoViewIfNeeded()
    await page.locator('#demo[data-step="2"]').waitFor({ timeout: 15000 })
    await page.locator('[data-pause]').click()
    assert.equal(await demo.evaluate((element) => element.classList.contains('playing')), false)
    assert.deepEqual(external, [])
    assert.deepEqual(broken, [])
    console.log('Website: two languages, five widths, every button, nothing loaded from outside')
  } finally {
    await app.close()
  }
}
void site()
