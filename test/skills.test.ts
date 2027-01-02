import type { SkillEntry } from '../core/skills/paths'
const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { createServer } = require('node:http') as typeof import('node:http')
const { createHash } = require('node:crypto') as typeof import('node:crypto')
const fs = require('node:fs') as typeof import('node:fs')
const { join } = require('node:path') as typeof import('node:path')
const { gzipSync } = require('node:zlib') as typeof import('node:zlib')

const lines = require('../dist/core/skills/lines') as typeof import('../core/skills/lines')
const front = require('../dist/core/skills/front') as typeof import('../core/skills/front')
const paths = require('../dist/core/skills/paths') as typeof import('../core/skills/paths')
const merge = require('../dist/core/skills/merge') as typeof import('../core/skills/merge')
const packs = require('../dist/core/skills/pack') as typeof import('../core/skills/pack')
const runs = require('../dist/core/skills/runs') as typeof import('../core/skills/runs')
const search = require('../dist/core/skills/search') as typeof import('../core/skills/search')
const tree = require('../dist/core/skills/tree') as typeof import('../core/skills/tree')
const archives = require('../dist/main/skills/archive') as typeof import('../main/skills/archive')
const bring = require('../dist/main/skills/bring') as typeof import('../main/skills/bring')
const { foldersOf } = require('../dist/main/skills/places') as typeof import('../main/skills/places')
const { recover, mirror } =
  require('../dist/main/storage/recovery') as typeof import('../main/storage/recovery')
const { installed, hash, unmanaged, validateArtifact } =
  require('../dist/main/playbooks/library') as typeof import('../main/playbooks/library')
const { validate } = require('../dist/shared/ipc') as typeof import('../shared/ipc')
const { withNames, namesIn } = require('../dist/core/text/attached') as typeof import('../core/text/attached')
const { desk, entry, write } = require('./skillDesk.ts') as import('./skillDesk').SkillDesk
const { readingRule } = require('../dist/main/agents/dialogue') as typeof import('../main/agents/dialogue')

test('Comparing lines finds the way from one text to the other', () => {
  const samples = ['', 'a\n', 'a\nb\nc\n', 'b\nc\nd\n', 'a\nx\nc', 'x\na\nb\ny\nc\n', 'c\nb\na\n']
  for (const before of samples)
    for (const next of samples) {
      const a = lines.linesOf(before)
      const b = lines.linesOf(next)
      let at = 0
      const out: string[] = []
      for (const x of lines.compareLines(a, b)) {
        assert.equal(a.slice(at, x.from).join(''), b.slice(x.at - (x.from - at), x.at).join(''))
        out.push(...a.slice(at, x.from), ...b.slice(x.at, x.till))
        at = x.to
      }
      out.push(...a.slice(at))
      assert.equal(out.join(''), next)
    }
  const patch = lines.patchOf('SKILL.md', 'a\nb\nc\n', 'a\nB\nc\n')
  assert.match(patch, /@@ -1,3 \+1,3 @@\n a\n-b\n\+B\n c$/)
  assert.match(
    lines.patchOf('x', undefined, 'new'),
    /\/dev\/null\n\+\+\+ b\/x\n@@ -0,0 \+1,1 @@\n\+new\n\\ No newline/
  )
  assert.deepEqual(lines.countChanges('a\nb\n', 'a\nc\nd\n'), { added: 2, removed: 1 })
})

test('Two sides keep what each changed, and only the same place is left to a person', () => {
  const base = Array.from({ length: 12 }, (_, i) => `line ${i}\n`).join('')
  const ours = base.replace('line 2\n', 'mine 2\n')
  const theirs = base.replace('line 9\n', 'other 9\nother 9b\n')
  const joined = lines.joinTexts(base, ours, theirs)
  assert.deepEqual(joined, [{ kind: 'same', text: ours.replace('line 9\n', 'other 9\nother 9b\n') }])
  const clash = lines.joinTexts(base, ours, base.replace('line 2\n', 'theirs 2\n'))
  assert.equal(clash.filter((x) => x.kind === 'clash').length, 1)
  const marked = lines.withMarks(clash, 'a', 'b')
  const { readConflicts, joinConflicts } =
    require('../dist/core/git/conflicts') as typeof import('../core/git/conflicts')
  const pieces = readConflicts(marked)!
  const at = pieces.findIndex((x) => x.kind === 'conflict')
  assert.equal(joinConflicts(pieces, new Map([[at, 'ours']])), ours)
  // Both added the same line, and one of them one more elsewhere.
  assert.deepEqual(lines.joinTexts('a\nb\n', 'a\nb\nc\n', 'z\na\nb\nc\n'), [
    { kind: 'same', text: 'z\na\nb\nc\n' }
  ])
  assert.deepEqual(lines.joinTexts('a\n', 'a\n', ''), [{ kind: 'same', text: '' }])
})

test('Files of two sides come together by their paths', () => {
  const base = [entry('SKILL.md', 'a'), entry('a.txt', 'b'), entry('b.txt', 'c'), entry('c.sh', 'd')]
  const ours = [entry('SKILL.md', 'a1'), entry('b.txt', 'c'), entry('c.sh', 'd', true), entry('new.txt', 'e')]
  const theirs = [entry('SKILL.md', 'a2'), entry('a.txt', 'b2'), entry('c.sh', 'd2'), entry('b.txt', 'c')]
  const { files, both } = merge.joinFiles(base, ours, theirs)
  // One side made it a program and the other changed what it says, which does not touch.
  assert.deepEqual(files.map((x) => x.path).sort(), ['b.txt', 'c.sh', 'new.txt'])
  assert.deepEqual(
    files.find((x) => x.path === 'c.sh'),
    entry('c.sh', 'd2', true)
  )
  // Deleted here and changed there is for a person as well.
  assert.deepEqual(both.map((x) => x.path).sort(), ['SKILL.md', 'a.txt'])
  assert.equal(both.find((x) => x.path === 'a.txt')?.ours, undefined)
  assert.deepEqual(
    merge.changesOf([entry('a', '1'), entry('b', '2')], [entry('c/a', '1'), entry('b', '3')]),
    [
      { path: 'b', kind: 'changed' },
      { path: 'c/a', kind: 'added', from: 'a' }
    ]
  )
})

