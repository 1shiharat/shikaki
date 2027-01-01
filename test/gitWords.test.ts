const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { execFileSync } = require('node:child_process') as typeof import('node:child_process')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const { condensed, readGitWords } =
  require('../dist/core/text/gitWords.js') as typeof import('../core/text/gitWords')
const { diffLines } = require('../dist/shared/review.js') as typeof import('../shared/review')
const { review } = require('../dist/main/git/git.js')
const diff = (name: string, ...lines: string[]) =>
  [`diff --git a/${name} b/${name}`, `--- a/${name}`, `+++ b/${name}`, '@@ -1 +1 @@', ...lines].join('\n') +
  '\n'
const load = async (file: string) => {
  const { outputFiles } = await (require('esbuild') as typeof import('esbuild')).build({
    entryPoints: [file],
    format: 'cjs',
    bundle: true,
    write: false
  })
  const m = { exports: {} }
  new Function('module', 'exports', outputFiles[0].text)(m, m.exports)
  return m.exports
}
test('what the AI reads of a change is short and holds no keys', () => {
  const key = 'sk-ant-' + 'a1B2'.repeat(10)
  const { files, text } = condensed(
    diff('a.ts', '-const a = 1', '+const a = 2', `+const key = '${key}'`) +
      diff('package-lock.json', '+locked') +
      diff('.env', '+NAME=value') +
      diff('long.ts', '+' + 'x'.repeat(900), ...Array.from({ length: 900 }, () => '+again'))
  )
  assert.deepEqual(files, ['a.ts +2 -1', 'package-lock.json +1 -0', '.env +1 -0', 'long.ts +901 -0'])
  assert.match(text, /\+const a = 2\n\+…\n/)
  assert.ok(!text.includes(key) && !text.includes('+locked') && !text.includes('NAME=value'))
  assert.ok(text.length < 5000 && text.endsWith('\n…\n'))
  const many = Array.from({ length: 40 }, (_, i) => diff(i + '.ts', ...Array(900).fill('+again'))).join('')
  assert.ok(condensed(many).text.length < 27000)
  assert.equal(condensed(many).files.length, 40)
})
test('an answer is taken only when it is what was asked for', () => {
  assert.deepEqual(readGitWords('Here:\n```json\n{"title":" Fix\\nit ","body":"a\\r\\nb"}\n```'), {
    title: 'Fix it',
    body: 'a\nb'
  })
  for (const x of ['', 'no', '{"title":""}', '{"body":"x"}', '{"title":1}', '} {', '{broken}'])
    assert.equal(readGitWords(x), undefined)
})
test('lines that did not change are found between, before and after the changes', async () => {
  const { gapsOf } = (await load('renderer/git/gaps.ts')) as typeof import('../renderer/git/gaps')
  const same = [' a', ' b', ' c']
  const head = 'diff --git a/x b/x\n--- a/x\n+++ b/x\n'
  const of = (text: string) => {
    const { before, after } = gapsOf(diffLines(text))
    return [...before.values(), ...after.values()].map(({ file, from, to }) => [file, from, to])
  }
  assert.deepEqual(
    of(
      head +
        ['@@ -10,7 +10,7 @@', ...same, '-o', '+n', ...same, '@@ -40,4 +40,5 @@', ...same, '+n', ' d'].join(
          '\n'
        )
    ),
    [
      ['x', 1, 9],
      ['x', 17, 39]
    ]
  )
  assert.deepEqual(of(head + ['@@ -1,4 +1,4 @@', '-o', '+n', ...same].join('\n')), [['x', 5, Infinity]])
  // Taking lines away leaves the number of the line before.
  assert.deepEqual(of(head + ['@@ -8,2 +7,0 @@', '-o', '-p'].join('\n')), [['x', 1, 7]])
  assert.deepEqual(of(head.replace('---', 'new file mode 100644\n---') + '@@ -0,0 +1,2 @@\n+n\n+m'), [])
})
test('spaces can be left out, whole files read, and an open conflict is not staged', async (t) => {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join((require('node:os') as typeof import('node:os')).tmpdir(), 'words-'))
  )
  const db = require('../dist/main/storage/store').open(':memory:')
  t.after(() => {
    db.db.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const write = (text: string) => fs.writeFileSync(path.join(root, 'a.txt'), text)
  db.project(root)
  require('./fixtureTrust.ts')(db, root)
  const actions = review(db)
  const invoke = (key: string, args = {}) =>
    actions[key][1](actions[key][0].strict().parse({ sid: 1, ...args }))
  const rest = 'x\n'.repeat(30)
  git('init', '-qb', 'main')
  git('config', 'user.name', 'Test')
  git('config', 'user.email', 'test@example.invalid')
  // The settings of a person must not change how a patch is read.
  git('config', 'diff.context', '0')
  write('one\n' + rest + 'two\n')
  git('add', '.')
  git('commit', '-qm', 'base')
  write('  one\n' + rest + 'three\n')
  const args = { file: 'a.txt', staged: false }
  const all = (await invoke('patch', args)).text
  assert.match(all, /^\+ {2}one\n x\n x\n x\n@@/m)
  const calm = (await invoke('patch', { ...args, calm: true })).text
  assert.ok(!/^\+ {2}one/m.test(calm) && /^\+three/m.test(calm))
  const whole = (await invoke('patch', { ...args, whole: true })).text
  assert.equal(whole.match(/^ x$/gm).length, 30)
  assert.equal(whole.match(/^@@/gm).length, 1)
  git('commit', '-qam', 'mine')
  git('switch', '-qc', 'other', 'HEAD~')
  write('1\n' + rest + 'two\n')
  git('commit', '-qam', 'theirs')
  assert.throws(() => git('merge', 'main'))
  await assert.rejects(invoke('stage', args), /Conflict markers/)
  write('1\n' + rest + 'three\n')
  await invoke('stage', args)
  assert.match(git('status', '--porcelain'), /^M {2}a\.txt/)
})
