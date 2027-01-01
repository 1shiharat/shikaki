const { test } = require('node:test') as typeof import('node:test'),
  { execFileSync } = require('node:child_process') as typeof import('node:child_process'),
  fs = require('node:fs') as typeof import('node:fs'),
  path = require('node:path') as typeof import('node:path')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { innerFile, looksLocal, suggestCommands, noCommands } =
  require('../dist/core/work/commands.js') as typeof import('../core/work/commands')
const { commandService, copyLocal, preparationKey } =
  require('../dist/main/work/commands.js') as typeof import('../main/work/commands')
const { open } = require('../dist/main/storage/store')

const temporary = (t: import('node:test').TestContext) => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'commands-')))
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  return home
}

test('suggestions follow the files of a repository', () => {
  assert.deepEqual(suggestCommands(['package.json', 'package-lock.json'], { dev: 'vite', test: 'vitest' }), {
    setup: 'npm ci',
    start: 'npm run dev',
    test: 'npm run test'
  })
  assert.deepEqual(suggestCommands(['package.json', 'pnpm-lock.yaml'], { start: 'node .' }), {
    setup: 'pnpm install',
    start: 'pnpm run start'
  })
  // The line npm writes into every new package is not a test.
  const placeholder = 'echo "Error: no test specified" && exit 1'
  assert.equal(suggestCommands(['package.json'], { test: placeholder }).test, undefined)
  assert.equal(suggestCommands(['Cargo.toml']).test, 'cargo test')
  assert.deepEqual(suggestCommands(['readme.md']), {})
})

test('only paths inside the folder can be copied', () => {
  for (const good of ['.env', 'config/local.json', 'a b/.env.local'])
    assert.ok(innerFile.safeParse(good).success, good)
  for (const bad of [
    '',
    '/etc/passwd',
    '../x',
    'a/../../x',
    'a//b',
    './a',
    '~/x',
    'C:/x',
    'a\\b',
    '.git/config',
    '.GIT/x',
    'a\nb'
  ])
    assert.equal(innerFile.safeParse(bad).success, false, bad)
  assert.deepEqual(['.env', 'web/.env.local', 'env.ts', 'dist/', 'settings.local.json'].filter(looksLocal), [
    '.env',
    'web/.env.local',
    'settings.local.json'
  ])
})

test('copied files stay inside both folders and never replace anything', (t) => {
  const home = temporary(t)
  const at = (...x: string[]) => path.join(home, ...x)
  for (const dir of ['from/web', 'from/deep/er', 'to', 'outside']) fs.mkdirSync(at(dir), { recursive: true })
  fs.writeFileSync(at('from/.env'), 'A=1')
  fs.writeFileSync(at('from/web/.env'), 'B=2')
  fs.writeFileSync(at('from/deep/er/x.local'), 'C=3')
  fs.writeFileSync(at('from/kept.local'), 'new')
  fs.writeFileSync(at('to/kept.local'), 'old')
  fs.writeFileSync(at('from/large.local'), Buffer.alloc(1_000_001))
  fs.writeFileSync(at('outside/secret'), 'secret')
  const links = process.platform !== 'win32'
  if (links) {
    fs.symlinkSync(at('outside/secret'), at('from/link.local'))
    // The worktree itself may hold a folder that points elsewhere.
    fs.symlinkSync(at('outside'), at('to/web'))
  }
  const copied = copyLocal([at('from')], at('to'), [
    '.env',
    'web/.env',
    'deep/er/x.local',
    'kept.local',
    'large.local',
    'link.local',
    'missing.local'
  ])
  assert.deepEqual(copied, links ? ['.env', 'deep/er/x.local'] : ['.env', 'web/.env', 'deep/er/x.local'])
  assert.equal(fs.readFileSync(at('to/deep/er/x.local'), 'utf8'), 'C=3')
  assert.equal(fs.readFileSync(at('to/kept.local'), 'utf8'), 'old')
  if (links) assert.deepEqual(fs.readdirSync(at('outside')), ['secret'])
})

