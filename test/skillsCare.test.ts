import type { SkillEntry } from '../core/skills/paths'
const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')

const lines = require('../dist/core/skills/lines') as typeof import('../core/skills/lines')
const front = require('../dist/core/skills/front') as typeof import('../core/skills/front')
const merge = require('../dist/core/skills/merge') as typeof import('../core/skills/merge')
const runs = require('../dist/core/skills/runs') as typeof import('../core/skills/runs')
const fs = require('node:fs') as typeof import('node:fs')
const { join } = require('node:path') as typeof import('node:path')
const { createServer } = require('node:http') as typeof import('node:http')
const { once } = require('node:events') as typeof import('node:events')
const { spawn } = require('node:child_process') as typeof import('node:child_process')
const { createHash } = require('node:crypto') as typeof import('node:crypto')
const archives = require('../dist/main/skills/archive') as typeof import('../main/skills/archive')
const packs = require('../dist/core/skills/pack') as typeof import('../core/skills/pack')
const { hash, installed, shelf, unmanaged, validateArtifact } =
  require('../dist/main/playbooks/library') as typeof import('../main/playbooks/library')
const { desk, entry, write } = require('./skillDesk.ts') as import('./skillDesk').SkillDesk

const runsIn = (text: string) => runs.runsOf([{ path: 'SKILL.md', program: false, hash: '', text }])
const inline = (text: string) =>
  runsIn(text)
    .filter((x) => x.kind === 'inline')
    .map((x) => x.text)
    .join()

test('A command that runs by itself is found wherever it stands', () => {
  const found: [string, RegExp][] = [
    ['Now: !`rm one`', /^rm one$/],
    ['```!\nrm one\n```\n', /^rm one$/],
    // In one line, in a list, in a quote, behind words, and with more marks.
    ['```!rm one```', /^rm one$/],
    ['- ```!\n  rm one\n  ```\n', /^rm one$/],
    ['1. Look: ```! rm one\n   rm two\n   ```', /^rm one\n\s+rm two$/],
    ['> ```!\n> rm one\n> ```\n', /rm one/],
    ['````!\nrm one\n```\nrm two\n````\n', /rm one[\s\S]*rm two/],
    ['~~~ !\nrm one\n~~~\n', /^rm one$/],
    // The text on the line of the mark counts as well.
    ['```!rm one\nrm two\n```\n', /^rm one\nrm two$/],
    ['!`rm one\n  rm two`', /^rm one\n\s*rm two$/],
    ['状態!`rm one`', /^rm one$/],
    ['!``rm `one` ``', /rm `one`/],
    ['```!\rrm one\r```\r', /^rm one$/],
    ["```!\necho '```'\nrm one\n```\n", /rm one/],
    // Without an end, everything after it is shown.
    ['Look !`rm one\n\nrm two', /rm one[\s\S]*rm two/],
    ['```!\nrm one\nrm two', /rm one[\s\S]*rm two/]
  ]
  for (const [text, all] of found) assert.match(inline(text), all, JSON.stringify(text))
  assert.equal(inline('Use `ls` and wait!\n\n```sh\nls\n```\n'), '')
})

test('A head that cannot be read for sure is said to be unclear, and its keys are found as written', () => {
  const kinds = (head: string) => runsIn(`---\n${head}\n---\nText`).map((x) => x.kind)
  // A lone return ends a line for the readers of YAML.
  assert.deepEqual(kinds('name: a\rhooks:\r  Stop: x'), ['hooks'])
  assert.deepEqual(kinds('"hooks":\n  Stop: x'), ['hooks'])
  assert.deepEqual(kinds('Allowed_Tools: Bash'), ['allowed'])
  assert.deepEqual(kinds('name: a\n{hooks: x}'), ['unclear'])
  assert.deepEqual(kinds('name: a\n"ho\\u006fks": x'), ['unclear'])
  assert.deepEqual(kinds('<<: *all'), ['unclear'])
  assert.deepEqual(kinds('name: "a\n  b'), ['unclear'])
  assert.deepEqual(kinds('name: a\u2028hooks: x'), ['unclear'])
  assert.deepEqual(kinds('name: a\nname: b'), ['unclear'])
  assert.deepEqual(kinds('name: a\nwhen to use: "x"\nmetadata: {\n  a: 1\n}\nnote: see a:b # c'), [])
  const text = '---\nname: a\n' + 'x'.repeat(900) + '\nhooks: last\n---\n'
  assert.match(runsIn(text).find((x) => x.kind === 'unclear')!.text, /hooks: last/)
  assert.match(runsIn('---\nname: a\n\nThe end')[0].text, /The end/)
})

test('Programs are known by how they begin, and what is allowed is told one by one', () => {
  const head = (text: string) => runs.startsLikeProgram(Buffer.from(text, 'latin1'))
  for (const x of ['#!/bin/sh\n', '\xef\xbb\xbf#!/bin/sh', '\x7fELF\x02', 'MZ\x90', '\xcf\xfa\xed\xfe'])
    assert.ok(head(x), x)
  for (const x of ['', '# Title', 'text', '\x89PNG']) assert.ok(!head(x), x)
  const list = runs.runsOf([{ path: 'helper', program: false, starts: true, hash: '1' }])
  assert.deepEqual(
    list.map((x) => x.kind),
    ['program']
  )
  const items = (raw: string) => front.itemsIn(raw)
  assert.deepEqual(items('allowed-tools: Bash(git add:*), Read Bash(rm a, b)'), [
    'Bash(git add:*)',
    'Read',
    'Bash(rm a, b)'
  ])
  assert.deepEqual(items('allowed-tools:\n  - "Bash(x y)"\n  # why\n  - Read'), ['Bash(x y)', 'Read'])
  assert.deepEqual(items('allowed-tools: [Read, "Write"] # both'), ['Read', 'Write'])
  assert.deepEqual(items('allowed-tools: Read\n  Write'), ['Read', 'Write'])
  // What does not fit together is shown the way it is written.
  assert.deepEqual(items('allowed-tools: Bash(a Read'), ['allowed-tools: Bash(a Read'])
})

