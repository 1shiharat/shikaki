const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')
const { randomUUID } = require('node:crypto') as typeof import('node:crypto')
const { runner } = require('../dist/main/sessions/runner.js') as typeof import('../main/sessions/runner')
const { open } = require('../dist/main/storage/store.js') as typeof import('../main/storage/store')
const { desk, nothing } = require('../dist/main/network/desk.js') as typeof import('../main/network/desk')
type News = import('../shared/phone').PhoneNews
type Options = import('../shared/model').AgentOptions

const until = async (ready: () => boolean) => {
  const end = Date.now() + 5000
  while (!ready() && Date.now() < end) await new Promise((r) => setTimeout(r, 5))
  assert.ok(ready())
}
function setup(
  t: import('node:test').TestContext,
  execute: (o: Options) => Promise<object> = async () => ({})
) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'desk-')))
  const s = open(':memory:')
  const sid = s.project(root)
  const strange = new Set<string>()
  let d: ReturnType<typeof desk> | undefined
  const told: unknown[] = []
  const r = runner(
    s,
    (...x) => {
      told.push(x)
      d?.changed()
    },
    { execute }
  )
  d = desk({
    s,
    r,
    events: (kind, value) => {
      told.push([kind, value])
      d?.changed()
    },
    bots: () => [],
    handoffs: () => [],
    providers: () => ['local', 'claude'],
    trusted: (x) => !strange.has(x)
  })
  t.after(() => {
    s.db.close()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const phone = () => {
    const has = nothing()
    const act = (action: string, body: object = {}, signal = new AbortController().signal) =>
      d.act(has, action, body, signal)
    return { act, sync: (body: object) => act('sync', { at: 0, ...body }) as Promise<News> }
  }
  return { s, r, sid, root, strange, told, d, ...phone(), phone }
}
const full = (news: News) => (news.messages ?? []).filter((m) => typeof m === 'object')

test('a phone gets everything once and only what is new afterwards', async (t) => {
  const { s, sid, sync, d, phone } = setup(t)
  s.add(sid, 'user', 'Look at this')
  s.add(sid, 'tool', JSON.stringify({ name: 'Bash', output: 'x'.repeat(50000) }))
  const first = await sync({ sid })
  assert.equal(first.list?.talks[0].id, sid)
  assert.equal(first.chat?.sid, sid)
  const [asked, step] = full(first)
  assert.equal(asked.body, 'Look at this')
  assert.ok(step.body.length < 5000 && JSON.parse(step.body).name === 'Bash')
  // Nothing new answers only when something happens.
  const waits = sync({ at: first.at, sid })
  s.add(sid, 'assistant', 'Done', 'local')
  d.changed()
  const next = await waits
  assert.equal(next.chat, undefined)
  assert.deepEqual(next.messages?.slice(0, 2), [asked.id, step.id])
  assert.equal(full(next)[0].body, 'Done')
  // An answer that got lost, and another tab with the same key, begin anew.
  assert.equal(full(await sync({ at: first.at, sid })).length, 3)
  const other = phone()
  const list = await other.sync({})
  assert.equal(list.messages, undefined)
  assert.equal(full(await other.sync({ at: list.at, sid })).length, 3)
})
test('a wait ends with the phone, and looking at a conversation reads it', async (t) => {
  const { s, sid, act, sync, told } = setup(t)
  s.run('update threads set unread=1 where id=?', sid)
  assert.equal((await sync({})).list?.talks[0].unread, 1)
  const { at } = await sync({ sid })
  assert.equal(s.thread(sid).unread, 0)
  assert.ok(told.some((x) => Array.isArray(x) && x[0] === 'refresh' && x[1] === sid))
  await new Promise((r) => setTimeout(r, 200))
  const settled = await sync({ at, sid })
  const leave = new AbortController()
  const waits = act('sync', { at: settled.at, sid }, leave.signal)
  leave.abort()
  await assert.rejects(waits, { name: 'AbortError' })
})
test('sending twice begins once, and what waits can be taken back or go on', async (t) => {
  const seen: string[] = []
  const { s, r, sid, act, sync } = setup(t, async ({ body, signal }) => {
    seen.push(body)
    await new Promise<void>((ok) => signal.addEventListener('abort', () => ok(), { once: true }))
    signal.throwIfAborted()
    return {}
  })
  const key = randomUUID()
  await act('send', { sid, body: 'one', key })
  await act('send', { sid, body: 'one', key })
  await until(() => seen.length === 1)
  await act('send', { sid, body: 'two', key: randomUUID() })
  await act('send', { sid, body: 'three', key: randomUUID() })
  const { queue, busy } = (await sync({ sid })).chat!
  assert.deepEqual(
    queue.map((q) => q.body),
    ['two', 'three']
  )
  assert.ok(busy)
  await act('cancel', { sid, id: queue[0].id })
  await act('stop', { sid })
  await until(() => !r.active.size)
  const held = (await sync({ sid })).chat!.queue
  assert.deepEqual(
    held.map((q) => [q.body, q.held]),
    [['three', true]]
  )
  await act('resume', { sid })
  await until(() => seen.length === 2)
  assert.equal(seen[1], 'three')
  for (let i = 0; i < 10; i++) await act('send', { sid, body: 'more ' + i, key: randomUUID() })
  await assert.rejects(act('send', { sid, body: 'too much', key: randomUUID() }), { code: 'full' })
  s.run("delete from tasks where state='queued'")
  await act('stop', { sid })
  await until(() => !r.active.size)
})
test('a phone answers what was asked, with what was offered', async (t) => {
  const answers: unknown[] = []
  const { r, sid, act, sync } = setup(t, async ({ ask }) => {
    answers.push(await ask('permission', { command: 'git status' }, ['allow', 'allowInChat']))
    answers.push(await ask('question', { questions: [] }))
    return {}
  })
  await act('send', { sid, body: 'go', key: randomUUID() })
  await until(() => r.questions.has(sid))
  const { question } = (await sync({ sid })).chat!
  assert.deepEqual(question?.options, ['allow', 'allowInChat'])
  const id = question!.id
  await assert.rejects(act('answer', { sid, id, value: 2 }), { code: 'invalid' })
  await assert.rejects(act('answer', { sid, id, value: 'allow' }), { code: 'invalid' })
  await assert.rejects(act('answer', { sid, id: randomUUID(), value: 0 }), { code: 'gone' })
  await act('answer', { sid, id, value: 1 })
  await until(() => r.questions.get(sid)?.kind === 'question')
  await assert.rejects(act('answer', { sid, id, value: 0 }), { code: 'gone' })
  const next = r.questions.get(sid).id
  await assert.rejects(act('answer', { sid, id: next, value: 0 }), { code: 'invalid' })
  await act('answer', { sid, id: next, value: '{"0":"yes"}' })
  await until(() => !r.active.size)
  assert.deepEqual(answers, [1, '{"0":"yes"}'])
})
test('it begins in trusted folders without moving the window, and can do nothing else', async (t) => {
  const { s, r, sid, root, strange, act, sync } = setup(t)
  s.run("update threads set provider='claude' where id=?", sid)
  s.set('active', sid)
  const { project } = s.get<{ project: number }>('select project from threads where id=?', sid)
  const key = randomUUID()
  const made = await act('create', { project, body: 'Begin', key })
  assert.equal(await act('create', { project, body: 'Begin', key }), made)
  assert.notEqual(made, sid)
  assert.equal(s.read('active', 0), sid)
  assert.equal(s.thread(Number(made)).provider, 'claude')
  await until(() => !r.active.size)
  assert.equal(s.history(Number(made))[0].body, 'Begin')
  strange.add(root)
  await assert.rejects(act('create', { project, body: 'Begin', key: randomUUID() }), { code: 'trust' })
  await assert.rejects(act('send', { sid, body: 'Go on', key: randomUUID() }), { code: 'trust' })
  assert.equal((await sync({ sid })).chat?.trusted, false)
  for (const action of ['access', 'trustFolder', 'state', 'organize', 'toString'])
    await assert.rejects(act(action, { sid, access: 'full' }), { code: 'invalid' })
  await assert.rejects(act('send', { sid, body: 'Go', key: randomUUID(), files: ['x'] }), { code: 'invalid' })
  // What was put away and the rooms are not there for a phone.
  s.run('update threads set archived=1 where id=?', sid)
  assert.equal((await sync({ sid })).chat, null)
  await assert.rejects(act('history', { sid, before: 9 }), { code: 'gone' })
  s.run("update threads set archived=0,origin='room' where id=?", sid)
  assert.equal((await sync({ sid })).chat, null)
  await assert.rejects(act('send', { sid, body: 'Hello', key: randomUUID() }), { code: 'gone' })
  assert.ok(!(await sync({})).list?.talks.some((x) => x.id === sid))
})
