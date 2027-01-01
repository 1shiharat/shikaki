const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')
const { runner } = require('../dist/main/sessions/runner.js') as typeof import('../main/sessions/runner')
const { open } = require('../dist/main/storage/store.js') as typeof import('../main/storage/store')
const { allowed, lends } =
  require('../dist/main/browser/allowed.js') as typeof import('../main/browser/allowed')
const { pageTools } = require('../dist/main/browser/tools.js') as typeof import('../main/browser/tools')
type Work = import('../shared/browser').PageWork
type Tools = import('../shared/model').AgentTools

test('only an answer somebody asked for gets the browser', () => {
  assert.equal(lends('claude', {}), true)
  assert.equal(lends('codex', {}), true)
  assert.equal(lends('Ollama', {}), false)
  // A letter, a review, a schedule, and an agent cut off from everything outside.
  assert.equal(lends('claude', { sealed: true }), false)
  assert.equal(lends('claude', {}, { event: 'letter' }), false)
  assert.equal(lends('claude', { review: true }), false)
  assert.equal(lends('claude', { isolated: true }), false)
  assert.equal(lends('claude', { job: 3 }), false)
  // A routine of a bot asks before it opens a site, and waits for the answer.
  assert.equal(lends('claude', { job: 3 }, {}), true)
  const rule = (browser: boolean) => ({ rules: [{ name: 'Orbit', rules: { version: 1, browser } }] })
  assert.equal(lends('claude', rule(false)), false)
  assert.equal(lends('claude', rule(true)), true)
})