test('Changing one thing in the head leaves every other line as it was', () => {
  const text =
    '\ufeff---\r\n# mine\r\n\r\nname: foo # short\r\nwhen to use: "x"\r\n"license": MIT\r\nmetadata: {\r\n  a: 1\r\n}\r\ntags: # all\r\n  - one # first\r\n  # between\r\n  - two\r\n\r\n# end\r\n---\r\n\r\nbody\r\n'
  assert.ok(!front.readFront(text).broken)
  assert.equal(front.setFront(text, { name: 'bar' }), text.replace('name: foo', 'name: bar'))
  assert.equal(
    front.setFront(text, { tags: ['two', 'new'] }),
    text.replace('  - one # first\r\n', '').replace('- two\r\n', '- two\r\n  - "new"\r\n')
  )
  assert.equal(
    front.setFront(text, { tags: ['two', 'one'] }),
    text
      .replace('tags: # all', 'tags: ["two", "one"] # all')
      .replace('  - one # first\r\n', '')
      .replace('  - two\r\n', '')
  )
  assert.equal(
    front.setFront(text, { description: 'new' }),
    text.replace('# short\r\n', '# short\r\ndescription: new\r\n')
  )
  const block = '---\ndescription: >\n  One\n\n  # two\n# mine\nname: a\n---\n'
  assert.equal(front.readFront(block).description, 'One\n\n# two')
  assert.equal(front.setFront(block, { description: 'x' }), '---\ndescription: x\n# mine\nname: a\n---\n')
  assert.equal(front.setFront(block, { description: '' }), '---\n# mine\nname: a\n---\n')
  // A head that nobody can read for sure is not written to.
  for (const bad of ['---\nname: a\n', '---\nname: a\n{{bad\n---\n', '---\nname: a\nname: b\n---\n'])
    assert.equal(front.setFront(bad, { name: 'c', tags: ['d'] }), bad)
})

test('A long description is only shortened for lists, never for whoever writes it', () => {
  const text = `---\nname: a\ndescription: ${'x'.repeat(1500)}\n---\n`
  assert.equal(front.readFront(text).description.length, 1200)
  assert.equal(front.readFront(text, true).description.length, 1500)
})

test('A text keeps the line ends it had', () => {
  const crlf = 'a\r\nb\r\nc\r\n'
  assert.equal(lines.keepEnds(crlf, 'a\nB\nc\nd\n'), 'a\r\nB\r\nc\r\nd\r\n')
  assert.equal(lines.keepEnds('a\rb', 'a\rb\nc'), 'a\rb\rc')
  const mixed = 'a\r\nb\nc\r\nd'
  assert.equal(lines.keepEnds(mixed, 'a\nb\nc\nd'), mixed)
  assert.equal(lines.keepEnds(mixed, 'a\nb\nx\nc\nd'), 'a\r\nb\nx\nc\r\nd')
  assert.equal(lines.keepEnds(mixed, 'a\nB\nC\nd\ne'), 'a\r\nB\nC\r\nd\r\ne')
  assert.equal(lines.keepEnds('a\nb', 'a\nc'), 'a\nc')
  assert.equal(lines.plainEnds(crlf + 'x\ry'), 'a\nb\nc\nx\ny')
})

test('Names that differ only in capitals are one file when two sides come together', () => {
  const join = (...x: [SkillEntry[], SkillEntry[], SkillEntry[]]) => {
    const { files, both } = merge.joinFiles(...x)
    return { files: files.map((y) => `${y.path} ${y.hash.replace(/0+$/, '')}`).sort(), both }
  }
  const added = join([], [entry('Guide.md', 'a')], [entry('guide.md', 'b')])
  assert.deepEqual([added.files, added.both.length], [[], 1])
  assert.deepEqual(join([], [entry('Guide.md', 'a')], [entry('guide.md', 'a')]).files, ['Guide.md a'])
  // Renamed here and changed there.
  const was = [entry('guide.md', 'a')]
  assert.deepEqual(join(was, [entry('Guide.md', 'a')], [entry('guide.md', 'b')]).files, ['Guide.md b'])
  assert.deepEqual(join(was, [entry('guide.md', 'b')], [entry('Guide.md', 'a')]).files, ['Guide.md b'])
  assert.deepEqual(join([], [entry('Docs/a', 'a'), entry('Docs/b', 'b')], [entry('docs/c', 'c')]).files, [
    'Docs/a a',
    'Docs/b b',
    'Docs/c c'
  ])
  assert.equal(join([entry('docs/a', 'a')], [], [entry('docs/a', 'b')]).both[0].ours, undefined)
})

const spot = 'claude' as const
/** A skill the way the library keeps one that is a single text. */
function release(name: string, version: number, body: string, author = 'local') {
  const entry = validateArtifact({
    name,
    version,
    kind: 'skill',
    description: 'd',
    body,
    permissions: ['instructions'],
    work: ''
  })
  return { ...entry, ...unmanaged, author, digest: hash(entry) }
}
type Desk = Pick<ReturnType<typeof desk>, 'ask'>
const main = (text: string) => ({
  path: 'SKILL.md',
  text: `---\nname: foo\ndescription: d\n---\n${text}\n`,
  program: false
})
const plain = (path: string, text: string) => ({ path, text, program: false })
type Files = Parameters<Desk['ask']>[0] extends infer C
  ? C extends { do: 'save'; files: infer F }
    ? F
    : never
  : never
/** One more version, whatever the one before was. */
async function next(d: Desk, id: string, files: Files) {
  const { version } = (await d.ask({ do: 'open', ref: id })).detail!
  return (await d.ask({ do: 'save', ref: id, from: version, files, note: '', sure: true })).detail!
}
const place = (
  d: Desk,
  id: string,
  ...agreed: NonNullable<Extract<Parameters<Desk['ask']>[0], { do: 'place' }>['agreed']>
) => d.ask({ do: 'place', id, spot, agreed })
const state = async (d: Desk, id: string) =>
  (await d.ask({ do: 'places', id })).places!.find((x) => x.spot === spot)!
