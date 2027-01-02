import type { ElectronApplication, Page } from 'playwright'
export type NoteLayers = { noteLayer: typeof noteLayer; writeNote: typeof writeNote; mod: string }
/**
 * The clear layer above a page, in which notes are written. `i` counts the sizes that stand side by side, which
 * are told apart by how wide they are because they load in any order.
 */
async function noteLayer(app: ElectronApplication, i = 0): Promise<Page> {
  for (let n = 0; n < 150; n++) {
    const wide = await app.evaluate(({ BrowserWindow }, i) => {
      const views = BrowserWindow.getAllWindows()[0].contentView
        .children as import('electron').WebContentsView[]
      return views.filter((x) => x.webContents.getURL().endsWith('/notes.html'))[i]?.getBounds().width
    }, i)
    for (const layer of app.windows().filter((x) => x.url().endsWith('/notes.html'))) {
      const right = await layer
        .evaluate((w) => innerWidth === w && !!document.querySelector('.noteBar,.stillBar'), wide)
        .catch(() => false)
      if (!right) continue
      layer.setDefaultTimeout(12000)
      return layer
    }
    await new Promise((ok) => setTimeout(ok, 60))
  }
  throw Error('layer ' + i)
}
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
/** Writes one note about whatever lies at a spot, as one does by hand. */
async function writeNote(layer: Page, spot: { x: number; y: number }, comment: string) {
  await layer.mouse.move(spot.x, spot.y)
  await layer.mouse.click(spot.x, spot.y)
  await layer.locator('.noteCard textarea').fill(comment)
  await layer.keyboard.press(mod + '+Enter')
  await layer.locator('.noteCard').waitFor({ state: 'detached' })
  await layer.locator('.noteToast[data-on=true]').waitFor()
}
module.exports = { noteLayer, writeNote, mod }
