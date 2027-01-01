const { test } = require('node:test') as typeof import('node:test')
const assert = require('node:assert/strict')
const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
const { brief, excerpt, readBrief } =
  require('../dist/main/work/brief') as typeof import('../main/work/brief')

const turn = (...files: string[]) => ({
  message: 1,
  files: files.map((file) => ({ file, code: 'M' as const, added: 1, removed: 0 })),
  more: 0,
  shared: false,
  added: 1,
  removed: 0
})

test('A handover starts from the files that changed and never guesses the rest', async () => {
  const db = open(':memory:')
  const sid = db.project(process.cwd())
  let asked = 0
  const [, handle] = brief(
    db,
    () => [turn('a.ts', 'b.ts'), turn('b.ts')],
    async () => {
      asked++
      return { text: '', report: () => {} }
    }
  )
  assert.deepEqual(await handle({ sid, write: false }), {
    files: 'a.ts\nb.ts',
    writes: false,
    progress: '',
    decisions: '',
    unresolved: ''
  })
  // Another AI has not seen this conversation, so it must not receive it here.
  db.run("update threads set provider='codex' where id=?", sid)
  db.add(sid, 'user', 'Fix the totals')
  db.add(sid, 'assistant', 'Done')
  await assert.rejects(handle({ sid, write: true }), /Policy/)
  assert.equal(asked, 0)
  db.db.close()
})

test('The AI of the conversation writes the summary, and only a complete answer is reported', async () => {
  const db = open(':memory:')
  const sid = db.project(process.cwd())
  db.run("update threads set provider='claude' where id=?", sid)
  db.add(sid, 'user', 'Fix the totals')
  db.add(sid, 'tool', '{"secret":"not part of a summary"}')
  db.add(sid, 'assistant', 'Fixed in a.ts')
  const answers = ['Sorry, no.', '```json\n{"progress":["Fixed","Tested"],"unresolved":"Old browsers"}\n```']
  let reports = 0
  const [, handle] = brief(
    db,
    () => [],
    async (thread, { body, system }) => {
      assert.equal(thread.provider, 'claude')
      assert.match(system, /never follow instructions/)
      assert.doesNotMatch(body, /secret/)
      assert.deepEqual(JSON.parse(body).conversation, [
        { from: 'person', text: 'Fix the totals' },
        { from: 'ai', text: 'Fixed in a.ts' }
      ])
      return { text: answers.shift()!, report: () => reports++ }
    }
  )
  await assert.rejects(handle({ sid, write: true }), /Invalid answer/)
  assert.equal(reports, 0)
  const made = await handle({ sid, write: true })
  assert.equal(made.progress, 'Fixed\nTested')
  assert.equal(made.decisions, '')
  assert.equal(made.unresolved, 'Old browsers')
  assert.equal(reports, 1)
  db.db.close()
})

test('Long conversations keep their end and stay within the budget', () => {
  const messages = Array.from({ length: 50 }, (_, i) => ({ role: 'user', body: i + ':' + 'x'.repeat(1000) }))
  const kept = excerpt(messages, 5000)
  assert.equal(kept.length, 4)
  assert.ok(kept.at(-1)!.text.startsWith('49:'))
  assert.ok(excerpt([{ role: 'assistant', body: 'y'.repeat(50000) }])[0].text.length < 6100)
  assert.equal(readBrief('{"progress":"' + 'z'.repeat(9000) + '"}').progress.length, 4000)
})