const windows = process.platform === 'win32'
/** Keeps a file from being read. On Windows another program holds what is in it. */
async function closed(t: import('node:test').TestContext, path: string) {
  if (!windows) {
    fs.chmodSync(path, 0)
    return async () => fs.chmodSync(path, 0o644)
  }
  const hold =
    "$f=[IO.File]::Open($env:HELD,'Open','Read','None');$f.Lock(0,1000);'held';[void][Console]::In.ReadLine()"
  const child = spawn('powershell', ['-NoProfile', '-Command', hold], {
    env: { ...process.env, HELD: path },
    stdio: ['pipe', 'pipe', 'inherit']
  })
  const over = once(child, 'exit')
  t.after(() => (child.kill(), over))
  await once(child.stdout, 'data')
  return async () => {
    child.stdin.end('\n')
    await over
  }
}
/** Names with a colon do not exist on Windows. */
const possible = (names: string[]) => names.filter((x) => !windows || !x.includes(':'))
const list = (folder: string) =>
  fs.existsSync(folder)
    ? fs
        .readdirSync(folder, { recursive: true })
        .map((x) => String(x).replaceAll('\\', '/'))
        .sort()
    : []
const text = (...path: string[]) => fs.readFileSync(join(...path), 'utf8')

test('An update touches the files it put there and nothing else', async () => {
  const d = desk()
  const { ref } = await d.make('foo')
  const target = join(d.home, '.claude', 'skills', 'foo')
  await next(d, ref, [
    main('1'),
    plain('old/a.txt', 'a'),
    plain('.env.example', 'OLD'),
    plain('.envrc', 'OLD')
  ])
  await place(d, ref)
  write(target, {
    '.git/HEAD': 'ref',
    ...(!windows && { 'memo:1.md': 'my notes' }),
    '.npmrc': 'k',
    'node_modules/p/i.js': '1',
    '.env/pyvenv.cfg': '1',
    'notes.md': 'mine',
    'old/b.txt': 'mine'
  })
  fs.symlinkSync(d.room, join(target, 'link'))
  fs.writeFileSync(join(target, 'big.bin'), Buffer.alloc(51 * 1024 * 1024))
  const mine = possible([
    '.git/HEAD',
    'memo:1.md',
    '.npmrc',
    'node_modules/p/i.js',
    '.env/pyvenv.cfg',
    'notes.md',
    'old/b.txt',
    'link',
    'big.bin'
  ])
  const before = mine.map((x) => fs.lstatSync(join(target, x)).ino)
  assert.deepEqual(
    [(await state(d, ref)).state, (await state(d, ref)).extra],
    ['latest', ['notes.md', 'old/b.txt']]
  )
  await next(d, ref, [
    main('2'),
    plain('new/c.txt', 'c'),
    plain('.env.example', 'NEW'),
    plain('.envrc', 'NEW')
  ])
  const done = await place(d, ref)
  assert.deepEqual([done.occupied, done.kept], [undefined, undefined])
  assert.deepEqual(
    mine.map((x) => fs.lstatSync(join(target, x)).ino),
    before
  )
  assert.deepEqual(
    ['.env.example', '.envrc', 'new/c.txt'].map((x) => text(target, x)),
    ['NEW', 'NEW', 'c']
  )
  assert.ok(!fs.existsSync(join(target, 'old', 'a.txt')))
  assert.match(text(target, 'SKILL.md'), /2\n$/)
  assert.deepEqual(
    list(join(d.home, '.claude', 'skills')).filter((x) => !x.startsWith('foo')),
    []
  )
  assert.deepEqual(list(join(d.room, 'data', 'skills', 'replaced')), [])
  // Taking it out leaves the same things, and then there is room for it again.
  assert.equal((await d.ask({ do: 'unplace', id: ref, spot, sure: false })).rest, true)
  assert.deepEqual(
    mine.map((x) => fs.lstatSync(join(target, x)).ino),
    before
  )
  assert.ok(!fs.existsSync(join(target, 'SKILL.md')) && !fs.existsSync(join(target, 'new')))
  assert.equal((await state(d, ref)).state, 'none')
  assert.equal((await place(d, ref)).occupied, undefined)
  assert.deepEqual(
    mine.map((x) => fs.lstatSync(join(target, x)).ino),
    before
  )
})

test('A file of the person in the way is asked about and can come back', async () => {
  const d = desk()
  const { ref } = await d.make('foo')
  const target = join(d.home, '.claude', 'skills', 'foo')
  await place(d, ref)
  write(target, { 'notes.md': 'mine', docs: 'a file' })
  await next(d, ref, [main('2'), plain('notes.md', 'theirs'), plain('docs/a.md', 'a')])
  const asked = await place(d, ref)
  assert.deepEqual([asked.occupied!.why, asked.occupied!.paths], ['files', ['docs', 'notes.md']])
  assert.deepEqual([text(target, 'notes.md'), text(target, 'docs')], ['mine', 'a file'])
  const done = await place(d, ref, 'files')
  assert.deepEqual([text(target, 'notes.md'), text(target, 'docs', 'a.md')], ['theirs', 'a'])
  const [copy] = done.copies!
  assert.deepEqual([copy.id, copy.paths, copy.spot], [done.kept, ['docs', 'notes.md'], spot])
  await d.ask({ do: 'reveal', copy: copy.id })
  assert.equal(text(d.revealed[0], 'notes.md'), 'mine')
  // What it replaces comes from here, so nothing of it has to be kept.
  const back = await d.ask({ do: 'putBack', copy: copy.id })
  assert.deepEqual([text(target, 'notes.md'), text(target, 'docs')], ['mine', 'a file'])
  assert.equal(back.places!.find((x) => x.spot === spot)!.state, 'changed')
  await assert.rejects(d.ask({ do: 'putBack', copy: copy.id }), /no such copy/)
})

