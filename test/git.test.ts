const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict'),
  { execFileSync } = require('node:child_process'),
  fs = require('node:fs'),
  path = require('node:path')
const { review } = require('../dist/main/git/git.js')
const { native } = require('./fixtures.ts') as {
  native: (file: string, text: string) => string
}
test('line, hunk, stale selection, conflict and PR commands', async (t) => {
  const root = fs.mkdtempSync(path.join((require('node:os') as typeof import('node:os')).tmpdir(), 'index-'))
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const original = process.env.PATH
  t.after(() => {
    process.env.PATH = original
    fs.rmSync(root, { recursive: true, force: true })
  })
  const db = require('../dist/main/storage/store').open(':memory:')
  t.after(() => db.db.close())
  db.project(root)
  require('./fixtureTrust.ts')(db, root)
  const actions = review(db)
  const invoke = (key: string, args = {}) =>
    actions[key][1](actions[key][0].strict().parse({ sid: 1, ...args }))
  const file = 'a b.txt',
    args = { file, staged: false },
    write = (text: string) => fs.writeFileSync(root + '/' + file, text)
  git('init', '-qb', 'main')
  git('config', 'user.email', 'test@example.invalid')
  git('config', 'user.name', 'Test')
  write('before\n' + 'x\n'.repeat(14) + 'last\n')
  git('add', '.')
  git('commit', '-qm', 'base')
  assert.equal((await invoke('changes')).files.length, 0)
  fs.writeFileSync(root + '/extra', 'example')
  await invoke('stage', { file: 'extra', staged: false })
  assert.equal((await invoke('changes')).files[0].code, 'A')
  await invoke('stage', { file: 'extra', staged: true })
  assert.equal((await invoke('changes')).files[0].code, '?')
  fs.unlinkSync(root + '/extra')
  git('mv', file, 'next')
  const moved = (await invoke('changes')).files[0]
  assert.equal(moved.original, file)
  assert.equal(moved.code, 'R')
  await invoke('stage', { file: 'next', staged: true })
  assert.equal(
    (await invoke('changes')).files.find((f: Record<string, unknown>) => f.file === file).code,
    'D'
  )
  fs.renameSync(root + '/next', root + '/' + file)
  git('switch', '-qc', 'feature')
  write('after\n' + 'x\n'.repeat(14) + 'new\n')
  const part = async (staged: boolean, mode: string, match: string) => {
    const p = await invoke('patch', { file, staged })
    return {
      file,
      staged,
      version: p.version,
      [mode]: p.text.split('\n').findIndex((l: string) => l.startsWith(match)) + 1
    }
  }
  const first = await part(false, 'line', '+after')
  await invoke('stage', first)
  assert.match(git('show', ':' + file), /before\nafter/)
  await assert.rejects(invoke('stage', first))
  await invoke('stage', await part(true, 'line', '+after'))
  assert.equal(git('diff', '--cached'), '')
  await invoke('stage', await part(false, 'hunk', '@@'))
  assert.match(git('show', ':' + file), /^after[\s\S]+last/)
  await invoke('stage', await part(true, 'hunk', '@@'))
  assert.equal(git('diff', '--cached'), '')
  await invoke('stage', args)
  git('commit', '-qm', 'feature')
  assert.match(await invoke('comparison', { ref: 'main', commit: false }), /after/)
  git('switch', '-q', 'main')
  write('other\n')
  git('commit', '-qam', 'other')
  assert.throws(() => git('merge', 'feature'))
  assert.equal((await invoke('changes')).files[0].code, 'U')
  await invoke('resolve', { file, side: 'ours' })
  assert.equal(fs.readFileSync(root + '/' + file, 'utf8'), 'other\n')
  await invoke('resolve', { file, side: 'theirs' })
  await invoke('stage', args)
  assert.equal(git('ls-files', '-u'), '')
  native(
    path.join(root, 'gh'),
    `#!${process.execPath}
console.log(process.argv.slice(2).join(' ') + '\\nhttps://example.org/demo/pull/23')
`
  )
  process.env.PATH = root + path.delimiter + original
  assert.match(
    await invoke('openPR', { title: 'Example', body: 'x', base: 'feature', draft: true }),
    /pr create --base feature --head main .*--draft/
  )
  assert.deepEqual(db.read('work:1').links.at(-1), { kind: 'pr', ref: 'https://example.org/demo/pull/23' })
  assert.match(await invoke('reviewPR', { number: 23, body: 'Test' }), /pr review 23 --comment --body Test/)
  assert.match(await invoke('prDiff', { number: 23 }), /pr diff 23/)
})