test('Paths cannot leave the folder and mean the same on every system', () => {
  for (const bad of [
    '../a',
    'a/../b',
    '/etc/passwd',
    'C:\\x',
    'a//b',
    'con',
    'a/NUL.txt',
    'x.',
    'a\0b',
    'a:b',
    'a\u202eb',
    ''
  ])
    assert.throws(() => paths.cleanPath(bad), Error, bad)
  assert.equal(paths.cleanPath('./a\\b.txt'), 'a/b.txt')
  for (const secret of [
    '.env',
    'x/.ENV',
    '.env.local',
    '.git/config',
    'a/node_modules/b',
    '.e\u200bnv',
    '__MACOSX/a',
    '.env '
  ])
    assert.ok(paths.leftOut(secret), secret)
  for (const fine of ['.env.example', 'environment.md', '.github/a', 'gitignore'])
    assert.ok(!paths.leftOut(fine), fine)
  assert.deepEqual(paths.clashes(['a/b', 'A/c', 'x', 'X']).sort(), ['A/c', 'X'])
  assert.deepEqual(paths.clashes(['a', 'a/b']), ['a'])
  assert.deepEqual(paths.skillFolders(['r/x/SKILL.md', 'r/y/SKILL.md', 'r/x/deep/SKILL.md', 'r/readme.md']), [
    'r/x/',
    'r/y/'
  ])
  assert.equal(paths.folderName('週報 / まとめ'), '週報-まとめ')
  assert.equal(paths.folderName('../..'), 'skill')
  assert.equal(paths.folderName('CON'), 'skill-CON')
})

test('The head of a SKILL.md is read and changed without touching the rest', () => {
  const text =
    '---\nname: "Weekly: report"\ndescription: >\n  First line\n  goes on.\n\n  New one\ntags:\n  - one\n  - "two, three"\nallowed-tools: Bash(ls *)\n# note\nmetadata:\n  a: 1\n---\n\n# Body\n'
  const x = front.readFront(text)
  assert.equal(x.name, 'Weekly: report')
  assert.equal(x.description, 'First line goes on.\n\nNew one'.replace('\n\n', '\n\n'))
  assert.deepEqual(x.tags, ['one', 'two, three'])
  assert.equal(x.body, '# Body\n')
  assert.ok(!x.broken)
  const next = front.setFront(text, { name: 'Other', tags: ['x'] })
  assert.match(next, /^---\nname: Other\ndescription: >\n {2}First line/)
  assert.match(
    next,
    /tags:\n {2}- "x"\nallowed-tools: Bash\(ls \*\)\n# note\nmetadata:\n {2}a: 1\n---\n\n# Body\n$/
  )
  assert.equal(front.setFront(text, { name: x.name, description: x.description }), text)
  const made = front.setFront('# Hello\n', { name: 'yes', description: 'a: b' })
  assert.equal(made, '---\nname: "yes"\ndescription: "a: b"\n---\n\n# Hello\n')
  assert.ok(front.readFront('---\nname: a\n').broken)
  assert.ok(front.readFront('---\nname: a\n{{bad\n---\n').broken)
  assert.equal(front.readFront('---\n---\nx').body, 'x')
  assert.equal(front.readFront('no head\n---\n').name, '')
})

test('What a skill could do on a computer is found, and what cannot be read is told', () => {
  const found = runs.runsOf([
    {
      path: 'SKILL.md',
      program: false,
      hash: '1',
      text: '---\nname: a\nallowed-tools: Bash(*)\nhooks:\n  Stop:\n    - command: x\n---\nNow: !`git status`\n\n```!\nrm -rf x\n```\n'
    },
    { path: 'scripts/a.py', program: false, hash: '2' },
    { path: 'tool', program: true, hash: '3' },
    { path: '.mcp.json', program: false, hash: '4', text: '{"mcpServers":{}}' },
    { path: 'notes.md', program: false, hash: '5' },
    { path: 'data.csv', program: false, hash: '6' }
  ])
  assert.deepEqual(
    found.map((x) => x.kind + ' ' + x.path),
    [
      'hooks SKILL.md',
      'inline SKILL.md',
      'servers .mcp.json',
      'allowed SKILL.md',
      'unclear notes.md',
      'program scripts/a.py',
      'program tool'
    ]
  )
  assert.equal(found[1].text, 'git status\nrm -rf x')
  assert.deepEqual(
    runs.runsOf([{ path: 'SKILL.md', program: false, hash: '', text: 'Use `ls` and wait!' }]),
    []
  )
  const before = [{ kind: 'program', path: 'a.sh', text: '', hash: '1' }] as const
  assert.equal(runs.newRuns([...before], [{ ...before[0], hash: '2' }]).length, 1)
  assert.equal(runs.newRuns([...before], [...before]).length, 0)
})

test('A packed skill opens again letter by letter, and nothing can pretend to be one', () => {
  const skill = {
    note: 'Ends --> early',
    base: 'abc',
    files: [
      { path: 'SKILL.md', text: '# Title\n\n<!-- shikaki-skill 1 {"note":1} -->\n', program: false },
      { path: 'run.sh', text: '#!/bin/sh\n\n----- x.sh -----\necho 日本\n', program: true },
      { path: 'empty.txt', text: '', program: false }
    ]
  }
  const body = packs.pack(skill)
  assert.ok(body.startsWith('# Title'))
  assert.equal(body, body.trim())
  assert.deepEqual(packs.unpack(body), skill)
  assert.equal(packs.unpack('Plain words'), undefined)
  assert.equal(packs.unpack(body.replace('日本', '日本人')), undefined)
  assert.equal(packs.unpack(body.replaceAll('run.sh', '../a.')), undefined)
  assert.equal(packs.unpack(body + '\nmore'), undefined)
})