test('A change of the person that had to make room is listed and comes back, and so does what replaced it', async () => {
  const d = desk()
  const { ref } = await d.make('foo')
  const target = join(d.home, '.claude', 'skills', 'foo')
  await next(d, ref, [main('1'), plain('a.txt', 'a'), plain('b.txt', 'b')])
  await place(d, ref)
  write(target, { 'a.txt': 'my a' })
  fs.rmSync(join(target, 'b.txt'))
  assert.deepEqual((await place(d, ref)).occupied, { why: 'changed', paths: ['a.txt', 'b.txt'] })
  const first = (await place(d, ref, 'changed')).copies!
  assert.deepEqual(
    first.map((x) => x.paths),
    [['a.txt']]
  )
  write(target, { 'a.txt': 'another a' })
  const { copies } = await d.ask({ do: 'putBack', copy: first[0].id })
  assert.equal(text(target, 'a.txt'), 'my a')
  assert.equal(copies!.length, 1)
  await d.ask({ do: 'putBack', copy: copies![0].id })
  assert.equal(text(target, 'a.txt'), 'another a')
  const left = (await d.ask({ do: 'places', id: ref })).copies!
  assert.equal((await d.ask({ do: 'throwAway', copy: left[0].id })).copies!.length, 0)
  assert.equal(text(d.trashed[0], 'a.txt'), 'my a')
})

test('The same files that did not come from here are only taken over when the person says so', async () => {
  const d = desk()
  const target = join(d.home, '.claude', 'skills', 'bar')
  write(target, { 'SKILL.md': '---\nname: bar\n---\nx\n', '.git/HEAD': 'ref' })
  const look = (await d.ask({ do: 'look', from: { kind: 'spot', spot, names: ['bar'] } })).stage!
  const [id] = (await d.ask({ do: 'take', stage: look.id, picks: [{ key: 'bar/' }] })).taken!
  assert.equal((await state(d, id)).state, 'same')
  assert.deepEqual((await place(d, id)).occupied, { why: 'same', git: true })
  assert.equal((await state(d, id)).state, 'same')
  const ino = fs.statSync(join(target, 'SKILL.md')).ino
  // Nothing is written, although the words for what it is for are missing in it.
  assert.equal((await place(d, id, 'same')).places!.find((x) => x.spot === spot)!.state, 'behind')
  assert.equal(fs.statSync(join(target, 'SKILL.md')).ino, ino)
  await place(d, id)
  assert.equal(text(target, '.git', 'HEAD'), 'ref')
  // Another folder makes room as a whole and comes back as a whole.
  const other = join(d.home, '.claude', 'skills', 'foo')
  write(other, { 'SKILL.md': 'other', '.env': 'KEY=1', '.git/HEAD': 'x' })
  const { ref } = await d.make('foo')
  assert.deepEqual((await place(d, ref)).occupied, { why: 'folder', git: true })
  const done = await place(d, ref, 'folder')
  assert.deepEqual(list(other), ['SKILL.md'])
  assert.deepEqual(done.copies![0].paths, [])
  write(other, { 'extra.txt': 'later' })
  const back = await d.ask({ do: 'putBack', copy: done.kept! })
  assert.deepEqual([text(other, 'SKILL.md'), text(other, '.env')], ['other', 'KEY=1'])
  assert.equal(back.places!.find((x) => x.spot === spot)!.state, 'foreign')
  assert.equal(back.copies!.length, 1)
})

test('A folder has one skill, and the person decides about it when two have the same name for it', async () => {
  const d = desk()
  const a = (await d.make('a b', 'AAA')).ref
  const b = (await d.make('a-b', 'BBB')).ref
  const root = join(d.home, '.claude', 'skills')
  await place(d, a)
  assert.deepEqual([(await state(d, b)).state, (await state(d, b)).by], ['taken', 'a b'])
  assert.deepEqual((await place(d, b)).occupied, { why: 'taken', by: 'a b', beside: 'a-b-2' })
  await d.ask({ do: 'place', id: b, spot, agreed: [], beside: true })
  assert.deepEqual(fs.readdirSync(root).sort(), ['a-b', 'a-b-2'])
  assert.deepEqual([(await state(d, a)).state, (await state(d, b)).state], ['latest', 'latest'])
  await d.ask({ do: 'unplace', id: b, spot, sure: false })
  // Or the other one has to go. What the person changed in it is asked about as well.
  write(root, { 'a-b/SKILL.md': 'mine' })
  assert.equal((await place(d, b, 'taken')).occupied!.why, 'changed')
  await place(d, b, 'taken', 'changed')
  assert.match(text(root, 'a-b', 'SKILL.md'), /BBB/)
  assert.deepEqual([(await state(d, a)).state, (await state(d, b)).state], ['taken', 'latest'])
  // A database in which both already say that it is theirs.
  d.s.run(
    "insert into skill_places select skill||':x',?,spot,'A-B',version,files,runs,created-5 from skill_places where skill=?",
    a,
    b
  )
  d.s.run('update skill_places set key=? where skill=?', a + ':' + spot, a)
  const again = d.again()
  assert.deepEqual([(await state(again, a)).state, (await state(again, b)).state], ['taken', 'latest'])
})

test('When something fails on the way, everything lies where it did before', async () => {
  const d = desk()
  const { ref } = await d.make('foo')
  const target = join(d.home, '.claude', 'skills', 'foo')
  await next(d, ref, [main('1'), plain('a/one.txt', '1'), plain('b/two.txt', '2')])
  await place(d, ref)
  write(target, { 'a/one.txt': 'mine', 'notes.md': 'mine' })
  await next(d, ref, [main('2'), plain('b/three.txt', '3'), plain('notes.md', 'theirs')])
  const before = list(target).map((x) => [x, fs.statSync(join(target, x)).isFile() && text(target, x)])
  const run = d.s.run
  d.s.run = ((sql: string, ...x: never[]) => {
    if (sql.startsWith('insert or replace into skill_places')) throw Error('Disk')
    return run(sql, ...x)
  }) as typeof run
  await assert.rejects(place(d, ref, 'changed', 'files'), /Disk/)
  d.s.run = run
  const now = () => list(target).map((x) => [x, fs.statSync(join(target, x)).isFile() && text(target, x)])
  assert.deepEqual(now(), before)
  assert.deepEqual((await d.ask({ do: 'places', id: ref })).copies, [])
  assert.deepEqual(list(join(d.room, 'data', 'skills', 'replaced')), [])
  assert.deepEqual(fs.readdirSync(join(d.home, '.claude', 'skills')), ['foo'])
  // A folder that cannot be written to. Its mode says nothing on Windows.
  if (!windows) {
    fs.chmodSync(join(target, 'b'), 0o500)
    await assert.rejects(place(d, ref, 'changed', 'files'))
    fs.chmodSync(join(target, 'b'), 0o755)
  }
  assert.deepEqual(now(), before)
  // The trash refuses the second thing.
  d.broken.trash = 2
  await assert.rejects(d.ask({ do: 'unplace', id: ref, spot, sure: true }), /Trash/)
  assert.deepEqual(now(), before)
  assert.equal((await state(d, ref)).state, 'both')
  await place(d, ref, 'changed', 'files')
  assert.equal((await state(d, ref)).state, 'latest')
  // Nothing stays of folders that had to be made for it.
  const fresh = desk()
  const other = (await fresh.make('foo')).ref
  const write2 = fresh.s.run
  fresh.s.run = ((sql: string, ...x: never[]) => {
    if (sql.startsWith('insert or replace into skill_places')) throw Error('Disk')
    return write2(sql, ...x)
  }) as typeof run
  await assert.rejects(place(fresh, other), /Disk/)
  assert.deepEqual(fs.readdirSync(fresh.home), [])
})

