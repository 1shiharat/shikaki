const { test } = require('node:test') as typeof import('node:test')
const assert = require('node:assert/strict')
const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
const { revise } = require('../dist/core/work/model') as typeof import('../core/work/model')
const { currentWork } = require('../dist/main/work/repository') as typeof import('../main/work/repository')

test('A stale edit or an empty hand-in cannot complete work', () => {
  const store = open(':memory:')
  const sid = store.project(process.cwd())
  const initial = currentWork(store, sid)
  const item = revise(initial, 0, { kind: 'describe', request: 'Example', owner: 'local' }, 'local')
  assert.throws(() => revise(item, 0, { kind: 'approve' }, 'local'))
  assert.throws(() => revise(item, 1, { kind: 'review', result: 'ok' }, 'local'))
  const tested = revise(item, 1, { kind: 'evidence', item: { kind: 'testing', value: 'ok' } }, 'local')
  const reviewed = revise(tested, 2, { kind: 'review', result: 'ready' }, 'local')
  const approved = revise(reviewed, 3, { kind: 'approve' }, 'local')
  assert.equal(approved.approver, 'local')
  assert.equal(revise(approved, 4, { kind: 'reopen' }, 'local').evidence.length, 0)
  store.db.close()
})

test('Git readers can verify a recorded range and detect a changed note', async () => {
  const fs = require('node:fs') as typeof import('node:fs')
  const root = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'trace-'))
  const git = (...args: string[]) =>
    require('node:child_process').execFileSync('git', args, { cwd: root, encoding: 'utf8' })
  const db = open(':memory:')
  try {
    git('init', '-q')
    git('config', 'user.name', 'Example')
    git('config', 'user.email', 'test@example.invalid')
    fs.writeFileSync(root + '/a.txt', 'first\nsecond\n')
    git('add', 'a.txt')
    git('commit', '-qm', 'Example')
    const sid = db.project(root)
    require('./fixtureTrust.ts')(db, root)
    const { provenance } = require('../dist/main/provenance/git') as typeof import('../main/provenance/git')
    const args = { path: 'a.txt', start: 1, end: 1 }
    db.set('skill:personal:' + sid, 'Review@3')
    require('../dist/main/work/repository').recordRun(db, db.thread(sid), { version: 1 })
    db.set('work:' + sid, {
      ...currentWork(db, sid),
      state: 'done',
      request: 'Task',
      result: 'OK',
      approver: 'Reviewer',
      evidence: [{ kind: 'testing', value: 'OK' }]
    })
    const preview = await provenance(db, { sid, trace: { ...args, action: 'preview' } })
    await provenance(db, { sid, trace: { ...args, action: 'record', expected: preview.digest } })
    const show = (line: number) =>
      provenance(db, { sid, trace: { ...args, action: 'lookup', start: line, end: line } })
    assert.equal((await show(1)).status, 'check')
    assert.equal((await show(1)).record?.skill, 'Review@3')
    assert.equal((await show(2)).status, 'unknown')
    const note = git('notes', '--ref=shikaki', 'show')
    assert.match(note, /Reviewer/)
    git('notes', '--ref=shikaki', 'add', '-f', '-m', note.replace('Reviewer', 'Wrong'))
    assert.equal((await show(1)).status, 'invalid')
  } finally {
    db.db.close()
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('Accepting a packet twice opens a single draft and never starts an agent', () => {
  const { workActions, currentWork } =
    require('../dist/main/work/repository') as typeof import('../main/work/repository')
  const db = open(':memory:')
  const sid = db.project(process.cwd())
  require('./fixtureTrust.ts')(db, process.cwd())
  const input = {
    sid,
    packet: {
      version: 1 as const,
      id: crypto.randomUUID(),
      work: crypto.randomUUID(),
      from: 'Peer',
      goal: 'Resume',
      progress: 'Ready',
      decisions: 'A',
      unresolved: 'B',
      files: '',
      agent: 'external'
    }
  }
  const receive = workActions(db).transfer[1]
  const next = receive(input)
  assert.equal(next, receive(input))
  // The receiver's own conversation decides which AI continues, never the packet.
  assert.equal(db.thread(next).provider, db.thread(sid).provider)
  assert.notEqual(db.thread(next).provider, input.packet.agent)
  assert.ok(db.read('draft:' + next, '').includes('Ready'))
  assert.deepEqual(currentWork(db, next).evidence, [])
  const evidence = [{ kind: 'testing' as const, value: 'Dialog · 4 passed' }]
  const proven = receive({ sid, packet: { ...input.packet, id: crypto.randomUUID(), evidence } })
  assert.deepEqual(currentWork(db, proven).evidence, evidence)
  assert.equal(currentWork(db, proven).state, 'open')
  const [schema] = workActions(db).transfer
  for (const wrong of [[], Array(21).fill(evidence[0]), [{ ...evidence[0], extra: 1 }], null])
    assert.equal(schema.safeParse({ sid, packet: { ...input.packet, evidence: wrong } }).success, false)
  const written = receive({
    sid,
    packet: { ...input.packet, id: crypto.randomUUID() },
    draft: 'In plain words'
  })
  assert.equal(db.read('draft:' + written, ''), 'In plain words')
  assert.equal(db.get('select count(*) n from tasks').n, 0)
  db.db.close()
})

test('Artifact history stays local to a trusted conversation and rejects stale saves', () => {
  const { workActions } = require('../dist/main/work/repository') as typeof import('../main/work/repository')
  const store = open(':memory:')
  try {
    const sid = store.project(process.cwd())
    const [schema, request] = workActions(store).artifacts
    const save = { title: 'Plan.md', body: 'One', language: 'md', version: 1 }
    assert.throws(() => request({ sid, save }))
    require('./fixtureTrust.ts')(store, process.cwd())
    const { id } = request({ sid, save }).document!
    const other = store.create(store.thread(sid).project)
    assert.deepEqual(request({ sid: other }).list, [])
    assert.throws(() => request({ sid: other, id }))
    const second = request({ sid, id, save: { ...save, body: 'Two' } })
    assert.equal(second.document!.version, 2)
    assert.throws(() => request({ sid, id, save }), /Stale/)
    assert.equal(request({ sid, id }).document!.body, 'Two')
    assert.deepEqual(request({ sid, id, version: 1 }).document, { ...save, id })
    assert.equal('body' in second.list[0], false)
    assert.ok(schema.safeParse({ sid, save: { ...save, body: '🌱'.repeat(16000) } }).success)
    for (const extra of [
      { title: '🌱'.repeat(61) },
      { path: 'notes' },
      { body: '🌱'.repeat(16001) },
      { title: '  ' }
    ]) {
      assert.equal(schema.safeParse({ sid, save: { ...save, ...extra } }).success, false)
    }
  } finally {
    store.db.close()
  }
})
