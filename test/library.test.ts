const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')
const { library } = require('../dist/main/browser/library.js') as typeof import('../main/browser/library')

const day = 86400000
const bench = (t: import('node:test').TestContext, begin = Date.UTC(2026, 11, 31)) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'library-'))
  const file = path.join(dir, 'browser.db')
  const time = { now: begin }
  const at = { shelf: library(file, () => time.now) }
  t.after(() => {
    at.shelf.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  return { file, time, at, again: () => (at.shelf.close(), (at.shelf = library(file, () => time.now))) }
}
const cup = 'https://news.example.com/cup'
const notes = 'https://notes.example.org/'

test('visits are counted once, found by every word, and gone after three months', (t) => {
  const { time, at, again } = bench(t)
  at.shelf.visited(notes, 'Notes', true)
  time.now += 3000
  at.shelf.visited(notes, '')
  assert.equal(at.shelf.visits({}).length, 1)
  time.now += 60000
  at.shelf.visited(cup, '')
  at.shelf.titled(cup, '杯の結果 2026')
  at.shelf.visited('https://login.example.com/?code=1&state=2', 'Signing in')
  assert.deepEqual(
    at.shelf.visits({}).map((x) => [x.url, x.title]),
    [
      [cup, '杯の結果 2026'],
      [notes, 'Notes']
    ]
  )
  assert.equal(at.shelf.visits({ query: '結果 news' }).length, 1)
  assert.equal(at.shelf.visits({ query: '100%' }).length, 0)
  const [first] = at.shelf.visits({ most: 1 })
  assert.deepEqual(
    at.shelf.visits({ before: first }).map((x) => x.url),
    [notes]
  )
  const [place] = at.shelf.places('not')
  assert.deepEqual([place.url, place.visits, place.typed], [notes, 1, 1])
  time.now += 91 * day
  again()
  assert.equal(at.shelf.visits({}).length, 0)
  assert.equal(at.shelf.places('').length, 0)
})
test('what is deleted leaves nothing behind in the file', (t) => {
  const { file, time, at } = bench(t)
  at.shelf.visited(notes, 'Notes')
  at.shelf.keepIcon('notes.example.org', 'data:image/png;base64,AAAA')
  time.now += day
  at.shelf.visited(cup, 'Zanzibar cup')
  at.shelf.visited(notes, 'Notes')
  at.shelf.keepIcon('news.example.com', 'data:image/png;base64,BBBB')
  at.shelf.forget({ since: time.now - 3600000 })
  assert.deepEqual(
    at.shelf.visits({}).map((x) => x.url),
    [notes]
  )
  assert.equal(at.shelf.places('notes')[0].last, time.now - day)
  assert.equal(at.shelf.icon('news.example.com'), undefined)
  assert.ok(at.shelf.icon('notes.example.org'))
  const raw = ['', '-wal'].map((end) => (fs.existsSync(file + end) ? fs.readFileSync(file + end) : ''))
  assert.ok(!raw.some((x) => x.includes('Zanzibar') || x.includes('news.example.com')))
  at.shelf.change({ do: 'add', title: 'My notes', url: notes })
  at.shelf.clear()
  assert.equal(at.shelf.visits({}).length, 0)
  // It is still kept as a bookmark, so its mark stays as well.
  assert.ok(at.shelf.icon('notes.example.org'))
  assert.deepEqual(at.shelf.places('my')[0].kept, 'My notes')
})
test('bookmarks can be sorted, put into folders and taken out again', (t) => {
  const { at } = bench(t)
  const add = (title: string, url?: string, parent = 0) => at.shelf.change({ do: 'add', title, url, parent })!
  const names = (parent = 0) =>
    at.shelf
      .marks()
      .filter((x) => x.parent === parent)
      .map((x) => x.title)
  const a = add('a', 'https://a.example.com/')
  const b = add('b', 'https://b.example.com/')
  const folder = add('folder')
  const inner = add('inner', undefined, folder)
  at.shelf.change({ do: 'move', id: folder, parent: 0, before: a })
  assert.deepEqual(names(), ['folder', 'a', 'b'])
  for (let i = 0; i < 120; i++)
    at.shelf.change({ do: 'move', id: i % 2 ? a : b, parent: 0, before: i % 2 ? b : a })
  assert.deepEqual(names(), ['folder', 'a', 'b'])
  at.shelf.change({ do: 'move', id: b, parent: inner })
  assert.deepEqual(names(inner), ['b'])
  assert.throws(() => at.shelf.change({ do: 'move', id: folder, parent: inner }))
  assert.throws(() => at.shelf.change({ do: 'move', id: folder, parent: a }))
  assert.throws(() => add('bad', 'javascript:alert(1)'))
  at.shelf.change({ do: 'edit', id: b, title: 'B', url: 'https://b.example.com/two' })
  assert.equal(at.shelf.marks().find((x) => x.id === b)?.url, 'https://b.example.com/two')
  at.shelf.change({ do: 'remove', id: folder })
  assert.deepEqual(
    at.shelf.marks().map((x) => x.title),
    ['a']
  )
})
test('bookmarks from elsewhere arrive once, however often they are brought', (t) => {
  const { at } = bench(t)
  const tree = [
    { title: 'Bread', url: 'https://bread.example.com/' },
    { title: 'Bread again', url: 'https://bread.example.com/' },
    { title: 'Settings', url: 'chrome://settings/' },
    { title: 'Empty', inside: [] },
    { title: 'Work', inside: [{ title: 'Wiki', url: 'https://wiki.example.com/' }] }
  ]
  assert.deepEqual(at.shelf.bring(tree, 0), { added: 2, full: false })
  assert.deepEqual(at.shelf.bring(tree, 0), { added: 0, full: false })
  assert.deepEqual(
    at.shelf.marks().map((x) => x.title),
    ['Bread', 'Work', 'Wiki']
  )
  const many = Array.from({ length: 10050 }, (_, i) => ({ title: '' + i, url: 'https://x.example.com/' + i }))
  const { added, full } = at.shelf.bring(many, 0)
  assert.ok(full && added === 9997)
})
test('a damaged file is put aside, and one in use is left alone', (t) => {
  const { file, at } = bench(t)
  at.shelf.close()
  for (const end of ['-wal', '-shm']) fs.rmSync(file + end, { force: true })
  fs.writeFileSync(file, 'this is no database at all, only words that somebody left here')
  at.shelf = library(file)
  assert.ok(fs.existsSync(file + '.damaged'))
  assert.equal(at.shelf.marks().length, 0)
  const folder = path.join(path.dirname(file), 'folder')
  fs.mkdirSync(folder)
  assert.throws(() => library(folder))
  assert.ok(fs.existsSync(folder))
})
