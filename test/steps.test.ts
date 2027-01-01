const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict')
import type { ChatMessage } from '../shared/model'
type StepsModule = typeof import('../renderer/conversation/steps')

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

let cached: Promise<StepsModule> | undefined
const steps = () => (cached ??= load('renderer/conversation/steps.ts') as Promise<StepsModule>)

let nextId = 1
const msg = (role: string, body: string | Record<string, unknown>, created = 1767225600000): ChatMessage => ({
  id: nextId++,
  sid: 1,
  role,
  body: typeof body === 'string' ? body : JSON.stringify(body),
  provider: 'codex',
  created,
  usage: null
})

test('decode parses codex items, merged claude tool cards, and invalid JSON safely', async () => {
  const s = await steps()

  const cmd = msg('tool', {
    id: 'item_1',
    type: 'command_execution',
    command: '/bin/zsh -lc "npm test"',
    aggregated_output: 'ok\n',
    status: 'completed',
    duration_ms: 420
  })
  const cmdCard = s.decode(cmd)
  assert.equal(cmdCard.type, 'command_execution')
  assert.equal(cmdCard.command, '/bin/zsh -lc "npm test"')
  assert.equal(cmdCard.aggregated_output, 'ok\n')
  assert.equal(cmdCard.duration, 420)
  // Cached by message object reference.
  assert.equal(s.decode(cmd), cmdCard)

  const collab = msg('tool', {
    id: 'item_2',
    type: 'collab_tool_call',
    tool: 'spawn_agent',
    prompt: 'Review changes',
    status: 'running',
    agents_states: {
      a1: { status: 'completed', message: 'Looks good' },
      a2: { status: 123, message: null },
      a3: null
    }
  })
  const collabCard = s.decode(collab)
  assert.equal(collabCard.name, 'spawn_agent')
  assert.equal(collabCard.prompt, 'Review changes')
  assert.deepEqual(collabCard.agents, [
    { id: 'a1', state: 'completed', message: 'Looks good' },
    { id: 'a2', state: 'unknown', message: '' },
    { id: 'a3', state: 'unknown', message: '' }
  ])

  const plan = msg('plan', {
    type: 'todo_list',
    items: [{ text: 'First', completed: true }, null, { step: 'Second', completed: false }]
  })
  assert.equal(s.decode(plan).items?.length, 2)

  const fileChange = msg('diff', {
    type: 'file_change',
    changes: [{ kind: 'update', path: 'src/a.ts' }, undefined, { kind: 'add', path: 'src/b.ts' }]
  })
  assert.deepEqual(s.decode(fileChange).changes, [
    { kind: 'update', path: 'src/a.ts' },
    { kind: 'add', path: 'src/b.ts' }
  ])

  // Merged Claude tool_use + tool_result card.
  const claude = msg('tool', {
    id: 'toolu_1',
    type: 'tool_use',
    name: 'Edit',
    input: { file_path: '/x/app/src/index.ts', old_string: 'a', new_string: 'b' },
    output: 'Updated file',
    status: 'completed',
    duration: 85
  })
  const claudeCard = s.decode(claude)
  assert.equal(claudeCard.name, 'Edit')
  assert.equal(claudeCard.output, 'Updated file')
  assert.equal(claudeCard.duration, 85)
  assert.deepEqual(claudeCard.input, {
    file_path: '/x/app/src/index.ts',
    old_string: 'a',
    new_string: 'b'
  })

  // Fallback name from title and JSON stringification of non-string label fields.
  const titled = msg('tool', { title: 'CustomTool', output: { ok: true } })
  assert.equal(s.decode(titled).name, 'CustomTool')
  assert.equal(s.decode(titled).output, '{"ok":true}')

  // Invalid and non-object JSON return empty cards.
  for (const raw of ['', '{broken', 'null', '42', '"plain"', 'true']) {
    assert.deepEqual(s.decode(msg('tool', raw)), {})
  }
})

