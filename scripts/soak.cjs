const { open } = require('../dist/main/storage/store'),
  { jobs } = require('../dist/main/sessions/jobs'),
  { runner } = require('../dist/main/sessions/runner')
const assert = require('node:assert/strict')
async function soak() {
  const s = open(':memory:')
  s.project('project')
  s.run("update threads set provider='pi'")
  const j = jobs(s)
  j.actions.schedule[1]({ sid: 1, body: 'check', zone: 'UTC', kind: 'interval', expr: '1', catchup: true })
  const start = Date.now(),
    memory = []
  const r = runner(s, () => {}, {
    execute: async ({ emit }) => {
      for (let i = 0; i < 30; i++) emit('x'.repeat(128))
      return {}
    }
  })
  for (let n = 1; n <= 480; n++) {
    j.tick(start + n * 60000)
    r.resume()
    await new Promise((ok) => setImmediate(ok))
    assert.equal(r.active.size + r.questions.size, 0)
    if (n % 60 === 0) {
      global.gc()
      memory.push(Math.round(process.memoryUsage().heapUsed / 1024))
    }
  }
  console.log({ hourlyHeapKiB: memory, turns: s.get('select count(*) n from tasks').n })
  assert.ok(memory.at(-1) - memory[1] < 1024)
  assert.equal(s.get('select count(*) n from tasks').n, 480)
  s.db.close()
}
soak().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
