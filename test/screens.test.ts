const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { shownText, caller, fenced } =
  require('../dist/core/text/terminal') as typeof import('../core/text/terminal')

test('what a terminal shows is read without its colors and movements', () => {
  assert.equal(shownText('\x1b[32mok\x1b[0m\r\nnext\r\n'), 'ok\nnext')
  // Progress that writes over itself, a correction, and a cleared rest of the line.
  assert.equal(shownText(' 10%\r 50%\r100%\r\ndone'), '100%\ndone')
  assert.equal(shownText('lst\b\bs\x1b[K\r\n'), 'ls')
  assert.equal(shownText('one\r\ntwo\r\n\x1b[2A\x1b[2Kfirst\x1b[2B\rlast'), 'first\ntwo\nlast')
  // The mark zsh leaves before a prompt is gone, and the title is no text.
  assert.equal(shownText('a\r\n%' + ' '.repeat(60) + '\r \r\x1b[J\x1b]0;title\x07$ ls\r\nb'), 'a\n$ ls\nb')
  assert.equal(shownText('日本語\x1b[5Gx'), '日本x')
  assert.equal(shownText('before\r\n\x1b[?1049hvim\x1b[2J\x1b[?1049lafter'), 'before\nafter')
  assert.equal(shownText('old\r\n\x1b[H\x1b[2J\x1b[3Jnew'), 'new')
  assert.equal(shownText(Array.from({ length: 900 }, (_, i) => i).join('\r\n'), { most: 3 }), '897\n898\n899')
  assert.equal(shownText('a\x1b[99999999Cb').length < 3000, true)
  assert.equal(shownText('cut\x1b[3'), 'cut')
  assert.equal(shownText('cut\x1b]0;ti'), 'cut')
})
test('a bell is heard, and the end of a title is not one', () => {
  const hear = caller()
  assert.equal(hear('plain'), undefined)
  assert.deepEqual(hear('ding\x07'), { words: '' })
  assert.equal(hear('\x1b]0;my title\x07$ '), undefined)
  assert.equal(hear('\x1b]0;half'), undefined)
  assert.equal(hear(' a title\x07'), undefined)
  assert.deepEqual(hear('\x1b]9;Needs an answer\x07'), { words: 'Needs an answer' })
  assert.equal(hear('\x1b]9;4;1;30\x07'), undefined)
  assert.equal(hear('\x1b]777;notify;Claude;Wai'), undefined)
  assert.deepEqual(hear('ting\x1b\\'), { words: 'Claude: Waiting' })
  assert.equal(hear('\x1b]9;Cut'), undefined)
  assert.equal(hear(' in two\x1b'), undefined)
  assert.deepEqual(hear('\\'), { words: 'Cut in two' })
  assert.equal(hear('\x1b'), undefined)
  assert.equal(hear('[32mgreen'), undefined)
  assert.deepEqual(hear('\x07'), { words: '' })
})
test('a block is not ended by what is in it', () => {
  assert.equal(fenced('a\n```\nb'), '````text\na\n```\nb\n````')
})
test('output is kept only when asked for, sealed, for a while', (t) => {
  const { screens } = require('../dist/main/files/screens') as typeof import('../main/files/screens')
  const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
  const s = open(':memory:')
  t.after(() => s.db.close())
  const sid = Number(s.project(process.cwd()))
  const alive = new Set<string>()
  let ready = true
  const keys = {
    seal: (value: string) => (ready ? Buffer.from(value).toString('base64') : ''),
    unseal: (value: string) => Buffer.from(value, 'base64').toString()
  }
  const { save, actions } = screens(s, keys, () => alive)
  const at = Date.now()
  const put = (id: string, when = at) => save({ id, sid, pane: 0, at: when }, 'words of ' + id)
  put('a')
  assert.deepEqual(actions.screens[1]({ sid }), { on: false, list: [] })
  ready = false
  assert.throws(() => actions.keepScreens[1]({ on: true }), /Key storage/)
  assert.equal(actions.screens[1]({ sid }).on, false)
  ready = true
  actions.keepScreens[1]({ on: true })
  put('a')
  alive.add('b')
  put('b', at + 1)
  // One that still runs is on the screen itself.
  assert.deepEqual(actions.screens[1]({ sid }).list, [
    { id: 'a', pane: 0, agent: undefined, task: undefined, at, text: 'words of a' }
  ])
  alive.clear()
  assert.equal(actions.screens[1]({ sid }).list[0].id, 'b')
  assert.ok(!JSON.stringify(s.all('select * from screens')).includes('words of'))
  put('old', at - 8 * 86400000)
  for (let i = 0; i < 12; i++) put('n' + i, at + 10 + i)
  const ids = actions.screens[1]({ sid }).list.map((x) => x.id)
  assert.equal(ids.length, 10)
  assert.equal(ids[0], 'n11')
  save({ id: 'gone', sid: sid + 99, pane: 0, at }, 'of a deleted conversation')
  assert.equal(s.all('select * from screens').length, 10)
  assert.equal(actions.dropScreens[1]({ sid }).list.length, 0)
  put('c')
  actions.keepScreens[1]({ on: false })
  assert.equal(s.all('select * from screens').length, 0)
})