test('describe strips shell wrappers, relativizes paths with POSIX and Windows roots, and maps kinds', async () => {
  const s = await steps()

  assert.deepEqual(s.describe({ command: '/bin/zsh -lc "git status"' }), {
    kind: 'command',
    text: 'git status'
  })
  assert.deepEqual(s.describe({ command: "/bin/bash -c 'ls -la /x/app/src'" }, '/x/app'), {
    kind: 'command',
    text: 'ls -la src'
  })
  assert.deepEqual(s.describe({ command: 'sh -c "echo line1\necho line2"' }), {
    kind: 'command',
    text: 'echo line1'
  })
  assert.deepEqual(
    s.describe({ name: 'Bash', input: { command: '/usr/bin/dash -lc "cat /x/app/a.ts"' } }, '/x/app/'),
    {
      kind: 'command',
      text: 'cat a.ts'
    }
  )

  // Relative paths with POSIX root and Windows separators.
  assert.deepEqual(s.describe({ name: 'Read', input: { file_path: '/x/app/src/main.ts' } }, '/x/app'), {
    kind: 'read',
    text: 'src/main.ts'
  })
  assert.deepEqual(
    s.describe({ name: 'Edit', input: { file_path: 'C:\\work\\app\\src\\main.ts' } }, 'C:\\work\\app\\'),
    { kind: 'edit', text: 'src\\main.ts' }
  )
  // Sibling path sharing prefix is not stripped.
  assert.deepEqual(s.describe({ name: 'Read', input: { file_path: '/x/app-two/src/main.ts' } }, '/x/app'), {
    kind: 'read',
    text: '/x/app-two/src/main.ts'
  })

  // Kinds and prototype-safe lookup.
  assert.deepEqual(s.describe({ name: 'Grep', input: { pattern: 'needle' } }), {
    kind: 'search',
    text: 'needle'
  })
  assert.deepEqual(s.describe({ name: 'WebFetch', input: { url: 'https://example.org' } }), {
    kind: 'web',
    text: 'https://example.org'
  })
  assert.deepEqual(s.describe({ name: 'toString', title: 'Custom detail' }), {
    kind: 'tool',
    text: 'Custom detail'
  })
  assert.deepEqual(s.describe({ name: 'constructor', title: 'constructor' }), {
    kind: 'tool',
    text: ''
  })
})

test('isAgent, isRunning, isFailed, and outputOf classify cards accurately', async () => {
  const s = await steps()

  assert.equal(s.isAgent({ type: 'collab_tool_call' }), true)
  assert.equal(s.isAgent({ kind: 'agent' }), true)
  assert.equal(s.isAgent({ kind: 'subagent' }), true)
  assert.equal(s.isAgent({ name: 'Task' }), true)
  assert.equal(s.isAgent({ name: 'Agent' }), true)
  assert.equal(s.isAgent({ name: 'spawn_agent' }), true)
  assert.equal(s.isAgent({ name: 'Bash', type: 'command_execution' }), false)
  assert.equal(s.isAgent({}), false)

  assert.equal(s.isRunning({ status: 'running' }), true)
  assert.equal(s.isRunning({ status: 'in_progress' }), true)
  assert.equal(s.isRunning({ status: 'completed' }), false)

  assert.equal(s.isFailed({ status: 'failed' }), true)
  assert.equal(s.isFailed({ status: 'error' }), true)
  assert.equal(s.isFailed({ status: 'cancelled' }), true)
  assert.equal(s.isFailed({ status: 'completed' }), false)

  assert.equal(s.outputOf({ aggregated_output: 'agg', output: 'out' }, 'raw'), 'agg')
  assert.equal(s.outputOf({ output: 'out', input: { a: 1 } }, 'raw'), 'out')
  assert.equal(s.outputOf({ input: { a: 1 } }, 'raw'), '{\n  "a": 1\n}')
  assert.equal(s.outputOf({ status: 'completed' }, 'raw'), '')
  assert.equal(s.outputOf({}, 'raw'), 'raw')
})