test('One thing that cannot be read does not hide the rest, and is not taken for deleted', async (t) => {
  const d = desk()
  const { ref } = await d.make('foo')
  const target = join(d.home, '.claude', 'skills', 'foo')
  await next(d, ref, [main('1'), plain('a.txt', 'a')])
  await place(d, ref)
  write(target, { ...(!windows && { 'a:b.txt': '1' }), 'good.txt': '2', 'locked.txt': '3' })
  const keys = await Promise.all(['a.txt', 'locked.txt'].map((x) => closed(t, join(target, x))))
  const { places } = await d.ask({ do: 'places', id: ref })
  assert.deepEqual(
    places!.map((x) => x.state),
    ['changed', 'none', 'none']
  )
  const back = await d.ask({ do: 'bringBack', id: ref, spot })
  assert.deepEqual(
    back.left!.map((x) => x.path + ' ' + x.why).sort(),
    possible(['a.txt unreadable', 'a:b.txt name', 'locked.txt unreadable'])
  )
  assert.deepEqual(
    back.detail!.versions[0].files.map((x) => x.path),
    ['SKILL.md', 'a.txt', 'good.txt']
  )
  for (const open of keys) await open()
  // It belongs to the skill now, and the others still do not.
  await next(d, ref, [main('3')])
  await place(d, ref)
  assert.deepEqual(list(target), possible(['SKILL.md', 'a:b.txt', 'locked.txt']))
})

test('A file the person left out while deciding stays in the folder', async () => {
  const d = desk()
  const { ref } = await d.make('foo')
  const target = join(d.home, '.claude', 'skills', 'foo')
  await next(d, ref, [main('1')])
  await place(d, ref)
  await next(d, ref, [main('app')])
  write(target, { 'SKILL.md': main('there').text, 'mine.txt': 'mine' })
  const { joined } = await d.ask({ do: 'bringBack', id: ref, spot })
  assert.equal(joined!.clashes.length, 1)
  await d.ask({ do: 'save', ref, from: joined!.from, files: [main('both')], note: '', sure: true, spot })
  await place(d, ref)
  assert.match(text(target, 'SKILL.md'), /both/)
  assert.equal(text(target, 'mine.txt'), 'mine')
})

test('A new skill of the same name does not hide an old text, and both can be saved', async () => {
  for (const how of ['make', 'copy', 'bring', 'before'] as const) {
    const d = desk()
    const old = [release('foo', 1, 'Old one'), release('foo', 2, 'Old two')]
    d.s.set('myLibrary', old)
    d.s.set('installed:personal', [old[1].digest])
    let id = ''
    if (how === 'make') id = (await d.make('foo')).ref
    if (how === 'copy') id = (await d.ask({ do: 'copy', ref: old[1].digest })).detail!.ref
    if (how === 'bring') {
      const { stage } = await d.ask({ do: 'look', from: { kind: 'text', text: '---\nname: Foo\n---\nNew' } })
      assert.deepEqual(stage!.found[0].there, { ref: old[1].digest, name: 'foo', same: false })
      id = (await d.ask({ do: 'take', stage: stage!.id, picks: [{ key: '' }] })).taken![0]
    }
    if (how === 'before') {
      // The way a database may look that was written before this was known.
      id = (await d.make('bar')).ref
      d.s.run("update skills set name='foo' where id=?", id)
    }
    const names = (await d.ask({ do: 'list' })).list!.map((x) => [x.ref, x.version, x.enabled])
    assert.deepEqual(
      names.sort(),
      [
        [id, 1, true],
        [old[1].digest, 2, true]
      ].sort()
    )
    assert.equal(installed(d.s).length, 2)
    const open = (await d.ask({ do: 'open', ref: old[1].digest })).detail!
    assert.deepEqual(
      open.versions.map((x) => x.n),
      [2, 1]
    )
    const saved = (
      await d.ask({
        do: 'save',
        ref: old[1].digest,
        from: 2,
        files: [plain('SKILL.md', 'Edited')],
        note: '',
        sure: true
      })
    ).detail!
    assert.equal(saved.version, 3)
    await next(d, id, [main('mine')])
    assert.equal((await d.ask({ do: 'list' })).list!.length, 2)
    assert.equal(new Set((await d.ask({ do: 'list' })).list!.map((x) => x.name.toLowerCase())).size, 2)
  }
})

test('What comes from outside can become the next version of an old text', async () => {
  const d = desk()
  const old = release('foo', 4, 'Old')
  d.s.set('myLibrary', [old])
  const { stage } = await d.ask({ do: 'look', from: { kind: 'text', text: '---\nname: foo\n---\nNew' } })
  const { taken, list } = await d.ask({
    do: 'take',
    stage: stage!.id,
    picks: [{ key: '', into: old.digest }]
  })
  assert.deepEqual(
    list!.map((x) => [x.ref, x.name, x.version]),
    [[taken![0], 'foo', 5]]
  )
})