test('Searching does not care for width, capitals or syllabaries', () => {
  assert.ok(search.finds('ホウコク ＡＢＣ', 'ほうこく', 'x abc'))
  assert.ok(!search.finds('a z', 'abc'))
  const x = (name: string, used: number, group: string) => ({ name, description: '', tags: [], used, group })
  const list = [x('b', 0, 'mine'), x('a', 5, 'mine'), x('c', 0, 'shared')]
  assert.deepEqual(
    search.sections(list, '', ['mine', 'shared']).map((y) => [y.key, y.items.map((z) => z.name).join()]),
    [
      ['recent', 'a'],
      ['mine', 'b'],
      ['shared', 'c']
    ]
  )
  assert.deepEqual(
    search.sections([x('xab', 0, ''), x('ab', 0, '')], 'AB', [])[0].items.map((y) => y.name),
    ['ab', 'xab']
  )
})

/** Writes a tar by hand, so that it can also say what no honest program would. */
function tar(rows: { path: string; text?: string; type?: string; mode?: string; link?: string }[]) {
  const parts: Buffer[] = []
  for (const { path, text = '', type = '0', mode = '0000644', link = '' } of rows) {
    const head = Buffer.alloc(512)
    head.write(path.slice(0, 100), 0)
    head.write(mode + '\0', 100)
    head.write(Buffer.byteLength(text).toString(8).padStart(11, '0') + '\0', 124)
    head.write(type, 156)
    head.write(link, 157)
    head.write('ustar\0' + '00', 257)
    head.write('        ', 148)
    head.write(
      head
        .reduce((a, b) => a + b, 0)
        .toString(8)
        .padStart(6, '0') + '\0 ',
      148
    )
    const body = Buffer.alloc(Math.ceil(Buffer.byteLength(text) / 512) * 512)
    body.write(text)
    parts.push(head, body)
  }
  return Buffer.concat([...parts, Buffer.alloc(1024)])
}
const pax = (key: string, value: string) => {
  const rest = ` ${key}=${value}\n`
  let n = Buffer.byteLength(rest) + 2
  if (String(n).length + Buffer.byteLength(rest) !== n) n = String(n).length + Buffer.byteLength(rest)
  return n + rest
}

test('Archives are read whole, and those made to do harm are refused', async () => {
  const long = 'pack/' + 'deep/'.repeat(25) + 'long.txt'
  const data = gzipSync(
    tar([
      { path: 'pax_global_header', type: 'g', text: pax('comment', 'x') },
      { path: 'pack/', type: '5' },
      { path: 'pack/SKILL.md', text: '# One' },
      { path: 'pack/run.sh', text: 'echo', mode: '0000755' },
      { path: 'x', type: 'x', text: pax('path', long) },
      { path: 'cut', text: 'long' },
      { path: '././@LongLink', type: 'L', text: 'pack/gnu-' + 'n'.repeat(120) + '\0' },
      { path: 'cut', text: 'gnu' },
      { path: 'pack/link', type: '2', link: '/etc/passwd' },
      { path: 'pack/hard', type: '1', link: 'pack/SKILL.md' }
    ])
  )
  const list = await archives.unpackArchive(data)
  assert.deepEqual(
    list.map((x) => [x.path.length > 60 ? x.path.length : x.path, x.kind, x.program]),
    [
      ['pack/SKILL.md', 'file', false],
      ['pack/run.sh', 'file', true],
      [long.length, 'file', false],
      [129, 'file', false],
      ['pack/link', 'link', false],
      ['pack/hard', 'link', false]
    ]
  )
  await assert.rejects(bring.fromArchive(tar([{ path: '../out.txt', text: 'x' }])), /outside/)
  await assert.rejects(bring.fromArchive(tar([{ path: '/etc/x', text: 'x' }])), /outside/)
  const zip = archives.zipOf([
    { path: 'a/SKILL.md', data: Buffer.from('# あ'), program: false },
    { path: 'a/実行.sh', data: Buffer.from('echo '.repeat(50)), program: true }
  ])
  const back = await archives.unpackArchive(zip)
  assert.deepEqual(
    back.map((x) => [x.path, x.program, x.data.length]),
    [
      ['a/SKILL.md', false, 5],
      ['a/実行.sh', true, 250]
    ]
  )
  const broken = Buffer.from(zip)
  broken[45]++
  await assert.rejects(archives.unpackArchive(broken))
  // It promises few bytes and holds many.
  const bomb = archives.zipOf([{ path: 'SKILL.md', data: Buffer.alloc(5_000_000), program: false }])
  const at = bomb.lastIndexOf(Buffer.from('PK\x01\x02', 'latin1'))
  bomb.writeUInt32LE(10, at + 24)
  await assert.rejects(archives.unpackArchive(bomb))
  await assert.rejects(
    archives.unpackArchive(gzipSync(Buffer.alloc(paths.limits.all + 70 * 1024 * 1024), { level: 1 })),
    /Too large/
  )
  await assert.rejects(archives.unpackArchive(Buffer.from('nothing')))
  const link = archives.zipOf([{ path: 'l', data: Buffer.from('/etc'), program: false }])
  link.writeUInt32LE((0o120777 << 16) >>> 0, link.lastIndexOf(Buffer.from('PK\x01\x02', 'latin1')) + 38)
  assert.equal((await archives.unpackArchive(link))[0].kind, 'link')
})

