const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')
const { Worker } = require('node:worker_threads') as typeof import('node:worker_threads')
const { passage } = require('../dist/core/text/find') as typeof import('../core/text/find')
const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')

test('words are found whatever their case, with a little of what stands around them', () => {
  assert.deepEqual(passage('Round  to the\nHalf hour', 'the half'), {
    before: 'Round to ',
    hit: 'the Half',
    after: ' hour'
  })
  assert.equal(passage('Round', 'ground'), undefined)
  assert.equal(passage('Round', '  '), undefined)
  const long = passage('あ'.repeat(200) + '丸め方' + 'い'.repeat(400), '丸め方')!
  assert.ok(long.before.startsWith('…あ') && long.after.endsWith('い…') && long.after.length < 160)
  // A letter that grows when it is lowered must not move the place.
  assert.equal(passage('İİİ round', 'round')!.hit, 'round')
  assert.doesNotMatch(passage('😀'.repeat(60) + 'x', 'x')!.before.slice(1), /^[\udc00-\udfff]/)
})
test('a room is searched by what was said, and by whom', async (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'find-'))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  const file = path.join(home, 'studio.db')
  const s = open(file)
  const sid = Number(s.project(home))
  s.add(sid, 'user', 'How do we round?')
  s.add(sid, 'tool', JSON.stringify({ name: 'Bash', command: 'round' }))
  const hand = { id: 1, bot: 7, name: 'Nao', body: 'x', room: true, answer: 'I would "round" up.' }
  const said = Number(s.add(sid, 'handoff', JSON.stringify(hand)))
  s.add(sid, 'assistant', 'Rounded.', 'claude')
  s.db.close()
  const find = (q: string) =>
    new Promise<import('../shared/model').Hit[]>((ok, no) => {
      const worker = new Worker(require.resolve('../dist/main/files/search'), {
        workerData: { path: file, sid, q }
      })
      worker.once('message', ok)
      worker.once('error', no)
    })
  const hits = await find('ROUND')
  assert.deepEqual(
    hits.map((x) => x.who),
    [{ ai: 'claude' }, { bot: 'Nao' }, {}]
  )
  // The words are found as they were said, and nothing of how they are kept.
  assert.equal(hits[1].id, said)
  assert.deepEqual([hits[1].before, hits[1].hit, hits[1].after], ['I would "', 'round', '" up.'])
  assert.equal((await find('"round"')).length, 1)
  assert.deepEqual(await find('silent'), [])
  assert.deepEqual(await find('room":true'), [])
})
