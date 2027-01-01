const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')
const { runner } = require('../dist/main/sessions/runner.js') as typeof import('../main/sessions/runner')
const { open } = require('../dist/main/storage/store.js') as typeof import('../main/storage/store')

const until = async (ready: () => boolean) => {
  const end = Date.now() + 5000
  while (!ready() && Date.now() < end) await new Promise((r) => setTimeout(r, 5))
  assert.ok(ready())
}
test('questions asked at the same time are shown one after another and close with the run', async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ask-')))
  const s = open(':memory:')
  t.after(() => {
    s.db.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const sid = s.project(root)
  const answers: unknown[] = []
  let left: Promise<unknown> | undefined
  const r = runner(s, () => undefined, {
    execute: async ({ ask }) => {
      answers.push(
        ...(await Promise.all([ask('permission', 'one', ['allow']), ask('permission', 'two', ['allow'])]))
      )
      left = Promise.all([ask('question', 'three'), ask('question', 'four')])
      throw Error('stopped')
    }
  })
  const shown = () => r.questions.get(sid)?.value
  r.enqueue(sid, 'go')
  await until(() => shown() === 'one')
  r.questions.get(sid).done(0)
  await until(() => shown() === 'two')
  r.questions.get(sid).done(null)
  await until(() => !r.active.size)
  assert.deepEqual(answers, [0, null])
  assert.deepEqual(await left, [null, null])
  assert.equal(r.questions.size, 0)
})
