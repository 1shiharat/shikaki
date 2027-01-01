const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')
const { past, forkKey } = require('../dist/main/sessions/past') as typeof import('../main/sessions/past')
const { spoken } = require('../dist/main/agents/records') as typeof import('../main/agents/records')
const { dialogues } = require('../dist/main/agents/residents') as typeof import('../main/agents/residents')
const { runner } = require('../dist/main/sessions/runner') as typeof import('../main/sessions/runner')
const { sideWork } = require('../dist/main/sessions/beside') as typeof import('../main/sessions/beside')
const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
const { claudeDouble } = require('./claudeDouble.ts') as { claudeDouble: (dir: string) => string }
const { codexDouble } = require('./codexDouble.ts') as { codexDouble: (dir: string) => string }
const { pastRecords } = require('./pastRecords.ts') as {
  pastRecords: (
    home: string,
    folder: string
  ) => { claude: string; codex: string; files: Record<string, string>; ids: Record<string, string> }
}

/** A computer with conversations of both programs. */
function setup(t: import('node:test').TestContext) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'past-')))
  const folder = path.join(home, 'Orbit')
  fs.mkdirSync(folder)
  const records = pastRecords(home, folder)
  const before = { claude: process.env.CLAUDE_CONFIG_DIR, codex: process.env.CODEX_HOME }
  process.env.CLAUDE_CONFIG_DIR = records.claude
  process.env.CODEX_HOME = records.codex
  const s = open(':memory:')
  t.after(() => {
    s.db.close()
    for (const [key, value] of [
      ['CLAUDE_CONFIG_DIR', before.claude],
      ['CODEX_HOME', before.codex]
    ] as const)
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    fs.rmSync(home, { recursive: true, force: true })
  })
  const { pastSessions, pastTalk, takeOver } = past(s)
  const kept = () =>
    Object.values(records.files).map((x) => [fs.readFileSync(x, 'utf8'), fs.statSync(x).mtimeMs])
  return {
    ...records,
    s,
    home,
    folder,
    kept,
    list: (automated = false) => pastSessions[1]({ automated }),
    talk: async (key: string) => (await pastTalk[1]({ key })).messages.map((m) => [m.role, m.body]),
    take: (keys: string[], place?: number) => takeOver[1]({ keys, place })
  }
}

test('what programs put into the name of a person is left out', () => {
  assert.equal(spoken('Fix it <system-reminder>x</system-reminder>'), 'Fix it')
  assert.equal(spoken('<shikaki_context>\nKeep it\n</shikaki_context>\n\nFix it'), 'Fix it')
  assert.equal(spoken('<command-name>/clear</command-name>'), '/clear')
  assert.equal(spoken('<local-command-stdout>x</local-command-stdout>'), '')
  assert.equal(spoken('# AGENTS.md instructions for /x'), '')
  assert.equal(spoken('a < b and <b>bold</b>'), 'a < b and <b>bold</b>')
})

test('the conversations of both programs are found, newest first', async (t) => {
  const it = setup(t)
  const { sessions, more } = await it.list()
  assert.equal(more, false)
  assert.deepEqual(
    sessions.map((x) => [x.provider, x.title, x.branch, x.missing, x.known]),
    [
      ['claude', 'Half hours in the timesheet', 'main', false, undefined],
      ['codex', 'Export as CSV', 'export', false, undefined],
      ['claude', 'Name the colours', 'main', true, undefined],
      ['codex', 'How the queue works', 'export', false, undefined]
    ]
  )
  const all = await it.list(true)
  assert.deepEqual(
    all.sessions.filter((x) => x.automated).map((x) => x.title),
    ['Check the night build', 'Nightly report of the export']
  )
})

test('a conversation is read along the line that was kept, with its steps', async (t) => {
  const it = setup(t)
  const hours = await it.talk('claude:' + it.ids.hours)
  assert.deepEqual(
    hours.map(([role, body]) => [role, role === 'tool' ? JSON.parse(body).name : body]),
    [
      ['user', '/review hours.js'],
      ['assistant', 'It rounds down.'],
      ['user', 'Add half hours'],
      ['tool', 'Edit'],
      ['assistant', 'Half hours work now.']
    ]
  )
  const made = await it.talk('codex:' + it.ids.export)
  assert.deepEqual(
    made.map(([role]) => role),
    ['user', 'tool', 'assistant']
  )
  assert.match(made[1][1], /npm test/)
  assert.deepEqual(await it.talk('codex:' + it.ids.older), [
    ['user', 'Explain the queue'],
    ['assistant', 'It waits its turn.']
  ])
  assert.doesNotMatch(JSON.stringify([hours, made]), /unspoken|taken back/)
  await assert.rejects(it.talk('claude:' + it.ids.export), /Not found/)
})

