const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { execFileSync } = require('node:child_process') as typeof import('node:child_process')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')
const { fileStory, storyPatch, lineStory } =
  require('../dist/main/git/story.js') as typeof import('../main/git/story')

function makeRepo(t: { after: (fn: () => void) => void }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'story-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: 'Author One',
    GIT_AUTHOR_EMAIL: 'author@example.invalid',
    GIT_COMMITTER_NAME: 'Author One',
    GIT_COMMITTER_EMAIL: 'author@example.invalid',
    GIT_LITERAL_PATHSPECS: '1'
  }
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] })
  git('init', '-qb', 'main')
  return { root, git }
}

test('follows renames, spaces, Japanese names, merges, patches, and omits emails', async (t) => {
  const { root, git } = makeRepo(t)
  const original = 'old name.txt'
  const renamed = '記録 日本語.txt'

  fs.writeFileSync(path.join(root, original), 'alpha\nbeta\n')
  git('add', '--', original)
  git('commit', '-qm', 'initial draft')

  git('mv', '--', original, renamed)
  git('commit', '-qm', 'rename to japanese')

  // Unrelated merge touching other files must not pollute this file's history.
  git('switch', '-qc', 'unrelated')
  fs.writeFileSync(path.join(root, 'other.txt'), 'other\n')
  git('add', '--', 'other.txt')
  git('commit', '-qm', 'other branch')
  git('switch', '-q', 'main')
  fs.writeFileSync(path.join(root, 'another.txt'), 'another\n')
  git('add', '--', 'another.txt')
  git('commit', '-qm', 'another main')
  git('merge', '-qm', 'unrelated merge', 'unrelated')

  git('switch', '-qc', 'side')
  fs.writeFileSync(path.join(root, renamed), 'alpha\nbeta\nfrom side\n')
  git('commit', '-qam', 'side line')

  git('switch', '-q', 'main')
  fs.writeFileSync(path.join(root, renamed), 'alpha\nbeta\nfrom main\n')
  git('commit', '-qam', 'main line')

  assert.throws(() => git('merge', 'side'))
  fs.writeFileSync(path.join(root, renamed), 'alpha\nbeta\nmerged line\n')
  git('add', '--', renamed)
  git('commit', '-qm', 'merge conflict resolution')

  const story = await fileStory(root, renamed)
  assert.equal(story.more, false)
  assert.deepEqual(
    story.commits.map((c) => c.subject),
    ['merge conflict resolution', 'main line', 'side line', 'rename to japanese', 'initial draft']
  )
  assert.equal(story.commits[0].file, renamed)
  assert.equal(story.commits[3].file, renamed)
  assert.equal(story.commits[4].file, original)

  // Emails must never appear anywhere in Commit objects.
  for (const commit of story.commits) {
    assert.equal(commit.author, 'Author One')
    assert.ok(commit.at > 1_000_000_000_000)
    assert.ok(!JSON.stringify(commit).includes('@'))
    assert.ok(!JSON.stringify(commit).includes('example.invalid'))
  }

  // Patch works for both the newest merge commit and the pre-rename commit.
  const mergePatch = await storyPatch(root, story.commits[0].hash, story.commits[0].file)
  assert.match(mergePatch, /\+merged line/)
  assert.ok(!mergePatch.includes('example.invalid'))

  const firstPatch = await storyPatch(root, story.commits[4].hash, story.commits[4].file)
  assert.match(firstPatch, /\+alpha/)
  assert.ok(!firstPatch.includes('example.invalid'))

  // Line story covers committed lines across renames and uncommitted working-tree / unsaved lines.
  fs.writeFileSync(path.join(root, renamed), 'alpha\nbeta\nmerged line\nworking edit\n')
  const working = await lineStory(root, renamed, 1, 4)
  assert.equal(working.length, 4)
  assert.equal('own' in working[0], false)
  if (!('own' in working[0])) {
    assert.equal(working[0].line, 1)
    assert.equal(working[0].from, 1)
    assert.equal(working[0].subject, 'initial draft')
    assert.equal(working[0].file, original)
    assert.equal(working[0].author, 'Author One')
    assert.ok(!JSON.stringify(working[0]).includes('@'))
  }
  assert.equal('own' in working[2], false)
  if (!('own' in working[2])) {
    assert.equal(working[2].subject, 'merge conflict resolution')
    assert.equal(working[2].file, renamed)
  }
  assert.deepEqual(working[3], { line: 4, own: true })

  // Passing body describes unsaved editor contents through --contents -.
  const unsaved = await lineStory(root, renamed, 1, 4, 'alpha\nbeta\nmerged line\nunsaved line\n')
  assert.equal(unsaved.length, 4)
  assert.deepEqual(unsaved[3], { line: 4, own: true })
  assert.equal('own' in unsaved[0], false)
})