test('review notes preserve deleted paths and lines that resemble patch headers', () => {
  const { diffLines } = require('../dist/shared/review.js')
  const rows = diffLines(
    'diff --git a/x b/x\n--- a/x\n+++ /dev/null\n@@ -1 +0,0 @@\n--- text\ndiff --git a/y b/y\n--- a/y\n+++ b/y\n@@ -0,0 +1 @@\n+++ text'
  )
  assert.equal(rows[4].file, 'x')
  assert.equal(rows[4].left, 1)
  assert.equal(rows[9].file, 'y')
  assert.equal(rows[9].right, 1)
})
test('a folder inside a repository only ever touches its own files', async (t) => {
  const os = require('node:os') as typeof import('node:os')
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'inside-')))
  const sub = path.join(root, 'packages', 'app')
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const db = require('../dist/main/storage/store').open(':memory:')
  t.after(() => {
    db.db.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const read = (...at: string[]) => fs.readFileSync(path.join(...at), 'utf8')
  fs.mkdirSync(sub, { recursive: true })
  git('init', '-qb', 'main')
  git('config', 'user.email', 'test@example.invalid')
  git('config', 'user.name', 'Test')
  for (const at of [root, sub]) fs.writeFileSync(path.join(at, 'package.json'), 'base\n')
  git('add', '.')
  git('commit', '-qm', 'base')
  db.project(sub)
  require('./fixtureTrust.ts')(db, sub)
  const trashed: string[] = []
  const actions = review(db, async (file: string) => void (trashed.push(file), fs.rmSync(file)))
  const invoke = (key: string, args = {}) =>
    actions[key][1](actions[key][0].strict().parse({ sid: 1, ...args }))
  const names = async () =>
    (await invoke('changes')).files.map((f: import('../shared/review').Change) => f.code + ' ' + f.file)
  const discard = async (file: string) => {
    const { version } = await invoke('patch', { file, staged: false })
    return invoke('discard', { file, version })
  }

  fs.writeFileSync(path.join(root, 'package.json'), 'top\n')
  fs.writeFileSync(path.join(root, 'note.txt'), 'top')
  // Only the top has changed, and it is not part of this folder.
  assert.deepEqual(await names(), [])
  await assert.rejects(discard('package.json'), /File changed/)
  fs.writeFileSync(path.join(sub, 'package.json'), 'mine\nmore\n')
  fs.writeFileSync(path.join(sub, 'note.txt'), 'mine')
  assert.deepEqual(await names(), ['M package.json', '? note.txt'])
  assert.equal((await invoke('changes')).files[0].added, 2)
  await discard('package.json')
  await invoke('discard', { file: 'note.txt' })
  assert.deepEqual(trashed, [path.join(sub, 'note.txt')])
  assert.equal(read(sub, 'package.json'), 'base\n')
  assert.equal(read(root, 'package.json'), 'top\n')
  assert.equal(read(root, 'note.txt'), 'top')

  // One line of a file is staged as well, although Git names the file from the top.
  fs.writeFileSync(path.join(sub, 'package.json'), 'base\none\n')
  const part = await invoke('patch', { file: 'package.json', staged: false })
  const line = part.text.split('\n').findIndex((x: string) => x === '+one') + 1
  await invoke('stage', { file: 'package.json', staged: false, line, version: part.version })
  assert.equal(git('show', ':packages/app/package.json'), 'base\none\n')

  // A commit takes what the list shows, and says so when more would come along.
  git('add', 'package.json')
  await assert.rejects(invoke('commit', { message: 'x', staged: true }), /Staged outside/)
  git('reset', '-q')
  await invoke('commit', { message: 'mine', staged: false })
  assert.equal(git('show', '--name-only', '--format=').trim(), 'packages/app/package.json')
  assert.equal(git('status', '--porcelain', '-uno').trim(), 'M package.json')

  // Git only knows the name of this one. Its words go to the trash, and are not emptied.
  fs.writeFileSync(path.join(sub, 'plan.md'), 'words')
  git('add', '-N', 'packages/app/plan.md')
  assert.deepEqual(await names(), ['A plan.md'])
  await discard('plan.md')
  assert.equal(trashed.at(-1), path.join(sub, 'plan.md'))
  assert.deepEqual(await names(), [])
})
