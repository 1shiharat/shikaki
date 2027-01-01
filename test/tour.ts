const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const { pathToFileURL } = require('node:url') as typeof import('node:url')
const fs = require('node:fs') as typeof import('node:fs')
const assert = require('node:assert/strict')
async function tour() {
  const home = fs.mkdtempSync(require('node:os').tmpdir() + '/tour-')
  const app = await _electron.launch({
    args: ['test/hosting/window.ts', '--user-data-dir=' + home, '--disable-background-networking']
  })
  try {
    const page = await app.firstWindow()
    const external: string[] = []
    page.on('request', (r) => {
      if (!r.url().startsWith('file:')) external.push(r.url())
    })
    await page.goto(pathToFileURL('docs/tour/index.html').href)
    for (const lang of ['en', 'ja']) {
      assert.equal(await page.locator('html').getAttribute('lang'), lang)
      for (const width of [360, 1152]) {
        await page.setViewportSize({ width, height: 768 })
        await page.evaluate(() => window.scrollTo(0, 0))
        await page.emulateMedia({ colorScheme: width === 360 ? 'dark' : 'light' })
        assert.equal(
          await page.evaluate(() => Array.from(document.images).filter((img) => img.naturalWidth > 0).length),
          8
        )
        for (const name of ['accept', 'ai-accounts'])
          assert.equal(await page.locator('img[src$="/' + name + '.png"]').count(), 1)
        assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
        if (process.env.SCENE_DIR)
          await picture(page, process.env.SCENE_DIR + '/tour-' + lang + width + '.png')
        await page.locator('header a').click()
        assert.ok(page.url().endsWith('#start'))
      }
      await page.locator('nav a').click()
    }
    assert.deepEqual(external, [])
    console.log('Two languages, two widths, all images local')
  } finally {
    await app.close()
  }
}
void tour()
