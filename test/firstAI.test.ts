const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { open } = require('../dist/main/storage/store')
const { firstAI } = require('../dist/main/sessions/firstAI.js')

function setup(t: import('node:test').TestContext) {
  const s = open(':memory:')
  t.after(() => s.db.close())
  const ready: string[] = []
  const first = firstAI(s, () => ready)
  s.start.pick = first.pick
  const { project } = s.thread(s.project(process.cwd()))
  return { s, ready, first, create: (): number => s.create(project) }
}

test('a new conversation takes the AI that is there, and the one used last when it still is', (t) => {
  const { s, ready, first, create } = setup(t)
  assert.deepEqual(first.pick(), { provider: 'local', model: '', effort: '' })
  ready.push('OpenAI')
  assert.equal(first.pick().provider, 'OpenAI')
  ready.push('codex', 'claude')
  assert.equal(first.pick().provider, 'claude')
  const last = { provider: 'codex', model: 'demo', effort: 'high' }
  first.remember({ ...last, secret: 'dropped' })
  assert.deepEqual(first.pick(), last)
  const { provider, model, effort } = s.thread(create())
  assert.deepEqual({ provider, model, effort }, last)
  ready.splice(ready.indexOf('codex'), 1)
  assert.deepEqual(first.pick(), { provider: 'claude', model: '', effort: '' })
  s.set('lastAI', 'broken')
  assert.equal(first.pick().provider, 'claude')
})

test('having no AI is never remembered or chosen', (t) => {
  const { ready, first } = setup(t)
  first.remember({ provider: 'local', model: '', effort: '' })
  ready.push('local', 'gemini')
  assert.equal(first.pick().provider, 'gemini')
})

test('conversations without an AI go on with the one connected later, apart from those with work', (t) => {
  const { s, ready, first, create } = setup(t)
  const [empty, worked, other] = [1, 2, 3].map(() => create())
  s.run('update threads set provider=? where id=?', 'codex', other)
  s.run("insert into tasks(sid,state) values(?,'done')", worked)
  first.refresh()
  assert.equal(s.thread(empty).provider, 'local')
  ready.push('claude')
  first.refresh(other)
  assert.equal(s.thread(empty).provider, 'local')
  first.refresh()
  assert.deepEqual(
    [empty, worked, other].map((x) => s.thread(x).provider),
    ['claude', 'local', 'codex']
  )
})
