const picture = require('./picture.ts')
import type { ElectronApplication, Page } from 'playwright'
const { themes } = require('../dist/shared/theme') as typeof import('../shared/theme')
const path = require('node:path') as typeof import('node:path')
async function matrix(app: ElectronApplication, page: Page, scene: string, variants = [false, true]) {
  const saved = await page.evaluate(() => ({
    lang: document.documentElement.lang,
    options: localStorage.options || '{}'
  }))
  const dimensions = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getSize())
  const resize = (size: number[]) =>
    app.evaluate(
      ({ BrowserWindow }, [width, height]) => BrowserWindow.getAllWindows()[0].setSize(width, height),
      size
    )
  const select = async (lang: string, options: string) => {
    await page.evaluate(
      async ({ lang, options }) => {
        for (const [key, value] of Object.entries({ lang, options })) {
          localStorage.setItem(key, value)
          dispatchEvent(new StorageEvent('storage', { key, newValue: value }))
        }
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
        )
        if (document.documentElement.lang !== lang || document.documentElement.scrollWidth > innerWidth)
          throw Error(
            'Layout ' +
              lang +
              ' ' +
              document.documentElement.lang +
              ' ' +
              innerWidth +
              ' ' +
              document.documentElement.scrollWidth +
              ' ' +
              [...document.querySelectorAll('*')]
                .filter((item) => item.getBoundingClientRect().right > innerWidth)
                .slice(0, 5)
                .map((item) => item.className)
          )
      },
      { lang, options }
    )
  }
  for (const dark of variants) {
    await resize([900, 710])
    const theme = dark ? themes.dark : themes.light
    const options = JSON.stringify({ ...JSON.parse(saved.options), system: false, theme })
    for (const language of ['ja', 'en', 'de', 'fr', 'es', 'ko', 'zh-TW', 'zh-CN', 'pt-BR']) {
      await select(language, options)
      const file = scene + '-' + (dark ? 'dark' : 'light') + '-' + language + '.png'
      await picture(page, path.join(process.env.SCENE_DIR!, 'matrix', file))
    }
  }
  await resize(dimensions)
  await select(saved.lang, saved.options)
}

export type Matrix = typeof matrix
module.exports = { matrix }
