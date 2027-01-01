const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict')
const { jobs, next } = require('../dist/main/sessions/jobs.js'),
  { open } = require('../dist/main/storage/store.js'),
  { plugin, transform } = require('../dist/main/playbooks/extensions.js')
test('DST, catch up, skip, retry, uniqueness', () => {
  const cron = { kind: 'cron', expr: '30 2 * * *', zone: 'America/New_York' }
  assert.equal(
    new Date(next(cron, Date.parse('2026-03-07T18:00Z'))).toISOString(),
    '2026-03-08T07:30:00.000Z'
  )
  const fall = { ...cron, expr: '30 1 * * *' },
    first = next(fall, Date.parse('2026-10-31T18:00Z'))
  assert.equal(next(fall, first) - first, 25 * 3600000)
  const s = open(':memory:'),
    sid = s.project('/'),
    j = jobs(s)
  for (const catchup of [true, false])
    j.actions.schedule[1]({ sid, body: 'test', kind: 'interval', expr: '1', zone: 'UTC', catchup })
  const then = Date.now() + 181000
  j.tick(then)
  j.tick(then)
  assert.deepEqual(
    j.history(sid).runs.map((r: Record<string, unknown>) => r.state),
    ['skipped', 'queued']
  )
  const task = s.get("select * from tasks where state='queued'")
  for (let i = 0; i < 2; i++) j.finish({ task, state: 'failed' })
  assert.equal(j.history(sid).runs.length, 3)
})
test('strict capabilities and isolated faults', async () => {
  assert.throws(() => plugin.parse({ name: 'test', permissions: [], tool: 'count' }))
  assert.throws(() => plugin.parse({ name: 'test', permissions: ['provider'], provider: 'exec' }))
  await assert.rejects(transform('json', '{'))
  assert.equal(await transform('sort', 'b\na'), 'a\nb')
})

test('bundled manifests match the strict permission schema', () => {
  for (const file of ['count', 'review', 'ocean', 'daily', 'coder']) {
    const manifest = plugin.parse(require('../examples/' + file + '.json'))
    assert.ok(manifest.permissions.length)
  }
})

test('typed provider profile reuses a configured adapter without giving keys to extensions', () => {
  const s = require('../dist/main/storage/store').open(':memory:')
  s.set('plugins', [require('../examples/coder.json')])
  const ext = require('../dist/main/playbooks/extensions').extensions({ s, allowed: () => true })
  const t: { provider: string; model?: string } = { provider: '@Coder' }
  ext.resolve(t)
  assert.equal(t.provider, 'Ollama')
  assert.equal(t.model, 'qwen2.5-coder')
  assert.throws(() =>
    plugin.parse({
      ...require('../examples/coder.json'),
      provider: { connection: 'Ollama', model: 'M', url: 'http://localhost' }
    })
  )
  s.db.close()
})

test('reload rechecks permissions, isolates bad edits and allows selective withdrawal', async (t) => {
  const fs = require('node:fs'),
    dir = fs.mkdtempSync((require('node:os') as typeof import('node:os')).tmpdir() + '/manifest-')
  const s = require('../dist/main/storage/store').open(':memory:')
  t.after(() => {
    s.db.close()
    fs.rmSync(dir, { recursive: true, force: true })
  })
  const file = dir + '/sample.json',
    value = require('../examples/count.json')
  fs.writeFileSync(file, JSON.stringify(value))
  const ext = require('../dist/main/playbooks/extensions').extensions({
    s,
    allowed: () => true,
    dialog: { showOpenDialog: async () => ({ filePaths: [file] }) }
  })
  const act = (key: string, p: object = { name: 'Count' }) => ext.actions[key][1](p)
  await act('importJson', { kind: 'plugin' })
  act('approve')
  act('withdraw', { name: 'Count', permission: 'provider' })
  assert.equal(ext.providers().length, 0)
  assert.equal(await act('transform', { name: 'Count', input: 'Hi' }), '2')
  act('reread')
  assert.equal(ext.providers().length, 0)
  act('approve')
  assert.equal(ext.providers().length, 1)
  fs.writeFileSync(file, '{}')
  assert.throws(() => act('reread'))
  assert.equal(ext.providers().length, 0)
  assert.equal(ext.summary().disabled[0], 'Count')
})

test('changed models skip once and recurring jobs and report the latest result even after history rolls over', () => {
  const s = open(':memory:'),
    sid = s.project('/'),
    j = jobs(s)
  const original = s.thread(sid).model
  const now = Date.now()
  const at = new Date(now + 60000).toISOString()
  for (const kind of ['once', 'interval'])
    j.actions.schedule[1]({
      sid,
      body: 'test',
      kind,
      expr: kind === 'once' ? at : '1',
      zone: 'UTC',
      catchup: false
    })
  s.run('update threads set model=? where id=?', 'different', sid)
  j.tick(now + 61000)
  const [once, repeat] = j.history(sid).jobs
  assert.equal(once.due, null)
  assert.equal(once.latest, 'skipped')
  assert.equal(repeat.latest, 'skipped')
  assert.ok(repeat.due > now + 61000)
  assert.throws(() => j.actions.jobControl[1]({ sid, id: once.id, mode: 'now' }))
  s.run('update threads set model=? where id=?', original, sid)
  for (let i = 2; i < 64; i++) j.tick(now + 60000 * i + 1000)
  const latest = j.history(sid)
  assert.equal(latest.runs.length, 60)
  assert.equal(latest.jobs[0].latest, 'skipped')
  assert.equal(latest.jobs[1].latest, 'queued')
  j.actions.schedule[1]({ sid, body: 'late', kind: 'once', expr: at, zone: 'UTC', catchup: false })
  j.tick(now + 180000)
  assert.equal(j.history(sid).jobs[2].latest, 'skipped')
  s.db.close()
})