test('Every save is a version that can come back, and nobody overwrites another silently', async () => {
  const { ask, make, service, s } = desk()
  const first = await make('Report')
  assert.equal(first.version, 1)
  assert.equal(first.description, 'For tests')
  const head = first.versions[0].files[0]
  const text = (await ask({ do: 'file', hash: head.hash, path: 'SKILL.md' })).file!.text!
  assert.match(text, /^---\nname: Report\ndescription: For tests\n---\n\nOne/)
  const save = (from: number, body: string, more: SkillEntry[] = []) =>
    ask({
      do: 'save',
      ref: first.ref,
      from,
      files: [{ path: 'SKILL.md', text: body, program: false }, ...more],
      note: 'Why',
      sure: false
    })
  const two = (await save(1, text.replace('One', 'Uno'))).detail!
  assert.deepEqual([two.version, two.versions[0].note, two.versions.length], [2, 'Why', 2])
  await assert.rejects(save(2, text.replace('One', 'Uno')), /No changes/)
  // Somebody began from the first version: other lines join, the same line is a question.
  const other = (await save(1, text.replace('Three', 'Tres'))).joined!
  assert.equal(other.from, 2)
  assert.equal(other.clashes.length, 0)
  const both = (await ask({ do: 'file', hash: other.files[0].hash, path: 'SKILL.md' })).file!.text!
  assert.match(both, /Uno\nTwo\nTres/)
  const clash = (await save(1, text.replace('One', 'Eins'))).joined!
  assert.match(clash.clashes[0].text!, /<<<<<<< draft\nEins\n\|{7} \nOne\n=======\nUno\n>>>>>>> v2/)
  const secret = await save(2, text + '\napi_key: abcdefgh1234\n')
  assert.deepEqual(secret.secrets, [{ path: 'SKILL.md', line: 10 }])
  assert.equal((await ask({ do: 'open', ref: first.ref })).detail!.version, 2)
  const back = (await ask({ do: 'restore', id: first.ref, n: 1 })).detail!
  assert.equal(back.version, 3)
  assert.equal(back.versions[0].files[0].hash, head.hash)
  await assert.rejects(
    ask({
      do: 'save',
      ref: first.ref,
      from: 3,
      files: [{ path: 'a.md', text: 'x', program: false }],
      note: '',
      sure: true
    }),
    /SKILL\.md/
  )
  await assert.rejects(
    save(3, text, [{ path: '../x', hash: head.hash, size: head.size, program: false }]),
    /Path/
  )
  await assert.rejects(save(3, text, [{ path: 'x', hash: 'f'.repeat(64), size: 3, program: false }]), /File/)
  // Deleting can be taken back, and the name stays free meanwhile.
  assert.equal((await ask({ do: 'drop', id: first.ref })).list!.length, 0)
  const again = await make('Report')
  const list = (await ask({ do: 'back', id: first.ref })).list!
  assert.deepEqual(list.map((x) => x.name).sort(), ['Report', 'Report 2'])
  await service.tidy()
  assert.equal((await ask({ do: 'open', ref: again.ref })).detail!.files, 1)
  assert.equal(installed(s).length, 2)
  await ask({ do: 'enable', ref: again.ref, on: false })
  assert.equal(installed(s).length, 1)
  const copy = (await ask({ do: 'copy', ref: again.ref })).detail!
  assert.equal(copy.name, 'Report 3')
  s.db.close()
})

test('A plain text of the library goes on as it was and becomes a folder with its first change', async () => {
  const { ask, s } = desk()
  const text = (version: number, body: string) => {
    const entry = {
      name: 'Old',
      version,
      kind: 'skill' as const,
      description: 'Kept',
      body,
      permissions: ['instructions'],
      work: ''
    }
    return { ...entry, ...unmanaged, digest: hash(entry) }
  }
  const [one, two] = [text(1, 'First'), text(2, 'Second')]
  s.set('myLibrary', [one, two])
  s.set('installed:personal', [two.digest])
  const [card] = (await ask({ do: 'list' })).list!
  assert.deepEqual([card.ref, card.version, card.enabled, card.id], [two.digest, 2, true, undefined])
  const before = (await ask({ do: 'open', ref: two.digest })).detail!
  assert.deepEqual(
    before.versions.map((x) => x.n),
    [2, 1]
  )
  const made = (
    await ask({
      do: 'save',
      ref: two.digest,
      from: 2,
      files: [
        { path: 'SKILL.md', text: 'Third', program: false },
        { path: 'a.txt', text: 'A', program: false }
      ],
      note: 'More',
      sure: false
    })
  ).detail!
  assert.deepEqual([made.name, made.description, made.version, made.enabled], ['Old', 'Kept', 3, true])
  assert.deepEqual(
    made.versions.map((x) => x.n),
    [3, 2, 1]
  )
  // What was there is still there, letter by letter, and is not shown twice.
  assert.deepEqual(s.read('myLibrary', []), [one, two])
  assert.equal((await ask({ do: 'list' })).list!.length, 1)
  assert.deepEqual(
    installed(s).map((x) => x.body),
    ['Third']
  )
  s.db.close()
})

