const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')
const { readBookmarks, writeBookmarks, countBranches } =
  require('../dist/core/browser/branch.js') as typeof import('../core/browser/branch')
const { bookmarksOf, findBrowsers, folderOf, historyOf, profileOf } =
  require('../dist/main/browser/bring.js') as typeof import('../main/browser/bring')
const { library } = require('../dist/main/browser/library.js') as typeof import('../main/browser/library')
const { sampleBrowser } = require('./sampleBrowser.ts') as {
  sampleBrowser: (root: string, now: number) => { folder: string; close: () => void }
}

test('the bookmark file of any browser is read, and ours reads back the same', () => {
  const html = `<!DOCTYPE NETSCAPE-Bookmark-file-1><TITLE>Bookmarks</TITLE><H1>Bookmarks</H1>
<DL><p>
  <DT><H3 ADD_DATE="1" PERSONAL_TOOLBAR_FOLDER="true">Bar &amp; more</H3>
  <DL><p>
    <DT><A HREF="https://bread.example.com/?a=1&amp;b=2" ICON="data:image/png;base64,AA">Bread &lt;fresh&gt;</A>
    <DT><H3>Inner</H3>
    <DL><p><DT><A href='https://inner.example.com/'>Inner page</A></DL><p>
    <DT><A HREF="javascript:alert(1)">Trick</A>
  </DL><p>
  <DT><A HREF="https://last.example.com/">Last&#33;</A>
</DL><p>`
  const tree = readBookmarks(html)
  assert.deepEqual(tree, [
    {
      title: 'Bar & more',
      inside: [
        { title: 'Bread <fresh>', url: 'https://bread.example.com/?a=1&b=2' },
        { title: 'Inner', inside: [{ title: 'Inner page', url: 'https://inner.example.com/' }] }
      ]
    },
    { title: 'Last!', url: 'https://last.example.com/' }
  ])
  assert.equal(countBranches(tree), 3)
  assert.deepEqual(readBookmarks(writeBookmarks(tree, 'Mine')), tree)
  assert.deepEqual(readBookmarks('nothing of the kind'), [])
})
test('another browser is found, read while it writes, and brought in once', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'bring-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  assert.deepEqual(await findBrowsers(home), [])
  const folder = folderOf('chrome', home)
  const now = Date.now()
  const { close } = sampleBrowser(folder, now)
  try {
    const found = await findBrowsers(home)
    assert.deepEqual(found, [
      { id: 'chrome:Default', browser: 'Google Chrome', name: 'Mika', opens: process.platform === 'darwin' }
    ])
    const profile = profileOf(found[0].id, home).folder
    for (const id of ['chrome:../../x', 'other:Default', 'chrome', ':'])
      assert.throws(() => profileOf(id, home), id)
    const tree = await bookmarksOf(profile)
    assert.deepEqual(
      tree.map((x) => x.title),
      ['Bread', 'Trips', 'Elsewhere']
    )
    // The other browser is open and has not written everything into its file yet.
    const past = await historyOf(profile, now - 90 * 86400000)
    assert.deepEqual(
      past.map((x) => [x.url, x.title, x.at]),
      [
        ['https://bread.example.com/', 'Bread', now - 2 * 86400000],
        ['https://maps.example.net/', 'Maps', now - 3600000],
        ['https://bread.example.com/', 'Bread', now - 60000]
      ]
    )
    const shelf = library(path.join(home, 'browser.db'))
    try {
      assert.equal(shelf.remember(past), 3)
      assert.equal(shelf.remember(past), 0)
      const [bread] = shelf.places('bread')
      assert.deepEqual([bread.visits, bread.typed, bread.last], [2, 4, now - 60000])
      assert.equal(shelf.visits({}).length, 3)
      assert.deepEqual(shelf.bring(tree, 0), { added: 3, full: false })
      assert.deepEqual(shelf.bring(tree, 0), { added: 0, full: false })
    } finally {
      shelf.close()
    }
    assert.ok(!fs.readdirSync(os.tmpdir()).some((x) => x.startsWith('shikaki-bring-')))
  } finally {
    close()
  }
})