function setup(t: import('node:test').TestContext) {
  const home = temporary(t)
  const root = path.join(home, 'demo')
  fs.mkdirSync(root)
  const at = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.invalid', ...args], { cwd })
  at(root, 'init', '-qb', 'main')
  fs.writeFileSync(root + '/.gitignore', '.env\nnode_modules\n')
  fs.writeFileSync(root + '/package.json', JSON.stringify({ scripts: { dev: 'vite' } }))
  at(root, 'add', '.')
  at(root, 'commit', '-qm', 'base')
  fs.writeFileSync(root + '/.env', 'A=1')
  const side = path.join(home, 'side')
  at(root, 'worktree', 'add', '-qb', 'side', side)
  const s = open(':memory:')
  t.after(() => s.db.close())
  const sids = [root, side, root, root].map((dir, i) => {
    const sid = i < 2 ? Number(s.project(dir)) : Number(s.create(1, 'local', 'More ' + i))
    if (i < 2) require('./fixtureTrust.ts')(s, dir)
    return sid
  })
  const begun: string[] = [],
    released: number[] = [],
    kept: number[] = []
  const make = () => {
    const service = commandService({
      s,
      r: { hold: (sid: number) => kept.push(sid), release: (sid: number) => released.push(sid) },
      events: () => undefined
    } as never)
    service.connect((sid, task) => void begun.push(sid + ':' + task))
    return service
  }
  const service = make()
  const call = async (key: 'commands' | 'saveCommands' | 'prepare', args: object, on = service) => {
    const [shape, act] = on.actions[key] as unknown as [
      import('zod').ZodObject,
      (p: unknown) => Promise<unknown>
    ]
    return act(shape.strict().parse(args))
  }
  const ended = (sid: number, code: number, stopped = false, on = service) =>
    on.ended({ sid, pane: 61, task: 'setup', words: '', code, stopped, tail: '' })
  /** How far the setup of a conversation is, as the window is told. */
  const state = (sid: number) => s.read(preparationKey(sid)) as { state: string; code?: number } | null
  return { state, sids, begun, released, kept, service, make, call, ended }
}
const saved = { ...noCommands, setup: 'npm ci', test: 'npm test', copy: ['.env'] }

test('every worktree of a repository shares its commands', async (t) => {
  const { call, service, sids } = setup(t)
  const [first, side] = sids
  const before = (await call('commands', { project: 1 })) as Record<string, unknown>
  assert.deepEqual(before, {
    name: 'demo',
    commands: noCommands,
    suggested: { setup: 'npm install', start: 'npm run dev' },
    local: ['.env']
  })
  await call('saveCommands', { project: 1, commands: saved })
  const beside = (await call('commands', { project: 2 })) as Record<string, unknown>
  assert.deepEqual([beside.name, beside.commands], ['demo', saved])
  await service.ready(side)
  assert.equal(service.line(side, 'test'), 'npm test')
  assert.equal(service.line(first, 'start'), '')
  for (const wrong of [{ copy: ['../x'] }, { setup: 'a\nb' }, { setup: 'x'.repeat(501) }])
    await assert.rejects(call('saveCommands', { project: 1, commands: { ...saved, ...wrong } }))
})

test('requests follow the setup, two worktrees at a time', async (t) => {
  const { call, service, state, sids, begun, released, kept, ended, make } = setup(t)
  const [a, b, c, d] = sids
  await call('saveCommands', { project: 1, commands: saved })
  const asked: number[] = []
  for (const sid of [a, b, c]) await service.prepare(sid, () => asked.push(sid))
  assert.deepEqual(asked, [a, b, c])
  assert.deepEqual(begun, [a + ':setup', b + ':setup'])
  assert.deepEqual([state(a)?.state, state(c)?.state], ['running', 'waiting'])
  ended(a, 0)
  assert.deepEqual([state(a), released, begun.length], [undefined, [a], 3])
  // A failure keeps the request, and running it again brings it back into the line.
  ended(b, 7)
  assert.deepEqual([state(b), kept, released], [{ state: 'failed', code: 7 }, [b], [a]])
  await call('prepare', { sid: b, action: 'again' })
  assert.deepEqual([state(b)?.state, begun.at(-1)], ['running', b + ':setup'])
  await call('prepare', { sid: b, action: 'again' })
  assert.equal(begun.length, 4)
  ended(b, 0, true)
  assert.equal(state(b)?.state, 'stopped')
  await call('prepare', { sid: b, action: 'skip' })
  assert.deepEqual([state(b), released.at(-1)], [undefined, b])
  // Someone who does not want to wait is not asked again once the command is over.
  await service.prepare(d, () => undefined)
  await call('prepare', { sid: d, action: 'skip' })
  const count = released.length
  ended(d, 0)
  assert.equal(released.length, count)
  // A folder without a command fails at once. The request must be there by then, to be kept.
  await call('saveCommands', { project: 1, commands: { ...saved, setup: '' } })
  const order: string[] = []
  service.connect(() => {
    order.push('begin')
    throw Error('No command')
  })
  await service.prepare(a, () => order.push('request'))
  assert.deepEqual([order, state(a)?.state, kept.at(-1)], [['request', 'begin'], 'failed', a])
  await call('saveCommands', { project: 1, commands: saved })
  // Whatever ran when the app closed did not finish.
  const next = make()
  assert.equal(state(c)?.state, 'stopped')
  assert.equal(kept.at(-1), c)
  await call('prepare', { sid: c, action: 'again' }, next)
  assert.equal(state(c)?.state, 'running')
  assert.equal(next.line(c, 'setup'), 'npm ci')
})
