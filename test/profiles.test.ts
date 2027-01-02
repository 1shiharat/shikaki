const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict')
const { commands, acp, tui } = require('../dist/shared/catalog.js'),
  { agent, terminal } = require('../dist/main/agents/agents.js')
const { program } = require('./fixtures.ts') as { program: (file: string, text: string) => string }
const fs = require('node:fs'),
  path = require('node:path')
test('all catalog launches with temporary process doubles', async () => {
  const tmp = fs.mkdtempSync(path.join((require('node:os') as typeof import('node:os')).tmpdir(), 'cli-')),
    old = process.env.PATH
  try {
    process.env.PATH = tmp + path.delimiter + old
    for (const [provider, spec] of Object.entries(commands as Record<string, string>)) {
      const [cmd, ...args] = spec.split(' '),
        exe = path.join(tmp, cmd)
      const mock = acp[provider]
        ? require('esbuild').transformSync(fs.readFileSync('test/rpc.ts', 'utf8'), { loader: 'ts' }).code
        : provider === 'codex'
          ? 'console.log(JSON.stringify({type:"item.completed",item:{type:"agent_message",text:"receipt"}}))'
          : provider === 'claude'
            ? 'console.log(JSON.stringify({type:"assistant",message:{content:[{type:"text",text:"receipt"}]}}))'
            : 'console.log("receipt")'
      program(
        exe,
        '#!/usr/bin/env node\n' +
          'require("node:fs").writeFileSync("argv.json",JSON.stringify(process.argv.slice(2)));' +
          mock
      )
      if (tui[provider]) {
        // On Windows a wrapper of npm is looked into, so that Node starts at once.
        assert.deepEqual(terminal(provider).slice(process.platform === 'win32' ? 1 : 0), [exe, ...args])
        const [file, ...argv] = terminal(provider)
        const call = require('node:util').promisify(require('node:child_process').execFile)
        const { stdout } = await call(file, argv, { cwd: tmp, timeout: 3000 })
        assert.match(stdout, /receipt/)
        continue
      }
      let output = ''
      await agent({
        thread: { provider, root: tmp },
        context: '',
        writable: true,
        scheduled: ['codex', 'claude'].includes(provider),
        signal: new AbortController().signal,
        body: 'hello',
        emit: (x: string) => (output += x)
      })
      assert.match(output, /receipt/, provider)
      const flags = JSON.parse(fs.readFileSync(path.join(tmp, 'argv.json'), 'utf8'))
      for (const arg of provider === 'codex'
        ? ['--sandbox', 'read-only', 'approval_policy="never"']
        : provider === 'claude'
          ? ['--restricted', '--strict-mcp-config', 'plan', 'Read,Glob,Grep']
          : [])
        assert.ok(flags.includes(arg), arg)
    }
  } finally {
    process.env.PATH = old
    fs.rmSync(tmp, { recursive: true, force: true })
  }
})
test('sessions run concurrently, queue persists and abort releases the next prompt', async () => {
  const s = require('../dist/main/storage/store.js').open(':memory:'),
    one = s.project(process.cwd()),
    two = s.create(1)
  const seen: string[] = [],
    active = new Set()
  const r = require('../dist/main/sessions/runner.js').runner(s, () => {}, {
    execute: async ({
      body,
      signal,
      thread,
      emit
    }: {
      body: string
      signal: AbortSignal
      thread: { id: number }
      emit: (message: string) => void
    }) => {
      assert.ok(!active.has(thread.id))
      active.add(thread.id)
      try {
        if (body === 'wait') await new Promise<void>((ok) => signal.addEventListener('abort', () => ok()))
        emit('ok')
        seen.push(body)
        return {}
      } finally {
        active.delete(thread.id)
      }
    }
  })
  r.enqueue(one, 'wait')
  r.enqueue(one, 'resume')
  r.enqueue(two, 'parallel')
  assert.equal(r.active.size, 2)
  assert.equal(s.get("select count(*) n from tasks where state='queued'").n, 1)
  // The folder is remembered before a run, so the first prompt reaches the AI a moment later.
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 200 && !done(); i++) await new Promise((ok) => setTimeout(ok, 10))
    assert.ok(done())
  }
  await until(() => active.has(one))
  r.active.get(one).abort()
  await until(() => r.active.size === 0)
  assert.deepEqual(seen, ['parallel', 'wait', 'resume'])
  assert.equal(r.active.size, 0)
  assert.ok(s.history(one).some((x: Record<string, unknown>) => x.role === 'interrupted'))
  // Stopping before the AI was reached never reaches it, and still lets the next prompt go.
  r.enqueue(two, 'never')
  r.active.get(two).abort()
  r.enqueue(two, 'after')
  await until(() => seen.includes('after') && r.active.size === 0)
  assert.ok(!seen.includes('never'))
})