test('A copy is its own skill, even with the same words and a long name', async () => {
  const d = desk()
  const shared = release('o', 1, '---\nname: o\ndescription: d\n---\none', 'Team')
  d.s.set('library:personal', [shared])
  const copy = (await d.ask({ do: 'copy', ref: shared.digest })).detail!
  const list = (await d.ask({ do: 'list' })).list!
  assert.deepEqual(list.map((x) => x.ref).sort(), [copy.ref, shared.digest].sort())
  await next(d, copy.ref, [main('two')])
  const long = await d.make('n'.repeat(120))
  const names = [long.ref]
  for (let i = 0; i < 2; i++) names.push((await d.ask({ do: 'copy', ref: long.ref })).detail!.ref)
  const found = (await d.ask({ do: 'list' })).list!.filter((x) => names.includes(x.ref))
  assert.deepEqual(
    found.map((x) => x.name.length),
    [120, 120, 120]
  )
  assert.equal(new Set(found.map((x) => x.name)).size, 3)
  // The library finds each of them by what it is called there.
  assert.equal(shelf(d.s).own.size, 4)
})

test('A proposal that was accepted becomes the beginning, whoever went on since', async () => {
  const d = desk()
  const lead = '\n\n---\nname: foo\ndescription: d\n---\n'
  const body = (...x: string[]) => lead + x.join('\n') + '\n'
  const lines = Array.from({ length: 9 }, (_, i) => 'line ' + i)
  const { ref } = await d.make('foo')
  await next(d, ref, [plain('SKILL.md', body(...lines)), plain('a.txt', 'a')])
  const offer = (await d.ask({ do: 'offer', id: ref, note: 'first' })).offer!
  assert.equal(offer.trouble, undefined)
  const one = { ...release('foo', 1, offer.artifact.body, 'me'), description: 'd' }
  const theirs = packs.pack({
    note: 'more',
    base: one.digest,
    files: [plain('SKILL.md', body(...lines.slice(0, 8), 'theirs')), plain('a.txt', 'a')]
  })
  const two = release('foo', 2, theirs, 'Team')
  // While it waits for an answer, it is nothing to compare with.
  d.s.set('library:personal', [{ ...one, state: 'review' }])
  let now = (await d.ask({ do: 'open', ref })).detail!
  assert.deepEqual([now.newer, now.apart], [undefined, undefined])
  // Both became known at once, and the own one went on as well.
  d.s.set('library:personal', [one, two])
  await next(d, ref, [plain('SKILL.md', body('mine', ...lines.slice(1))), plain('a.txt', 'a')])
  now = (await d.ask({ do: 'open', ref })).detail!
  assert.equal(now.newer?.ref, two.digest)
  assert.equal((await d.ask({ do: 'offer', id: ref, note: '' })).offer!.trouble, 'behind')
  const joined = (await d.ask({ do: 'follow', id: ref, skip: false })).detail!
  const { file } = await d.ask({ do: 'file', hash: joined.versions[0].files[0].hash, path: 'SKILL.md' })
  assert.match(file!.text!, /mine\nline 1[\s\S]*theirs/)
  assert.equal((await d.ask({ do: 'offer', id: ref, note: '' })).offer!.trouble, undefined)
})

test('A skill that only shares its name with one of the organization is compared before it is sent', async () => {
  const d = desk()
  const { ref } = await d.make('foo')
  const shared = release('foo', 3, main('theirs').text, 'Team')
  d.s.set('library:personal', [shared])
  assert.deepEqual((await d.ask({ do: 'open', ref })).detail!.apart, { ref: shared.digest, version: 3 })
  assert.equal((await d.ask({ do: 'offer', id: ref, note: '' })).offer!.trouble, 'apart')
  const { joined } = await d.ask({ do: 'follow', id: ref, skip: false })
  assert.deepEqual([joined!.clashes.length, joined!.base], [1, shared.digest])
  await d.ask({ do: 'follow', id: ref, skip: true })
  assert.equal((await d.ask({ do: 'open', ref })).detail!.apart, undefined)
  assert.equal((await d.ask({ do: 'offer', id: ref, note: '' })).offer!.trouble, undefined)
})

test('A single name or file that does not work is left out, and the rest comes in', async () => {
  const d = desk()
  const from = join(d.room, 'in', 'foo')
  const odd = 'ガイド.md'.normalize('NFD')
  write(from, { 'SKILL.md': main('x').text, [odd]: 'x', ...(!windows && { 'a:b.md': 'x' }) })
  const look = async (path: string) =>
    (await d.ask({ do: 'look', from: { kind: 'paths', paths: [path] } })).stage!
  const { found } = await look(from)
  assert.deepEqual(
    [found[0].trouble, found[0].files.map((x) => x.path), found[0].left],
    [undefined, ['SKILL.md', 'ガイド.md'], windows ? [] : [{ path: 'a:b.md', why: 'name' }]]
  )
  const file = (path: string, text = 'x') => ({
    path: 'foo/' + path,
    data: Buffer.from(text),
    program: false
  })
  const zip = join(d.room, 'a.zip')
  fs.writeFileSync(
    zip,
    archives.zipOf([file('SKILL.md'), file(odd), file('Notes.md', '1'), file('notes.md', '2')])
  )
  const two = (await look(zip)).found[0]
  assert.deepEqual([two.trouble, two.left], [undefined, [{ path: 'notes.md', why: 'name' }]])
  d.picked.open = [zip]
  assert.equal((await d.ask({ do: 'pick', what: 'archive' })).entries!.length, 3)
  // One of them is no text, so it cannot be chosen, and nothing is half done.
  const many = join(d.room, 'many')
  write(many, { 'a/SKILL.md': main('a').text, 'b/SKILL.md': '' })
  fs.writeFileSync(join(many, 'b', 'SKILL.md'), Buffer.from([0x82, 0xa0, 0x82, 0xa2]))
  const stage = await look(many)
  assert.deepEqual(
    stage.found.map((x) => x.trouble),
    [undefined, 'The SKILL.md is no plain text.']
  )
  await assert.rejects(
    d.ask({ do: 'take', stage: stage.id, picks: stage.found.map((x) => ({ key: x.key })) })
  )
  assert.equal((await d.ask({ do: 'list' })).list!.length, 0)
})

