const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict'),
  { open } = require('../dist/main/storage/store.js')
test('projects, tail and transactions', () => {
  const s = open(':memory:'),
    id = s.project('/a')
  assert.equal(s.project('/a'), id)
  assert.notEqual(s.project('/b'), id)
  for (let n = 0; n < 100; n++) s.add(id, 'user', String(n))
  assert.equal(s.history(id)[0].body, '20')
  assert.throws(() =>
    s.transaction(() => {
      s.add(id, 'user', 'x')
      throw Error()
    })
  )
  assert.equal(s.history(id).at(-1).body, '99')
  s.db.close()
})