test('editedFiles enforces root boundaries, excludes sibling/outside/failed edits, and orders after latest user', async () => {
  const s = await steps()

  const messages: ChatMessage[] = [
    msg('user', 'first prompt'),
    msg('tool', { name: 'Edit', input: { file_path: '/x/app/before.ts' }, status: 'completed' }),
    msg('user', 'second prompt'),
    msg('tool', { name: 'Edit', input: { file_path: '/x/app/src/a.ts' }, status: 'completed' }),
    msg('tool', { name: 'Write', input: { path: '/x/app/src/b.ts' }, status: 'completed' }),
    // Sibling folder sharing the same prefix must NOT be treated as inside /x/app.
    msg('tool', { name: 'Edit', input: { file_path: '/x/app-two/leak.ts' }, status: 'completed' }),
    msg('diff', { path: '/x/app-two/other.ts', changes: [{ path: '/x/app-two/c.ts' }] }),
    // Exact root path itself and outside absolute paths are excluded.
    msg('tool', { name: 'Edit', input: { file_path: '/x/app' }, status: 'completed' }),
    msg('tool', { name: 'Edit', input: { file_path: '/etc/hosts' }, status: 'completed' }),
    msg('tool', { name: 'Edit', input: { file_path: 'D:\\outside\\f.ts' }, status: 'completed' }),
    // Failed, errored, cancelled, and non-edit tools are excluded.
    msg('tool', { name: 'Edit', input: { file_path: '/x/app/fail1.ts' }, status: 'failed' }),
    msg('tool', { name: 'Write', input: { file_path: '/x/app/fail2.ts' }, status: 'error' }),
    msg('tool', { name: 'MultiEdit', input: { file_path: '/x/app/fail3.ts' }, status: 'cancelled' }),
    msg('tool', { name: 'Read', input: { file_path: '/x/app/readOnly.ts' }, status: 'completed' }),
    // Diff changes and re-edit of a.ts moves it to the end without duplicates.
    msg('diff', {
      changes: [{ path: '/x/app/src/c.ts' }, { path: 'src/d.ts' }]
    }),
    msg('tool', { name: 'NotebookEdit', input: { notebook_path: '/x/app/src/a.ts' }, status: 'completed' })
  ]

  assert.deepEqual(s.editedFiles(messages, '/x/app'), ['src/b.ts', 'src/c.ts', 'src/d.ts', 'src/a.ts'])
  assert.deepEqual(s.editedFiles(messages, '/x/app/'), ['src/b.ts', 'src/c.ts', 'src/d.ts', 'src/a.ts'])

  // Windows root prefix and sibling exclusion.
  const winMessages: ChatMessage[] = [
    msg('tool', { name: 'Edit', input: { file_path: 'C:\\x\\app\\src\\one.ts' }, status: 'completed' }),
    msg('tool', { name: 'Edit', input: { file_path: 'C:\\x\\app-two\\bad.ts' }, status: 'completed' }),
    msg('tool', { name: 'Edit', input: { file_path: 'C:\\other\\bad.ts' }, status: 'completed' })
  ]
  assert.deepEqual(s.editedFiles(winMessages, 'C:\\x\\app'), ['src\\one.ts'])

  // Empty root still excludes absolute paths.
  assert.deepEqual(
    s.editedFiles(
      [
        msg('tool', { name: 'Edit', input: { file_path: '/etc/hosts' }, status: 'completed' }),
        msg('tool', { name: 'Edit', input: { file_path: 'rel.ts' }, status: 'completed' })
      ],
      ''
    ),
    ['rel.ts']
  )
})

test('currentStep inspects latest meaningful message after user turn', async () => {
  const s = await steps()

  assert.equal(s.currentStep([]), undefined)
  assert.equal(s.currentStep([msg('user', 'hi')]), undefined)
  assert.deepEqual(s.currentStep([msg('user', 'hi'), msg('assistant', 'working')]), {
    kind: 'writing',
    text: ''
  })
  assert.deepEqual(
    s.currentStep([
      msg('user', 'hi'),
      msg('tool', { name: 'Read', input: { file_path: 'a.ts' } }),
      msg('diff', { path: 'a.ts' })
    ]),
    { kind: 'read', text: 'a.ts' }
  )
  assert.equal(
    s.currentStep([msg('assistant', 'old'), msg('user', 'next'), msg('plan', { items: [] })]),
    undefined
  )
})