test('handles repository without commits and hostile filenames such as -n', async (t) => {
  const { root, git } = makeRepo(t)
  const hostile = '-n'
  fs.writeFileSync(path.join(root, hostile), 'one\ntwo\n')

  // Unborn repository returns empty history and marks lines as own.
  assert.deepEqual(await fileStory(root, hostile), { commits: [], more: false })
  assert.deepEqual(await lineStory(root, hostile, 1, 2), [
    { line: 1, own: true },
    { line: 2, own: true }
  ])
  await assert.rejects(lineStory(root, hostile, 5, 6), /past the end/)

  git('add', '--', hostile)
  git('commit', '-qm', 'add dash-n file')

  const story = await fileStory(root, hostile)
  assert.equal(story.commits.length, 1)
  assert.equal(story.commits[0].file, hostile)
  assert.equal(story.commits[0].subject, 'add dash-n file')

  const patch = await storyPatch(root, story.commits[0].hash, hostile)
  assert.match(patch, /\+one/)

  const lines = await lineStory(root, hostile, 1, 2)
  assert.equal(lines.length, 2)
  assert.equal('own' in lines[0], false)
  if (!('own' in lines[0])) {
    assert.equal(lines[0].file, hostile)
    assert.equal(lines[0].subject, 'add dash-n file')
  }
})

test('paginates at 50 commits per page', async (t) => {
  const { root, git } = makeRepo(t)
  const file = 'notes.txt'
  for (let i = 1; i <= 55; i++) {
    fs.writeFileSync(path.join(root, file), `rev ${i}\n`)
    git('add', '--', file)
    git('commit', '-qm', `commit ${i}`)
  }

  const page1 = await fileStory(root, file)
  assert.equal(page1.commits.length, 50)
  assert.equal(page1.more, true)
  assert.equal(page1.commits[0].subject, 'commit 55')
  assert.equal(page1.commits[49].subject, 'commit 6')

  const page2 = await fileStory(root, file, 50)
  assert.equal(page2.commits.length, 5)
  assert.equal(page2.more, false)
  assert.equal(page2.commits[0].subject, 'commit 5')
  assert.equal(page2.commits[4].subject, 'commit 1')
})

test('validates paths, hashes, line ranges, 400-line cap, and lines past end', async (t) => {
  const { root, git } = makeRepo(t)
  fs.writeFileSync(path.join(root, 'a.txt'), 'line 1\nline 2\n')
  git('add', '--', 'a.txt')
  git('commit', '-qm', 'init')
  const head = git('rev-parse', 'HEAD').trim()

  for (const badPath of ['', '/etc/passwd', '../escape', 'a/../b', '.git/config', 'sub/.GIT/x']) {
    await assert.rejects(fileStory(root, badPath), /Invalid file path/)
    await assert.rejects(storyPatch(root, head, badPath), /Invalid file path/)
    await assert.rejects(lineStory(root, badPath, 1, 1), /Invalid file path/)
  }

  for (const badHash of ['', 'abc123', 'HEAD', '-n', 'zzzzzzz', 'a'.repeat(65), `${head}..HEAD`]) {
    await assert.rejects(storyPatch(root, badHash, 'a.txt'), /Invalid commit hash/)
  }

  await assert.rejects(lineStory(root, 'a.txt', 2, 1), /greater than end line/)
  await assert.rejects(lineStory(root, 'a.txt', 0, 1), /positive integers/)
  await assert.rejects(lineStory(root, 'a.txt', 1, 401), /400-line limit/)
  await assert.rejects(lineStory(root, 'a.txt', 5, 6), /past the end/)
  await assert.rejects(lineStory(root, 'a.txt', 3, 4, 'only one\n'), /past the end/)
})