test('a conversation is brought in once, and the records stay as they are', async (t) => {
  const it = setup(t)
  const kept = it.kept()
  const key = 'claude:' + it.ids.hours
  // Only what the list has shown can be taken.
  assert.deepEqual(await it.take([key]), { taken: [], shortened: 0, failed: 1 })
  await it.list()
  const { taken, failed } = await it.take([key, key])
  assert.equal(failed, 0)
  assert.equal(taken.length, 1)
  assert.deepEqual((await it.take([key])).taken, taken)
  const thread = it.s.thread(taken[0])
  assert.equal(thread.title, 'Half hours in the timesheet')
  assert.equal(thread.root, it.folder)
  assert.equal(thread.remote, it.ids.hours)
  assert.equal(it.s.history(taken[0]).length, 5)
  assert.equal((await it.list()).sessions.find((x) => x.key === key)?.known, taken[0])
  assert.deepEqual(it.kept(), kept)
  // It can be brought in again after it was deleted here.
  it.s.run('delete from messages where sid=?', taken[0])
  it.s.run('delete from threads where id=?', taken[0])
  assert.equal((await it.list()).sessions.find((x) => x.key === key)?.known, undefined)
})

test('without its folder it goes on in another one', async (t) => {
  const it = setup(t)
  const key = 'claude:' + it.ids.gone
  await it.list()
  assert.deepEqual(await it.take([key]), { taken: [], shortened: 0, failed: 1 })
  assert.equal(it.s.all('select id from threads').length, 0)
  const project = it.s.thread(Number(it.s.project(it.folder))).project
  const { taken } = await it.take([key], project)
  assert.equal(it.s.thread(taken[0]).root, it.folder)
  assert.equal(it.s.thread(taken[0]).remote, null)
})

test('the first request works on a copy of the record', { skip: process.platform === 'win32' }, async (t) => {
  const it = setup(t)
  const bin = path.join(it.home, 'bin')
  const files = { claude: claudeDouble(path.join(bin, 'a')), codex: codexDouble(path.join(bin, 'b')) }
  await it.list()
  const { taken } = await it.take(['claude:' + it.ids.hours, 'codex:' + it.ids.export])
  const live = dialogues({ ...sideWork(it.s, () => undefined), woke: () => undefined, room: () => undefined })
  const r = runner(it.s, () => undefined, {
    live,
    execute: (options) =>
      live.run({ ...options, env: process.env }, files[options.thread.provider as keyof typeof files])
  })
  const rest = async () => {
    for (let i = 0; i < 1000 && (r.active.size || it.s.get("select 1 from tasks where state='queued'")); i++)
      await new Promise((ok) => setTimeout(ok, 5))
  }
  const log = (dir: string) =>
    fs
      .readFileSync(path.join(bin, dir, 'log'), 'utf8')
      .trim()
      .split('\n')
      .map((x) => JSON.parse(x))
  try {
    for (const sid of taken) r.enqueue(sid, 'go on')
    await rest()
    assert.equal(it.s.thread(taken[0]).remote, 'copy-of-' + it.ids.hours)
    assert.equal(it.s.thread(taken[1]).remote, 'copy-of-' + it.ids.export)
    // From then on it is a conversation of its own.
    await live.stop()
    for (const sid of taken) r.enqueue(sid, 'and again')
    await rest()
    const started = log('a').flatMap((x) => (x.args ? [x.args.includes('--fork-session')] : []))
    assert.deepEqual(started, [true, false])
    const joined = log('b').flatMap((x) =>
      /^thread\/(fork|resume)$/.test(x.method) ? [[x.method, x.params.threadId]] : []
    )
    assert.deepEqual(joined, [
      ['thread/fork', it.ids.export],
      ['thread/resume', 'copy-of-' + it.ids.export]
    ])
    assert.equal(it.s.read(forkKey(taken[0]), ''), it.ids.hours)
    // The copies are not offered as conversations to bring in.
    assert.equal((await it.list()).sessions.length, 4)
  } finally {
    await live.stop()
  }
})
