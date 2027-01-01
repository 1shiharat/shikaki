const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { askable, favourites, memorable, suggest } =
  require('../dist/core/browser/suggest.js') as typeof import('../core/browser/suggest')
type Place = import('../core/browser/suggest').Place

const now = Date.UTC(2026, 11, 31)
const place = (url: string, title = '', more: Partial<Place> = {}): Place => ({
  url,
  title,
  visits: 1,
  typed: 0,
  last: now - 3600000,
  ...more
})
const places = [
  place('https://news.example.com/', 'Morning news', { visits: 30 }),
  place('https://news.example.com/sport/cup', 'The cup'),
  place('https://notes.example.org/', 'Notes', { visits: 2, typed: 6 }),
  place('https://www.kitchen.example/recipes?bread', 'Bread and rolls', { kept: 'Baking' }),
  place('https://maps.example.net/札幌', '札幌の地図'),
  place('https://old.example.net/', 'Nothing much', { last: now - 200 * 86400000 })
]
const urls = (typed: string) => suggest(typed, { places }, { now }).hits.map((x) => x.url)

test('what is typed or visited often comes first, and every word has to fit', () => {
  assert.equal(urls('n')[0], 'https://notes.example.org/')
  assert.equal(urls('news')[0], 'https://news.example.com/')
  assert.deepEqual(urls('cup sport'), ['https://news.example.com/sport/cup'])
  assert.deepEqual(urls('baking'), ['https://www.kitchen.example/recipes?bread'])
  assert.deepEqual(urls('札幌'), ['https://maps.example.net/札幌'])
  assert.deepEqual(urls('ＢＲＥＡＤ'), ['https://www.kitchen.example/recipes?bread'])
  assert.deepEqual(urls('bread zebra'), [])
})
test('an address finishes itself, first the site and its pages after a slash', () => {
  const finish = (typed: string, more?: { complete: boolean }) =>
    suggest(typed, { places }, { now, ...more }).complete
  assert.deepEqual(finish('no'), { text: 'notes.example.org/', url: 'https://notes.example.org/' })
  assert.deepEqual(finish('News'), { text: 'News.example.com/', url: 'https://news.example.com/' })
  // It was only passed once, long ago.
  assert.equal(finish('old'), undefined)
  assert.equal(finish('maps'), undefined)
  assert.deepEqual(finish('https://kitchen.example/r'), {
    text: 'https://kitchen.example/recipes?bread',
    url: 'https://www.kitchen.example/recipes?bread'
  })
  // A whole address goes where it says, though something longer begins with it.
  const cups = [...places, place('https://news.example.com/sport/cup/final', 'The final', { typed: 9 })]
  assert.equal(suggest('news.example.com/', { places: cups }, { now }).complete, undefined)
  assert.equal(suggest('https://news.example.com/sport/cup', { places: cups }, { now }).complete, undefined)
  assert.ok(suggest('news.example.com/sport/cup/', { places: cups }, { now }).complete)
  assert.equal(finish('two words'), undefined)
  assert.equal(finish('no', { complete: false }), undefined)
  // Enter opens what the field says, so the same address leads the list.
  const kitchen = suggest('kit', { places }, { now })
  assert.equal(kitchen.complete?.url, 'https://www.kitchen.example/')
  assert.equal(kitchen.hits[0].url, 'https://www.kitchen.example/')
})
test('open pages and running servers are offered before the past, and nothing twice', () => {
  const open = [{ url: 'https://news.example.com/', title: 'Morning news' }]
  const { hits } = suggest('news', { places, open, servers: [3000] }, { now, complete: false })
  assert.equal(hits[0].kind, 'open')
  assert.equal(hits.filter((x) => x.url === 'https://news.example.com/').length, 1)
  assert.ok(!hits.some((x) => x.kind === 'server'))
  assert.equal(suggest('30', { places, servers: [3000] }, { now }).hits[0].url, 'http://localhost:3000/')
  const many = Array.from({ length: 30 }, (_, i) => place('https://' + `a${i}.example.com/`))
  const full = suggest('example', { places: many, words: ['one', 'two', 'three', 'four'] }, { now })
  assert.equal(full.hits.length, 8)
  assert.equal(full.hits.filter((x) => x.kind === 'words').length, 3)
})
test('addresses that open something for whoever has them are not remembered', () => {
  assert.equal(memorable('https://shop.example.com/a?page=2#top'), 'https://shop.example.com/a?page=2#top')
  for (const url of [
    'https://login.example.com/back?code=4&state=2',
    'https://x.example.com/#access_token=4',
    'https://x.example.com/?reset_token=4',
    'https://files.example.com/a?X-Amz-Signature=1',
    'data:text/html,hi',
    'https://' + 'a:b' + '@example.com/'
  ])
    assert.equal(memorable(url), '', url)
})
test('only words are ever sent for ideas', () => {
  for (const text of ['weather tokyo', 'パンの作り方', 'node 24 release']) assert.ok(askable(text), text)
  for (const text of [
    'a',
    'https://x.example.com',
    'me@example.com',
    'router.local',
    'wiki.company.example.org',
    'localhost',
    '4111 1111 1111 1111',
    '090-1234-5678',
    '4111111111111111',
    'hunter2hunter2x',
    'C:\\Users',
    'src/main.ts'
  ])
    assert.ok(!askable(text), text)
})
test('a new tab shows each site once', () => {
  const best = favourites(places, now, 3).map((x) => x.url)
  assert.deepEqual(best.slice(0, 2), ['https://notes.example.org/', 'https://news.example.com/'])
  assert.equal(best.length, 3)
  assert.ok(!best.includes('https://news.example.com/sport/cup'))
})