test('Skills from outside are shown first and ask before anything that can run comes in', async () => {
  const { ask, room, service } = desk()
  const from = join(room, 'from')
  write(from, {
    'one/SKILL.md': '---\nname: One\ndescription: first\n---\nRun scripts/a.sh',
    'one/scripts/a.sh': 'echo 1',
    'one/.env': 'SECRET=1',
    'one/.git/config': 'x',
    'two/SKILL.md': '# Two'
  })
  fs.symlinkSync('/etc/hosts', join(from, 'one', 'hosts'))
  const { stage } = await ask({ do: 'look', from: { kind: 'paths', paths: [from] } })
  assert.deepEqual(
    stage!.found.map((x) => [x.key, x.name, x.files.length]),
    [
      ['one/', 'One', 2],
      ['two/', 'two', 1]
    ]
  )
  assert.deepEqual(stage!.found[0].left.map((x) => x.path + ' ' + x.why).sort(), [
    '.env private',
    '.git private',
    'hosts link'
  ])
  const picks = [{ key: 'one/' }, { key: 'two/' }]
  const asked = await ask({ do: 'take', stage: stage!.id, picks })
  assert.deepEqual(
    asked.ask!.runs.map((x) => x.path),
    ['One/scripts/a.sh']
  )
  assert.equal((await ask({ do: 'list' })).list!.length, 0)
  const wrong = await ask({ do: 'take', stage: stage!.id, picks: [picks[0]], trust: asked.ask!.trust })
  assert.ok(wrong.ask)
  const { taken, list } = await ask({ do: 'take', stage: stage!.id, picks, trust: asked.ask!.trust })
  assert.equal(taken!.length, 2)
  assert.deepEqual(list!.map((x) => x.name).sort(), ['One', 'two'])
  const one = (await ask({ do: 'open', ref: taken![0] })).detail!
  // Files of Windows do not say whether they are programs.
  const { program } = one.versions[0].files.find((x) => x.path === 'scripts/a.sh')!
  assert.equal(program, process.platform !== 'win32')
  // Once more from the same place, as a new version of it.
  fs.writeFileSync(join(from, 'two', 'SKILL.md'), '# Two\nmore')
  const next = (await ask({ do: 'look', from: { kind: 'paths', paths: [join(from, 'two')] } })).stage!
  assert.equal(next.found[0].name, 'two')
  await ask({ do: 'take', stage: next.id, picks: [{ key: '', into: taken![1] }] })
  assert.equal((await ask({ do: 'open', ref: taken![1] })).detail!.version, 2)
  await assert.rejects(ask({ do: 'take', stage: next.id, picks: [{ key: '' }] }), /once more/)
  // A text goes with a request together with its files, and the rules are asked when it runs.
  const given = await service.given([taken![0]])
  const [spelled] = service.spell({ id: 1, provider: 'claude' }, given)
  assert.match(
    spelled.data,
    /<skill name="One">[\s\S]*scripts\/a\.sh \(6 B, program\)[\s\S]*Run scripts\/a\.sh/
  )
  const folder = JSON.parse(/files are in ("[^"]+")/.exec(spelled.data)![1]) as string
  assert.ok(folder.startsWith(service.folder))
  assert.equal(fs.readFileSync(join(folder, 'scripts/a.sh'), 'utf8'), 'echo 1')
  fs.chmodSync(join(folder, 'scripts/a.sh'), 0o700)
  fs.writeFileSync(join(folder, 'scripts/a.sh'), 'changed')
  service.spell({ id: 1, provider: 'claude' }, given)
  assert.equal(fs.readFileSync(join(folder, 'scripts/a.sh'), 'utf8'), 'echo 1')
  const alone = service.spell({ id: 1, provider: 'OpenAI' }, given)[0].data
  assert.match(alone, /scripts\/a\.sh:\n\necho 1|scripts\/a\.sh:\necho 1/)
  assert.ok(!alone.includes('files are in'))
  assert.equal((await ask({ do: 'list' })).list!.find((x) => x.name === 'One')!.times, 3)
})

test('GitHub is read through its lists, whatever its branches are called', async () => {
  const files: Record<string, [string, string]> = {
    'skills/deep/SKILL.md': ['# Deep', '100644'],
    'skills/deep/run.sh': ['echo hi', '100755'],
    'skills/deep/link': ['/etc', '120000'],
    'other/big.bin': ['x', '100644']
  }
  const sha = 'a'.repeat(40)
  const seen: string[] = []
  const id = (text: string) =>
    createHash('sha1')
      .update(`blob ${Buffer.byteLength(text)}\0`)
      .update(text)
      .digest('hex')
  const server = createServer((req, res) => {
    const url = decodeURIComponent(req.url!)
    seen.push(url)
    if (url === '/repos/a/b/commits/feat/x') return res.end(sha)
    const tree = /^\/repos\/a\/b\/git\/trees\/a+(?::(.*))?\?recursive=1$/.exec(url)
    if (tree) {
      const below = tree[1] ? tree[1] + '/' : ''
      return res.end(
        JSON.stringify({
          tree: Object.entries(files)
            .filter(([path]) => path.startsWith(below))
            .map(([path, [text, mode]]) => ({
              path: path.slice(below.length),
              mode,
              type: 'blob',
              size: text.length,
              sha: id(text)
            }))
        })
      )
    }
    const raw = files[url.replace(`/raw/a/b/${sha}/`, '')]
    if (raw) return res.end(raw[0])
    if (url === '/repos/moved/b/commits/HEAD')
      return res.writeHead(302, { location: 'https://example.org/' }).end()
    res.writeHead(404).end()
  })
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const api = 'http://127.0.0.1:' + (server.address() as { port: number }).port
  const { ask } = desk({ github: { api, raw: api + '/raw' } })
  const look = (url: string) => ask({ do: 'look', from: { kind: 'github', url } })
  try {
    const { stage } = await look('https://github.com/a/b/tree/feat/x/skills/deep')
    assert.deepEqual(
      stage!.found[0].files.map((x) => x.path),
      ['SKILL.md', 'run.sh']
    )
    assert.deepEqual(stage!.found[0].left, [{ path: 'link', why: 'link' }])
    assert.equal(stage!.found[0].name, 'deep')
    // The program is not fetched before it was chosen.
    assert.ok(!seen.some((x) => x.endsWith('run.sh')))
    const asked = await ask({ do: 'take', stage: stage!.id, picks: [{ key: '' }] })
    assert.equal(asked.ask!.runs[0].path, 'run.sh')
    files['skills/deep/run.sh'][0] = 'echo no'
    await assert.rejects(look('https://github.com/a/b/tree/missing'), /No such repository/)
    await assert.rejects(look('https://github.com/moved/b'), /no address/)
    for (const bad of [
      'https://example.org/a/b',
      'https://github.com.example.org/a/b',
      'http://github.com/a/b',
      'https://github.com:444/a/b',
      'https://github.com/a',
      'nonsense'
    ])
      await assert.rejects(look(bad), /no address/, bad)
  } finally {
    server.close()
  }
})

test('The folders of the agents are written only on request and never over the work of the person', async () => {
  const { ask, make, home, room, trashed } = desk()
  const skill = await make('My skill')
  const spot = 'claude' as const
  const target = join(home, '.claude', 'skills', 'My-skill')
  const all = Object.values(foldersOf({}, home))
  assert.ok(all.every((x) => x.startsWith(home)))
  assert.equal(foldersOf({ CLAUDE_CONFIG_DIR: join(room, 'c') }, home).claude, join(room, 'c', 'skills'))
  const state = async () => (await ask({ do: 'places', id: skill.ref })).places!.find((x) => x.spot === spot)!
  assert.equal((await state()).state, 'none')
  assert.deepEqual(fs.readdirSync(home), [])
  await ask({ do: 'place', id: skill.ref, spot, agreed: [] })
  assert.equal((await state()).state, 'latest')
  assert.match(fs.readFileSync(join(target, 'SKILL.md'), 'utf8'), /name: My skill/)
  // A new version, which brings a program for the first time.
  const main = skill.versions[0].files[0]
  const save = (from: number, files: ({ path: string; text: string; program: boolean } | SkillEntry)[]) =>
    ask({ do: 'save', ref: skill.ref, from, files, note: '', sure: true })
  await save(1, [main, { path: 'run.sh', text: 'echo 1', program: true }])
  assert.equal((await state()).state, 'behind')
  fs.writeFileSync(join(target, '.env'), 'KEY=mine')
  assert.equal((await state()).state, 'behind')
  const asked = await ask({ do: 'place', id: skill.ref, spot, agreed: [] })
  assert.deepEqual(
    asked.ask!.runs.map((x) => x.path),
    ['run.sh']
  )
  await ask({ do: 'place', id: skill.ref, spot, agreed: [], trust: asked.ask!.trust })
  assert.equal((await state()).state, 'latest')
  assert.equal(fs.readFileSync(join(target, '.env'), 'utf8'), 'KEY=mine')
  assert.deepEqual(fs.readdirSync(join(home, '.claude', 'skills')), ['My-skill'])
  // The person changes it there.
  fs.appendFileSync(join(target, 'SKILL.md'), 'Mine\n')
  assert.deepEqual([(await state()).state, (await state()).changes], ['changed', ['SKILL.md']])
  assert.equal((await ask({ do: 'place', id: skill.ref, spot, agreed: [] })).occupied!.why, 'changed')
  assert.equal((await ask({ do: 'unplace', id: skill.ref, spot, sure: false })).occupied!.why, 'changed')
  const back = await ask({ do: 'bringBack', id: skill.ref, spot })
  assert.equal(back.detail!.version, 3)
  // What came back is the newest version, so there is nothing left to put there.
  assert.equal(back.places!.find((x) => x.spot === spot)!.state, 'latest')
  assert.equal((await state()).version, 3)
  await ask({ do: 'place', id: skill.ref, spot, agreed: [] })
  assert.equal((await state()).state, 'latest')
  assert.match(fs.readFileSync(join(target, 'SKILL.md'), 'utf8'), /Mine/)
  // Both sides change the same line.
  const now = (await ask({ do: 'open', ref: skill.ref })).detail!.versions[0].files
  const text = (await ask({ do: 'file', hash: now[0].hash, path: 'SKILL.md' })).file!.text!
  await save(3, [{ path: 'SKILL.md', text: text.replace('One', 'App'), program: false }, now[1]])
  fs.writeFileSync(join(target, 'SKILL.md'), text.replace('One', 'There'))
  assert.equal((await state()).state, 'both')
  const { joined } = await ask({ do: 'bringBack', id: skill.ref, spot })
  assert.equal(joined!.clashes.length, 1)
  await ask({
    do: 'save',
    ref: skill.ref,
    from: joined!.from,
    files: [...joined!.files, { path: 'SKILL.md', text: text.replace('One', 'Both'), program: false }],
    note: '',
    sure: true,
    spot
  })
  assert.equal((await state()).state, 'behind')
  // Or the person gives their own version up, and it is kept aside.
  fs.writeFileSync(join(target, 'SKILL.md'), 'Ruined')
  const over = await ask({ do: 'place', id: skill.ref, spot, agreed: ['changed'] })
  assert.equal(over.kept, over.copies![0].id)
  assert.deepEqual(over.copies![0].paths, ['SKILL.md'])
  assert.equal(fs.readFileSync(join(target, '.env'), 'utf8'), 'KEY=mine')
  // Only what was put there goes, and the folder stays with what is the person's.
  const gone = await ask({ do: 'unplace', id: skill.ref, spot, sure: false })
  assert.equal(gone.rest, true)
  assert.deepEqual(fs.readdirSync(target), ['.env'])
  assert.deepEqual(
    trashed.map((x) => fs.lstatSync(x).isFile()),
    [true, true]
  )
  assert.equal((await state()).state, 'none')
  // Something else of the same name, and a link.
  write(target, { 'SKILL.md': '# Foreign' })
  assert.equal((await state()).state, 'foreign')
  assert.equal((await ask({ do: 'place', id: skill.ref, spot, agreed: [] })).occupied!.why, 'folder')
  assert.equal(fs.readFileSync(join(target, 'SKILL.md'), 'utf8'), '# Foreign')
  assert.deepEqual(
    (await ask({ do: 'seen' })).seen!.map((x) => x.names),
    [['My-skill']]
  )
  const found = (await ask({ do: 'look', from: { kind: 'spot', spot, names: ['My-skill'] } })).stage!
  assert.equal(found.found[0].name, 'My-skill')
  await assert.rejects(ask({ do: 'look', from: { kind: 'spot', spot, names: ['../..'] } }), /File changed/)
  const elsewhere = join(room, 'elsewhere')
  fs.renameSync(target, elsewhere)
  fs.symlinkSync(elsewhere, target)
  assert.equal((await ask({ do: 'place', id: skill.ref, spot, agreed: [] })).occupied!.why, 'link')
  const last = await ask({ do: 'place', id: skill.ref, spot, agreed: ['link'] })
  const sure = await ask({ do: 'place', id: skill.ref, spot, agreed: ['link'], trust: last.ask!.trust })
  assert.equal(sure.places!.find((x) => x.spot === spot)!.state, 'latest')
  assert.equal(fs.readFileSync(join(elsewhere, 'SKILL.md'), 'utf8'), '# Foreign')
})

test('A skill leaves as a zip or a folder, and survives a damaged database', async () => {
  const { ask, make, room, picked, s, file } = desk()
  const skill = await make('Out')
  picked.save = join(room, 'out.zip')
  await ask({ do: 'export', ref: skill.ref, how: 'zip' })
  const list = await bring.inArchive(picked.save)
  assert.deepEqual(
    list.map((x) => x.path),
    ['Out/SKILL.md']
  )
  picked.open = [room]
  assert.equal((await ask({ do: 'export', ref: skill.ref, how: 'folder' })).kept, join(room, 'Out'))
  await assert.rejects(ask({ do: 'export', ref: skill.ref, how: 'folder' }), /Folder exists/)
  const { jobs } = require('../dist/main/sessions/jobs') as typeof import('../main/sessions/jobs')
  jobs(s)
  s.db.exec('create table if not exists outbox(id text primary key,org text,event text)')
  mirror(s, file)
  s.run("update skills set description='later'")
  s.db.close()
  fs.writeFileSync(file, 'broken'.repeat(2000))
  for (const x of ['-wal', '-shm']) fs.rmSync(file + x, { force: true })
  const next = recover(file)
  assert.ok(next.recovered)
  assert.deepEqual(
    next.s.all<{ description: string }>('select description from skills').map((x) => x.description),
    ['later']
  )
  assert.equal(next.s.all('select * from skill_versions').length, 1)
  next.s.db.close()
})

test('A request names its skills apart from its files', () => {
  const text = withNames('Do it\n📎 no', [{ name: 'A · b', skill: {} }, { name: 'x.png' }])
  assert.deepEqual(namesIn(text), { body: 'Do it\n📎 no', skills: ['A b'], files: ['x.png'] })
  assert.deepEqual(namesIn('Plain'), { body: 'Plain', skills: [], files: [] })
  assert.equal(readingRule('/a b/skills/use'), 'Read(//a b/skills/use/**)')
  assert.equal(readingRule('C:\\Data\\x'), 'Read(//c/Data/x/**)')
  const sent = validate('send', { sid: 1, body: 'x', skills: [crypto.randomUUID()] })
  assert.equal(sent.skills.length, 1)
  assert.throws(() => validate('send', { sid: 1, body: 'x', skills: ['../x'] }))
})

test('The tree shows the SKILL.md first and moves whole folders', () => {
  const files = ['a10.txt', 'a2.txt', 'SKILL.md', 'docs/SKILL.md', 'docs/a.md', 'docs/in/b.md']
  assert.deepEqual(
    tree.rowsOf(files, new Set(['docs/in'])).map((x) => `${x.depth} ${x.path}${x.dir ? '/' : ''}`),
    ['0 SKILL.md', '0 docs/', '1 docs/in/', '1 docs/a.md', '1 docs/SKILL.md', '0 a2.txt', '0 a10.txt']
  )
  const list = files.map((path) => ({ path }))
  const names = (x: { path: string }[]) => x.map((y) => y.path).sort()
  assert.deepEqual(names(tree.moveFiles(list, 'docs', 'help/docs')), [
    'SKILL.md',
    'a10.txt',
    'a2.txt',
    'help/docs/SKILL.md',
    'help/docs/a.md',
    'help/docs/in/b.md'
  ])
  assert.throws(() => tree.moveFiles(list, 'SKILL.md', 'other.md'), /SKILL\.md/)
  assert.throws(() => tree.moveFiles(list, 'docs', 'docs/in/docs'), /Path/)
  assert.throws(() => tree.moveFiles(list, 'a2.txt', '../a2.txt'), /./)
  assert.throws(() => tree.moveFiles(list, 'a2.txt', '.env'), /Path/)
  // Most systems cannot keep both of these in one folder.
  assert.throws(() => tree.moveFiles(list, 'a2.txt', 'A10.txt'), /Same name/)
  const added = tree.addFiles(list, [{ path: 'A.md' }, { path: 'new.md' }], 'docs')
  assert.deepEqual(added.replaced, ['docs/a.md'])
  assert.deepEqual(names(added.added), ['docs/a.md', 'docs/new.md'])
  assert.throws(() => tree.addFiles(list, [{ path: 'docs' }], ''), /Same name/)
  const moved = tree.moveFiles(list, 'a2.txt', 'b2.txt')
  assert.deepEqual(names(tree.restoreFile(list, moved, 'b2.txt', 'a2.txt')), names(list))
  assert.deepEqual(names(tree.restoreFile(list, moved.slice(1), 'a10.txt')), names(moved))
})

test('What was brought once is known when it is looked at again', async () => {
  const { ask, room } = desk()
  const from = join(room, 'twice')
  write(from, { 'SKILL.md': '---\nname: Twice\n---\nText', 'a.txt': 'aa' })
  const look = async () =>
    (await ask({ do: 'look', from: { kind: 'paths', paths: [from] } })).stage!.found[0].there
  assert.equal(await look(), undefined)
  const { stage } = await ask({ do: 'look', from: { kind: 'paths', paths: [from] } })
  await ask({ do: 'take', stage: stage!.id, picks: [{ key: '' }] })
  assert.equal((await look())!.same, true)
  // As long as before, so only reading it tells.
  fs.writeFileSync(join(from, 'a.txt'), 'bb')
  assert.equal((await look())!.same, false)
})

test('A copy follows the releases of the organization and proposes its changes', async () => {
  const { ask, s, make } = desk()
  const body = (second: string, ninth: string) =>
    '---\nname: Shared\ndescription: Team\n---\n' +
    Array.from({ length: 10 }, (_, i) => `${i === 2 ? second : i === 9 ? ninth : 'line ' + i}\n`).join('')
  const publish = (...texts: string[]) =>
    s.set(
      'library:personal',
      texts.map((text, i) => {
        const entry = validateArtifact({
          kind: 'skill',
          name: 'Shared',
          description: 'Team',
          version: i + 1,
          body: packs.pack({
            note: 'n' + (i + 1),
            base: '',
            files: [
              { path: 'SKILL.md', text, program: false },
              { path: 'help/a.md', text: 'A', program: false }
            ]
          }),
          permissions: ['instructions'],
          work: ''
        })
        return { ...entry, ...unmanaged, author: 'team', digest: hash(entry) }
      })
    )
  const releases = () => s.read('library:personal', []) as { digest: string }[]
  const first = body('line 2', 'line 9')
  publish(first)
  const shared = (await ask({ do: 'list' })).list![0]
  assert.deepEqual([shared.group, shared.files, shared.note], ['shared', 2, 'n1'])
  const copy = (await ask({ do: 'copy', ref: shared.ref })).detail!
  const edit = async (text: string) => {
    const now = (await ask({ do: 'open', ref: copy.id! })).detail!
    const files = now.versions[0].files.map((x) =>
      x.path === 'SKILL.md' ? { path: x.path, text, program: false } : x
    )
    return ask({ do: 'save', ref: copy.id!, from: now.version, files, note: '', sure: false })
  }
  const text = async () => {
    const now = (await ask({ do: 'open', ref: copy.id! })).detail!
    const main = now.versions[0].files.find((x) => x.path === 'SKILL.md')!
    return (await ask({ do: 'file', hash: main.hash, path: main.path })).file!.text!
  }
  await edit((await text()).replace('line 2', 'mine 2'))
  assert.equal((await ask({ do: 'open', ref: copy.id! })).detail!.newer, undefined)

  // Somebody else changed another place: both stay.
  publish(first, body('line 2', 'team 9'))
  assert.equal((await ask({ do: 'open', ref: copy.id! })).detail!.newer!.version, 2)
  assert.equal((await ask({ do: 'offer', id: copy.id!, note: '' })).offer!.trouble, 'behind')
  const after = (await ask({ do: 'follow', id: copy.id!, skip: false })).detail!
  assert.equal(after.newer, undefined)
  assert.match(await text(), /mine 2\n[\s\S]*team 9\n/)

  // The same place: a person decides, and nothing is saved until then.
  publish(first, body('line 2', 'team 9'), body('team 2', 'team 9'))
  const { joined } = await ask({ do: 'follow', id: copy.id!, skip: false })
  assert.deepEqual(
    joined!.clashes.map((x) => x.path),
    ['SKILL.md']
  )
  assert.match(joined!.clashes[0].text!, /<<<<<<<[\s\S]*mine 2[\s\S]*team 2[\s\S]*>>>>>>>/)
  assert.match(await text(), /mine 2/)
  // Keeping the own side all the way through is an answer as well.
  const files = [...joined!.files, joined!.clashes[0].ours!]
  const settled = await ask({
    do: 'save',
    ref: copy.id!,
    from: joined!.from,
    files,
    note: '',
    sure: false,
    base: joined!.base
  })
  assert.equal(settled.detail!.newer, undefined)
  assert.equal(releases()[2].digest, joined!.base)

  // Passing over one is remembered, too.
  publish(first, body('line 2', 'team 9'), body('team 2', 'team 9'), body('team 3', 'team 9'))
  assert.equal((await ask({ do: 'follow', id: copy.id!, skip: true })).detail!.newer, undefined)
  const now = (await ask({ do: 'open', ref: copy.id! })).detail!
  const { offer } = await ask({ do: 'offer', id: copy.id!, note: 'Please' })
  assert.equal(offer!.artifact.name, now.name)
  assert.equal(now.name, 'Shared')
  assert.equal(offer!.artifact.version, 5)
  const sent = packs.unpack(offer!.artifact.body)!
  assert.equal(sent.note, 'Please')
  assert.deepEqual(sent.files.map((x) => x.path).sort(), ['SKILL.md', 'help/a.md'])

  // What was accepted comes back as a release, letter by letter, and is no news for who sent it.
  const accepted = validateArtifact(offer!.artifact)
  assert.equal(accepted.body, offer!.artifact.body)
  const release = { ...accepted, ...unmanaged, author: 'Kai', digest: hash(accepted) }
  s.set('library:personal', [...(s.read('library:personal', []) as object[]), release])
  const round = (await ask({ do: 'open', ref: copy.id! })).detail!
  assert.equal(round.newer, undefined)
  const theirs = (await ask({ do: 'open', ref: release.digest })).detail!
  assert.equal(theirs.version, 5)
  assert.deepEqual(theirs.versions[0].files, round.versions[0].files)
  assert.match(await text(), /\n$/)
  // The next proposal is measured against it.
  assert.deepEqual((await ask({ do: 'offer', id: copy.id!, note: '' })).offer!.changes, [])

  const own = await make('Alone')
  const big = own.versions[0].files
  const offered = async (extra: { path: string; text: string; program: boolean }) => {
    const now = (await ask({ do: 'open', ref: own.id! })).detail!
    await ask({
      do: 'save',
      ref: own.id!,
      from: now.version,
      files: [...big, extra],
      note: '',
      sure: true
    })
    return ask({ do: 'offer', id: own.id!, note: '' })
  }
  assert.equal(
    (await offered({ path: 'a.txt', text: 'word '.repeat(15000), program: false })).offer!.trouble,
    'large'
  )
  const secret = 'AKIA' + 'ABCDEFGHIJKLMNOP'
  const stopped = await offered({ path: 'a.txt', text: 'one\n' + secret, program: false })
  assert.deepEqual(stopped.secrets, [{ path: 'a.txt', line: 2 }])
  assert.equal(stopped.offer, undefined)
  const asked = await offered({ path: 'a.txt', text: 'x\ny\nYour tok' + 'en: ask for it', program: false })
  assert.deepEqual(asked.secrets, [{ path: 'a.txt', line: 3 }])
})