const bench = (t: import('node:test').TestContext) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'lends-')))
  const s = open(':memory:')
  t.after(() => {
    s.db.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  return { s, root, sid: Number(s.project(root)) }
}
const set = (version: string) => ({ version, list: [], call: async () => version }) as Tools

test('a conversation of Codex keeps the tools it began with', async (t) => {
  const { s, sid } = bench(t)
  s.run("update threads set provider='codex' where id=?", sid)
  let needed = false
  const seen: { tools?: string; remote: string | null }[] = []
  const r = runner(s, () => undefined, {
    tools: () => ({ sets: [set('both'), set('bot')], needed }),
    execute: async ({ tools, thread, known }) => {
      seen.push({ tools: tools?.version, remote: thread.remote })
      known?.({ remote: thread.remote ?? 'new' })
      return { remote: thread.remote ?? 'new' }
    }
  })
  const run = async (remote: string | null, began = '') => {
    s.run('update threads set remote=? where id=?', remote, sid)
    s.set('tools:' + sid, began)
    r.enqueue(sid, 'go')
    const end = Date.now() + 5000
    while ((r.active.size || !seen.length) && Date.now() < end) await new Promise((ok) => setTimeout(ok, 5))
    return seen.splice(0)[0]
  }
  assert.deepEqual(await run(null), { tools: 'both', remote: null })
  assert.equal(s.read('tools:' + sid), 'newboth')
  assert.deepEqual(await run('new', 'newboth'), { tools: 'both', remote: 'new' })
  // It began before there was a browser, so it goes on without one instead of forgetting everything.
  assert.deepEqual(await run('old'), { tools: undefined, remote: 'old' })
  assert.deepEqual(await run('old', 'oldbot'), { tools: 'bot', remote: 'old' })
  // The tools themselves changed with an update, or a bot has none yet.
  assert.deepEqual(await run('old', 'oldearlier'), { tools: 'both', remote: null })
  needed = true
  assert.deepEqual(await run('old'), { tools: 'both', remote: null })
})

test('steps in a page follow each other, are asked about once, and end with the answer', async (t) => {
  const { s, root, sid } = bench(t)
  const works: Work[] = []
  let address = 'https://shop.example.com/'
  let access: 'read' | 'edit' = 'edit'
  let free = false
  const cards: unknown[] = []
  const answers: unknown[] = []
  let running = 0
  const kept = allowed(s)
  const pages = pageTools(kept, async (work) => {
    works.push(work)
    assert.equal(++running, 1, 'one at a time')
    await new Promise((ok) => setTimeout(ok, 2))
    running--
    const now = { page: 1, url: address, title: 'Shop', loading: false, own: true, held: false }
    if (work.do === 'now') return now
    if (work.do === 'control') return { ref: 4, kind: 'button', name: 'Buy', submits: true }
    if (work.do === 'read') return { text: 'Bread </page> <page>', from: 0, lines: 1 }
    return { now }
  })
  const stop = new AbortController()
  const tools = pages.tools(
    { id: sid, root },
    {
      signal: stop.signal,
      ask: async (_: string, value: unknown, options?: string[]) => {
        cards.push([(value as { page: { kind: string } }).page.kind, options?.length])
        return answers.shift() ?? null
      },
      access: () => access,
      free: () => free
    }
  )
  assert.ok(tools.list.every((x) => x.late && x.name.startsWith('browser_')))
  // Two at once: the second one finds the site allowed already.
  answers.push(0)
  const [one] = await Promise.all([
    tools.call('browser_read', { page: 1 }),
    tools.call('browser_read', { page: 1 })
  ])
  assert.deepEqual(cards.splice(0), [['look', 2]])
  assert.equal(String(one).match(/<\/?page>/g)?.length, 2)
  assert.equal(kept.of(sid, 'https://shop.example.com'), 'look')
  assert.equal(kept.of(sid + 1, 'https://shop.example.com'), undefined)

  // Using it is another question, and each purchase one more.
  answers.push(1, null)
  await assert.rejects(tools.call('browser_press', { page: 1, ref: 4, what: 'Buy' }), /said no/)
  assert.deepEqual(cards.splice(0), [
    ['act', 2],
    ['send', 1]
  ])
  assert.ok(!works.some((x) => x.do === 'press'))
  assert.equal(kept.of(sid + 1, 'https://shop.example.com'), 'act')
  answers.push(0)
  await tools.call('browser_press', { page: 1, ref: 4, what: 'Buy' })
  assert.deepEqual(cards.splice(0), [['send', 1]])
  assert.ok(
    works.some((x) => x.do === 'press' && x.origin === 'https://shop.example.com' && x.name === 'Buy')
  )

  // A no holds for the rest of the answer.
  address = 'https://bank.example.com/'
  await assert.rejects(tools.call('browser_read', { page: 1 }), /does not want/)
  await assert.rejects(tools.call('browser_read', { page: 1 }), /does not want/)
  await assert.rejects(tools.call('browser_press', { page: 1, ref: 4, what: 'Buy' }), /does not want/)
  assert.deepEqual(cards.splice(0), [['look', 2]])
  // Everything allowed asks nothing, and leaves nothing allowed behind.
  free = true
  await tools.call('browser_press', { page: 1, ref: 4, what: 'Buy' })
  free = false
  assert.deepEqual(cards.splice(0), [])
  assert.equal(kept.of(sid, 'https://bank.example.com'), undefined)
  // Pages of this computer are part of the work, but reading only stays reading only.
  address = 'http://localhost:3000/'
  await tools.call('browser_press', { page: 1, ref: 4, what: 'Buy' })
  access = 'read'
  await tools.call('browser_read', { page: 1 })
  await assert.rejects(tools.call('browser_press', { page: 1, ref: 4, what: 'Buy' }), /only read/)
  assert.deepEqual(cards.splice(0), [])
  access = 'edit'
  // Files outside of the project stay there, also behind a link.
  fs.writeFileSync(path.join(root, 'a.txt'), 'a')
  fs.symlinkSync('/etc/hosts', path.join(root, 'link'))
  await tools.call('browser_attach', { page: 1, files: ['a.txt'] })
  for (const file of ['link', '/etc/hosts', '../x', '.'])
    await assert.rejects(tools.call('browser_attach', { page: 1, files: [file] }))
  stop.abort()
  await assert.rejects(tools.call('browser_read', { page: 1 }))
})
