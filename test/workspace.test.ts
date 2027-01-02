const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path')
const { inside, loopback, readFile } = require('../dist/main/files/workspace.js')
test('confine paths and previews', async () => {
  const root = fs.mkdtempSync(path.join((require('node:os') as typeof import('node:os')).tmpdir(), 'studio-'))
  fs.writeFileSync(root + '/ok', 'hey')
  assert.equal(await readFile(root, 'ok'), 'hey')
  for (const p of ['../', '/tmp', '.git/config', 'C:/']) assert.throws(() => inside(root, p))
  // On Windows a junction leads out the same way, and anyone may make one.
  fs.symlinkSync(path.dirname(root), root + '/out', 'junction')
  assert.throws(() => inside(root, 'out'))
  for (const u of [
    'file:///a',
    'javascript:void(0)',
    'http://localhost.invalid',
    'https://localhost@example.org'
  ])
    assert.equal(loopback(u), false)
  assert.ok(loopback('http://127.0.0.1:3000/'))
})

test('undo trash and redo for plain files without overwriting later edits', async (t) => {
  const root = fs.mkdtempSync(path.join((require('node:os') as typeof import('node:os')).tmpdir(), 'docs-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const actions = require('../dist/main/files/documents.js').journal(
    () => root,
    async (file: string) => fs.unlinkSync(file)
  )
  const call = async (key: string, opts: object) =>
    actions[key][1](actions[key][0].strict().parse({ sid: 1, ...opts }))
  const file = 'Note.md',
    full = path.join(root, file)
  await assert.rejects(call('newNote', { file: '../x.md' }))
  await call('newNote', { file })
  await assert.rejects(call('newNote', { file }))
  const undo = () => call('fileHistory', { direction: 'undo' }),
    redo = () => call('fileHistory', { direction: 'redo' })
  await undo()
  assert.ok(!fs.existsSync(full))
  await redo()
  assert.ok(fs.existsSync(full))
  fs.writeFileSync(full, 'abc')
  await assert.rejects(undo())
  await assert.rejects(call('trash', { file, original: 'x' }))
  if (process.platform !== 'win32') {
    fs.symlinkSync(file, root + '/link')
    await assert.rejects(call('trash', { file: 'link', original: 'abc' }))
  }
  await call('trash', { file, original: 'abc' })
  fs.writeFileSync(full, 'new')
  await assert.rejects(undo())
  assert.equal(fs.readFileSync(full, 'utf8'), 'new')
  fs.unlinkSync(full)
  await undo()
  assert.equal(fs.readFileSync(full, 'utf8'), 'abc')
  await redo()
  assert.ok(!fs.existsSync(full))
})