test('arrange adds day dividers, joins consecutive tool steps, and keeps agent runs separate', async () => {
  const s = await steps()
  const day1 = new Date(2026, 4, 10, 9, 0, 0).getTime()
  const day1Later = new Date(2026, 4, 10, 10, 0, 0).getTime()
  const day2 = new Date(2026, 4, 11, 9, 0, 0).getTime()

  const mUser = msg('user', 'do work', day1)
  const mTool1 = msg('tool', { name: 'Read', input: { file_path: 'a.ts' } }, day1)
  const mTool2 = msg('tool', { name: 'Edit', input: { file_path: 'a.ts' } }, day1Later)
  const mAgent = msg('tool', { type: 'collab_tool_call', tool: 'spawn_agent', prompt: 'sub' }, day1Later)
  const mTool3 = msg('tool', { name: 'Bash', command: 'npm test' }, day1Later)
  const mTool4 = msg('tool', { name: 'Read', input: { file_path: 'b.ts' } }, day2)
  const mReply = msg('assistant', 'done', day2)

  const blocks = s.arrange([mUser, mTool1, mTool2, mAgent, mTool3, mTool4, mReply])
  assert.deepEqual(
    blocks.map((b) =>
      b.type === 'steps'
        ? { type: b.type, ids: b.items.map((x) => x.id) }
        : b.type === 'message'
          ? { type: b.type, id: b.message.id, role: b.message.role }
          : { type: b.type, time: b.time }
    ),
    [
      { type: 'day', time: day1 },
      { type: 'message', id: mUser.id, role: 'user' },
      { type: 'steps', ids: [mTool1.id, mTool2.id] },
      { type: 'message', id: mAgent.id, role: 'tool' },
      { type: 'steps', ids: [mTool3.id] },
      { type: 'day', time: day2 },
      { type: 'steps', ids: [mTool4.id] },
      { type: 'message', id: mReply.id, role: 'assistant' }
    ]
  )
})

test('the time is told again after half an hour of silence, not in the middle of long work', async () => {
  const s = await steps()
  const at = (minutes: number) => new Date(2026, 4, 10, 9, minutes).getTime()
  const times = s
    .arrange([
      msg('user', 'Go', at(0)),
      msg('tool', { name: 'Bash', command: 'npm test' }, at(40)),
      msg('assistant', 'done', at(45)),
      msg('user', 'And now?', at(74)),
      msg('user', 'Still there?', at(104))
    ])
    .flatMap((b) => (b.type === 'day' ? [b.time] : []))
  assert.deepEqual(times, [at(0), at(104)])
})

test('thoughts without words disappear and repeated failures are shown once', async () => {
  const s = await steps()
  const blocks = s.arrange([
    msg('user', 'Go'),
    msg('tool', { type: 'tool_use', name: 'Read', input: { file_path: 'a.ts' }, status: 'completed' }),
    msg('tool', { type: 'thinking', thinking: '', signature: 'x' }),
    msg('tool', { id: 'item_1', type: 'tool_call', tool: 'exec' }),
    msg('tool', { type: 'thinking', thinking: 'Look at a.ts\nthen decide', signature: 'x' }),
    msg('assistant', 'Not logged in · Please run /login'),
    msg('failed', 'Not logged in · Please run /login')
  ])
  assert.deepEqual(
    blocks.filter((x) => x.type === 'message').map((x) => x.message.role),
    ['user', 'failed']
  )
  const work = blocks.find((x) => x.type === 'steps')!
  assert.deepEqual(
    work.items.map((m) => s.describe(s.decode(m))),
    [
      { kind: 'read', text: 'a.ts' },
      { kind: 'think', text: 'Look at a.ts' }
    ]
  )
})

test('failures name their cause only when the words are clear', async () => {
  const { troubleOf } = await steps()
  assert.equal(troubleOf('Error: Not logged in. Run `codex login` or set CODEX_API_KEY.'), 'login')
  assert.equal(troubleOf('Not logged in · Please run /login'), 'login')
  assert.equal(troubleOf("You've hit your weekly limit · resets 4am (Asia/Tokyo)"), 'limit')
  assert.equal(troubleOf('request failed: connect ECONNREFUSED 127.0.0.1:1'), 'network')
  assert.equal(troubleOf('spawn codex ENOENT'), 'missing')
  assert.equal(troubleOf('The tests failed in 401.ts:12'), undefined)
  assert.equal(troubleOf('TypeError: x is not a function'), undefined)
})

test('an answer that only proposes a change can be continued', async () => {
  const { wasHeldBack } = await steps()
  const ask = msg('user', 'Change it')
  assert.equal(wasHeldBack([ask, msg('assistant', 'Here it is:\n```diff\n-a\n+b\n```')]), true)
  assert.equal(
    wasHeldBack([
      ask,
      msg('tool', { type: 'tool_use', name: 'ExitPlanMode', status: 'completed' }),
      msg('assistant', 'Ready.')
    ]),
    true
  )
  assert.equal(wasHeldBack([ask, msg('assistant', 'The value is 7.')]), false)
  assert.equal(wasHeldBack([msg('assistant', 'I am in plan mode'), ask]), false)
})