test('Hundreds of skills can come in at once, and the ones beyond are told', async () => {
  const d = desk()
  const from = join(d.room, 'in')
  write(from, Object.fromEntries(Array.from({ length: 305 }, (_, i) => [`s${i}/SKILL.md`, 'x'])))
  const { stage } = await d.ask({ do: 'look', from: { kind: 'paths', paths: [from] } })
  assert.deepEqual([stage!.found.length, stage!.more], [300, 5])
  const { taken } = await d.ask({
    do: 'take',
    stage: stage!.id,
    picks: stage!.found.map((x) => ({ key: x.key }))
  })
  assert.equal(taken!.length, 300)
})

test('What was found on GitHub can be taken long after it was looked at, and stays the same commit', async () => {
  const sha = 'a'.repeat(40)
  const files: Record<string, string> = { 'SKILL.md': main('g').text, 'a.md': 'A' }
  const id = (x: string) =>
    createHash('sha1')
      .update(`blob ${Buffer.byteLength(x)}\0`)
      .update(x)
      .digest('hex')
  const seen: string[] = []
  const server = createServer((req, res) => {
    const url = decodeURIComponent(req.url!)
    seen.push(url)
    if (url.includes('/commits/')) return res.end(sha)
    if (url.includes('/git/trees/'))
      return res.end(
        JSON.stringify({
          tree: Object.entries(files).map(([path, x]) => ({
            path,
            mode: '100644',
            type: 'blob',
            size: x.length,
            sha: id(x)
          }))
        })
      )
    res.end(files[url.split('/').pop()!])
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const api = 'http://127.0.0.1:' + (server.address() as { port: number }).port
  const d = desk({ github: { api, raw: api + '/raw', wait: 250 } })
  try {
    const { stage } = await d.ask({ do: 'look', from: { kind: 'github', url: 'o/r' } })
    await new Promise((done) => setTimeout(done, 400))
    const { taken } = await d.ask({ do: 'take', stage: stage!.id, picks: [{ key: '' }] })
    assert.equal(taken!.length, 1)
    assert.ok(seen.filter((x) => x.startsWith('/raw')).every((x) => x.startsWith('/raw/o/r/' + sha)))
  } finally {
    server.closeAllConnections()
    server.close()
  }
})

test('Whatever the person chooses in a clash can be saved', async () => {
  const d = desk()
  const { ref } = await d.make('foo')
  await next(d, ref, [main('theirs')])
  const mine = { do: 'save', ref, note: '', sure: true } as const
  const { joined } = await d.ask({ ...mine, from: 1, files: [main('ours')] })
  const theirs = [...joined!.files, joined!.clashes[0].theirs!]
  await assert.rejects(d.ask({ ...mine, from: joined!.from, files: theirs }), /No changes/)
  assert.equal((await d.ask({ ...mine, from: joined!.from, files: theirs, joined: true })).detail!.version, 2)
  // Names that differ only in their capitals are one question and not two files.
  await next(d, ref, [main('theirs'), plain('Guide.md', 'A')])
  const both = (await d.ask({ ...mine, from: 2, files: [main('theirs'), plain('guide.md', 'B')] })).joined!
  assert.deepEqual([both.files.length, both.clashes.length], [1, 1])
  await d.ask({ ...mine, from: 3, files: [...both.files, both.clashes[0].ours!], joined: true })
  // One side made it a program while both changed it.
  const run = (text: string, program: boolean) => ({ path: 'run.sh', text, program })
  await next(d, ref, [main('x'), run('a\n', false)])
  const { version } = await next(d, ref, [main('x'), run('b\n', true)])
  const marked = (await d.ask({ ...mine, from: version - 1, files: [main('x'), run('c\n', false)] })).joined!
  assert.equal(marked.clashes[0].program, true)
})

const { runner } = require('../dist/main/sessions/runner') as typeof import('../main/sessions/runner')
const { roomKey } = require('../dist/main/sessions/approved') as typeof import('../main/sessions/approved')
const { currentWork, recordRun } =
  require('../dist/main/work/repository') as typeof import('../main/work/repository')
const { jobs } = require('../dist/main/sessions/jobs') as typeof import('../main/sessions/jobs')
const { recover, mirror } =
  require('../dist/main/storage/recovery') as typeof import('../main/storage/recovery')

test('A record names the skill of its own request, and a message knows which ones went with it', async () => {
  const d = desk()
  const { ref } = await d.make('Report')
  const sid = Number(d.s.project(d.home))
  const seen: (string | undefined)[] = []
  // What earlier versions remembered for the whole conversation says nothing about one request.
  d.s.set('skill:personal:' + sid, 'Old@9')
  const r = runner(d.s, () => undefined, {
    guard: (_, task) => {
      task.skill = d.s.read('skill:personal:' + sid, '')
    },
    skills: d.service.spell,
    finish: (info) => void seen.push(info.task.skill),
    execute: async (o) => {
      o.emit('done')
      return {}
    }
  } as Parameters<typeof runner>[2])
  const send = async (files: Awaited<ReturnType<typeof d.service.given>>) => {
    r.enqueue(sid, 'Go', files)
    for (let i = 0; i < 1000 && r.active.size; i++) await new Promise((ok) => setTimeout(ok, 5))
  }
  await send(await d.service.given([ref]))
  await send([])
  assert.deepEqual(
    seen.map((x) => x || ''),
    ['Report@1', '']
  )
  const record = (skill?: string) => {
    recordRun(d.s, d.s.thread(sid), {}, skill)
    return currentWork(d.s, sid).skill
  }
  assert.deepEqual([record('Report@1'), record()], ['Report@1', ''])
  const asked = d.s.history(sid).filter((x) => x.role === 'user')
  assert.deepEqual(asked[0].skills, [{ ref, name: 'Report', version: 1 }])
  assert.equal(asked[1].skills, undefined)
  // What no longer fits when its turn comes is said in the conversation, and nothing of it is sent.
  const long = await d.service.given([(await d.make('Long', 'x'.repeat(100_000))).ref])
  d.s.set(roomKey(sid), { used: 0, max: 20_000 })
  await send(long)
  assert.deepEqual([d.s.history(sid).at(-1)!.body, seen.length], ['skillTooLong', 3])
  d.s.db.close()
})

test('The skills of a message are there again after the database was damaged', async () => {
  const d = desk()
  const { ref } = await d.make('Report')
  const [{ skill }] = await d.service.given([ref])
  d.s.db.close()
  const { s } = recover(d.file)
  jobs(s)
  s.db.exec('create table if not exists outbox(id text primary key,org text,event text)')
  mirror(s, d.file)
  const sid = Number(s.project(d.home))
  s.add(sid, 'user', 'Go', null, [skill!])
  s.db.close()
  fs.writeFileSync(d.file, 'damaged file')
  const back = recover(d.file)
  assert.equal(back.recovered, true)
  assert.equal(back.s.history(sid)[0].skills![0].name, 'Report')
  back.s.db.close()
})

test('What a conversation was told of stays where it was told, and the rest is tidied up', async () => {
  const d = desk()
  const sid = Number(d.s.project(d.home))
  const place = async (name: string, keep: boolean) => {
    const { ref } = await d.make(name)
    const given = await d.service.given([ref])
    const [{ data }] = d.service.spell({ id: sid, provider: 'claude' }, given, '')
    if (keep) d.s.add(sid, 'user', 'Go', null, [given[0].skill!])
    const folder = JSON.parse(/files are in ("[^"]+")/.exec(data)![1]) as string
    const long = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000)
    fs.utimesSync(join(folder, '..'), long, long)
    return folder
  }
  const kept = await place('Kept', true)
  const gone = await place('Gone', false)
  await d.service.tidy()
  assert.deepEqual([fs.existsSync(kept), fs.existsSync(gone)], [true, false])
  d.s.db.close()
})

test('A skill an AI cannot read at once is refused before it is sent, and never cut', async () => {
  const d = desk()
  const sid = Number(d.s.project(d.home))
  const { ref } = await d.make('Long', 'x'.repeat(100_000))
  const as = (provider: string, max?: number, files: import('../shared/model').Attachment[] = []) => {
    d.s.run('update threads set provider=? where id=?', provider, sid)
    d.s.set(roomKey(sid), max ? { used: 0, max } : null)
    return d.service.given([ref], { sid, body: 'Go', files })
  }
  for (const [provider, max] of [['offline'], ['local'], ['claude', 20_000]] as [string, number?][])
    await assert.rejects(as(provider, max), /too long for this AI/, provider)
  const given = await as('claude')
  assert.match(d.service.spell({ id: sid, provider: 'claude' }, given, 'Go')[0].data, /x{100000}/)
  // The rules of its turn may have changed meanwhile.
  await as('claude', 20_000).catch(() => undefined)
  assert.throws(() => d.service.spell({ id: sid, provider: 'claude' }, given, 'Go'), /too long/)
  // What was attached counts as well, before anything leaves the input.
  const note = (size: number) => [{ name: 'a.txt', data: 'y'.repeat(size) }]
  await as('claude', undefined, note(10))
  await assert.rejects(as('claude', undefined, note(400_000)), /too long/)
  // Only the files beside it are left out where there is no room, and the AI knows.
  write(join(d.room, 'from'), { 'SKILL.md': 'z'.repeat(6000), 'more.md': 'y'.repeat(4500) })
  const { stage } = await d.ask({ do: 'look', from: { kind: 'paths', paths: [join(d.room, 'from')] } })
  const { taken } = await d.ask({ do: 'take', stage: stage!.id, picks: [{ key: '' }] })
  const [{ data }] = d.service.spell({ id: sid, provider: 'offline' }, await d.service.given(taken!), 'Go')
  assert.ok(data.includes('z'.repeat(6000)) && !data.includes('yyy'))
  assert.match(data, /cannot open these files here[\s\S]*more\.md/)
  d.s.db.close()
})

test('A step back or a new version leaves alone what was written since', () => {
  const { carryOver } = require('../dist/core/skills/tree') as typeof import('../core/skills/tree')
  const typed = (path: string, text: string) => ({ path, text, program: false })
  const [head, a, a2, b] = [
    entry('SKILL.md', '1'),
    entry('a.md', '2'),
    entry('a.md', '3'),
    entry('b.md', '4')
  ]
  // Files were added, and the person wrote in one of the others before taking that back.
  const after = [head, a2, b]
  const wrote = [typed('SKILL.md', 'mine'), a2, b]
  assert.deepEqual(carryOver(wrote, after, [head, a]), [typed('SKILL.md', 'mine'), a])
  // What was written in the added file stays as well, and so does what is gone since.
  assert.deepEqual(carryOver([head, typed('a.md', 'x'), b], after, [head, a]), [head, typed('a.md', 'x')])
  assert.deepEqual(carryOver([head], [head], [head, a]), [head, a])
  assert.deepEqual(carryOver([head], [head, b], [head, a]), [head, a])
  // Saved while the person went on: what was sent is the kept file now, the rest is still theirs.
  const sent = [typed('SKILL.md', 'one'), a]
  const now = [typed('SKILL.md', 'one'), typed('a.md', 'later')]
  assert.deepEqual(carryOver(now, sent, [b, a]), [typed('a.md', 'later'), b])
  // A file of another spelling does not come beside the own one.
  assert.deepEqual(carryOver([head, typed('B.md', 'x')], [head], [head, b]), [head, typed('B.md', 'x')])
})

test('Two folders of one name come in as two skills', async () => {
  const d = desk()
  write(join(d.room, 'a/foo'), { 'SKILL.md': 'A', 'x.md': '1' })
  write(join(d.room, 'b/foo'), { 'SKILL.md': 'B' })
  const paths = ['a/foo', 'b/foo'].map((x) => join(d.room, x))
  const { stage } = await d.ask({ do: 'look', from: { kind: 'paths', paths } })
  assert.deepEqual(stage!.found.map((x) => [x.name, x.files.length, x.left.length].join()).sort(), [
    'foo 2,1,0',
    'foo,2,0'
  ])
})

test('Files that hold the same can come in at once', async () => {
  const { skillStore } = require('../dist/main/skills/store') as typeof import('../main/skills/store')
  const store = skillStore(desk().s)
  for (let round = 0; round < 5; round++) {
    const all = await Promise.all(
      Array.from({ length: 30 }, (_, i) => store.entry('part-' + i, 'the same ' + round))
    )
    assert.equal(new Set(all.map((x) => x.hash)).size, 1)
    assert.equal(String(await store.read(all[0].hash)), 'the same ' + round)
  }
})
