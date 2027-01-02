/** What an AI that keeps nothing of its own is told about the conversation so far. */
const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')
const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
const { runner } = require('../dist/main/sessions/runner') as typeof import('../main/sessions/runner')
type Options = import('../shared/model').AgentOptions

function talk(t: import('node:test').TestContext, answer: (options: Options, n: number) => void) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'recall-')))
  const s = open(path.join(home, 'studio.db'))
  const sid = Number(s.project(home))
  s.run("update threads set provider='Ollama',model='m' where id=?", sid)
  const told: string[] = []
  const r = runner(s, () => undefined, {
    execute: async (options) => {
      told.push(options.context)
      answer(options, told.length)
      return {}
    }
  })
  t.after(() => {
    s.db.close()
    fs.rmSync(home, { recursive: true, force: true })
  })
  return async (body: string) => {
    r.enqueue(sid, body)
    while (s.get("select 1 from tasks where state in ('queued','running')"))
      await new Promise((ok) => setTimeout(ok, 5))
    return told.at(-1)!
  }
}
const step = (n: number, output = 'Kept.') =>
  JSON.stringify({ id: 'step' + n, name: 'mcp__shikaki__remember', status: 'completed', output })

test('steps do not push out what the person said', async (t) => {
  const say = talk(t, ({ emit }, n) => {
    for (let i = 0; i < 40; i++) {
      // With a word before every step, as many do it.
      emit(`Round ${n}, part ${i}. `)
      emit(step(i), 'tool')
    }
    emit('Done with ' + n)
  })
  await say('Rounding begins at the half')
  const first = await say('And now?')
  assert.match(first, /^user: Rounding begins at the half\n/)
  assert.match(first, /tool: .*Kept\./)
  assert.match(first, /assistant: Done with 1\n$/)
  assert.ok(first.indexOf('part 3.') < first.indexOf('part 30.'))
})
test('it goes back sixteen turns of speech, and not without end', async (t) => {
  const say = talk(t, ({ emit, body }) => {
    emit(step(1, 'x'.repeat(50_000)), 'tool')
    emit('Heard ' + body)
  })
  let context = ''
  for (let i = 1; i <= 12; i++) context = await say('Word ' + i + '.')
  // The last eight, each with its answer.
  assert.deepEqual(
    [...context.matchAll(/^user: Word (\d+)/gm)].map((x) => Number(x[1])),
    [4, 5, 6, 7, 8, 9, 10, 11]
  )
  assert.ok(context.length < 40_000, String(context.length))
})
test('a flood of words leaves the last request standing', async (t) => {
  const say = talk(t, ({ emit }) => {
    for (let i = 0; i < 60; i++) {
      emit(('Part ' + i + ' ').padEnd(7000, '.'))
      emit(step(i), 'tool')
    }
  })
  await say('What the person wants')
  const context = await say('Go on')
  assert.match(context, /^user: What the person wants\n/)
  assert.match(context, /Part 59 /)
  assert.ok(context.length < 160_000, String(context.length))
})
