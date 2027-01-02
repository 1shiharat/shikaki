const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const { earsDouble } = require('./earsDouble.ts') as {
  earsDouble: (dir: string) => { file: string; hear: (line: string | object) => void; told: () => string[] }
}
const { voice } = require('../dist/main/voice.js') as typeof import('../main/voice')
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
// Only a Mac has the ears, so what follows has nothing to run on elsewhere.
const onMac = { skip: process.platform !== 'darwin' && 'Talking is only on macOS' }
type Told = { sid: number; kind: string; text?: string; reason?: string }

function setting(waits = { quiet: 60000, idle: 60000 }, busy = () => false) {
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'talk-'))
  const ears = earsDouble(dir)
  const told: Told[] = []
  const one = voice({
    file: ears.file,
    events: ((_: string, data: Told) => told.push(data)) as never,
    busy,
    mac: true,
    waits
  })
  const talk = one.actions.talk[1]
  const until = async (right: (x: Told) => boolean, what: string) => {
    for (let i = 0; i < 300; i++) {
      const found = told.find(right)
      if (found) return found
      await wait(20)
    }
    throw Error(what + ' ' + JSON.stringify(told))
  }
  return { ears, told, one, talk, until }
}

test('words become one request after a pause, and thinking aloud becomes none', onMac, async () => {
  const { ears, told, one, talk, until } = setting()
  try {
    talk({ act: 'start', sid: 4, lang: 'ja' })
    assert.throws(() => talk({ act: 'start', sid: 5, lang: 'ja' }))
    assert.throws(() => one.actions.voice[1]({ lang: 'ja', stop: false }))
    await until((x) => x.kind === 'ready', 'ready')
    assert.match(one.note(4), /read aloud/)
    assert.equal(one.note(5), '')
    ears.hear('えーと')
    await until((x) => x.kind === 'draft' && x.text === '', 'filler')
    ears.hear('テストを')
    ears.hear({ text: 'テストを直して', final: true })
    ears.hear({ turn: 99 })
    ears.hear('、それから公開して。')
    const said = await until((x) => x.kind === 'said', 'said')
    assert.equal(said.text, 'テストを直して、それから公開して。')
    assert.equal(told.filter((x) => x.kind === 'said').length, 1)
    // Nothing is taken while an answer is read, and the next words begin anew.
    talk({ act: 'ears', sid: 4, ears: 'hold' })
    await wait(60)
    ears.hear('はい、終わりました。')
    await wait(900)
    assert.equal(told.filter((x) => x.kind === 'said').length, 1)
    talk({ act: 'ears', sid: 4, ears: 'on' })
    await wait(60)
    ears.hear('ありがとう。')
    await until((x) => x.kind === 'said' && x.text === 'ありがとう。', 'second')
    // Another conversation cannot end or steer this one.
    talk({ act: 'end', sid: 5 })
    assert.notEqual(one.note(4), '')
    talk({ act: 'end', sid: 4 })
    assert.equal((await until((x) => x.kind === 'ended', 'ended')).reason, 'person')
    assert.equal(one.note(4), '')
    assert.deepEqual(ears.told().slice(0, 5), ['start ja', 'next', 'next', 'hold', 'on'])
  } finally {
    one.close()
  }
})
test('it ends by itself when nobody speaks, but not while the agent works', onMac, async () => {
  let working = true
  const { one, talk, told, until } = setting({ quiet: 80, idle: 150 }, () => working)
  try {
    talk({ act: 'start', sid: 1, lang: 'en' })
    await until((x) => x.kind === 'quiet', 'quiet')
    await wait(400)
    assert.ok(!told.some((x) => x.kind === 'ended'))
    working = false
    assert.equal((await until((x) => x.kind === 'ended', 'ended')).reason, 'idle')
  } finally {
    one.close()
  }
})
test('a missing permission, a lock and broken ears each give their reason', onMac, async () => {
  for (const [act, reason] of [
    [(x: ReturnType<typeof setting>) => x.ears.hear({ error: 'denied' }), 'denied'],
    [(x: ReturnType<typeof setting>) => x.one.locked(), 'locked'],
    [(x: ReturnType<typeof setting>) => x.ears.hear({ nonsense: 1 }), 'engine']
  ] as const) {
    const all = setting()
    try {
      all.talk({ act: 'start', sid: 1, lang: 'en' })
      await all.until((x) => x.kind === 'ready', 'ready')
      act(all)
      assert.equal((await all.until((x) => x.kind === 'ended', reason)).reason, reason)
    } finally {
      all.one.close()
    }
  }
  const lost = voice({
    file: '/nowhere/ears',
    events: (() => undefined) as never,
    busy: () => false,
    mac: true
  })
  lost.actions.talk[1]({ act: 'start', sid: 1, lang: 'en' })
  await wait(100)
  assert.equal(lost.note(1), '')
})

async function screen(settings: { silent?: boolean; sends?: boolean } = {}) {
  const { build } = require('esbuild') as typeof import('esbuild')
  const made = await build({
    entryPoints: ['renderer/voice/call.ts'],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node'
  })
  const module = { exports: {} as typeof import('../renderer/voice/call') }
  new Function('module', 'exports', made.outputFiles[0].text)(module, module.exports)
  const spoken: string[] = []
  const ears: string[] = []
  const sent: string[] = []
  const kept: string[] = []
  let lines = 0
  const call = module.exports.talkCall({
    ears: (x) => ears.push(x),
    mouth: {
      speak: (text) => {
        spoken.push(text)
        lines++
      },
      stop: () => {
        lines = 0
      },
      busy: () => lines > 0
    },
    send: async (text) => {
      sent.push(text)
      return settings.sends !== false
    },
    keep: (text) => kept.push(text),
    silent: () => !!settings.silent,
    say: (what) => '<' + what + '>',
    changed: () => undefined
  })
  const quiet = () => {
    lines = 0
    call.settle()
  }
  call.start()
  call.ready()
  return { call, spoken, ears, sent, kept, quiet }
}
test('it hears, reads the answer with closed ears, and hears again', async () => {
  const { call, spoken, ears, sent, quiet } = await screen()
  assert.equal(call.state().phase, 'listening')
  call.draft('Fix the')
  assert.equal(call.state().draft, 'Fix the')
  await call.said('Fix the test.')
  assert.deepEqual(sent, ['Fix the test.'])
  assert.equal(call.state().phase, 'processing')
  // The screen may still show what was there before the request.
  call.reply({ text: '', running: false, over: false })
  assert.equal(call.state().phase, 'processing')
  call.reply({ text: 'I look. It is', running: true, over: false })
  assert.deepEqual(spoken, ['I look.'])
  assert.equal(call.state().phase, 'speaking')
  assert.deepEqual(ears, ['hold'])
  quiet()
  assert.equal(call.state().phase, 'processing')
  assert.deepEqual(ears, ['hold', 'on'])
  call.reply({ text: 'I look. It is fixed', running: false, over: true })
  assert.deepEqual(spoken, ['I look.', 'It is fixed'])
  quiet()
  assert.equal(call.state().phase, 'listening')
})
test('interrupting leaves the rest of that answer unread, and the next one is read again', async () => {
  const { call, spoken, ears } = await screen()
  await call.said('Explain.')
  call.reply({ text: 'First. ', running: true, over: false })
  call.hush()
  assert.equal(ears.at(-1), 'on')
  call.reply({ text: 'First. Second. ', running: true, over: false })
  call.reply({ text: 'First. Second. Third.', running: false, over: true })
  assert.deepEqual(spoken, ['First.'])
  assert.equal(call.state().phase, 'listening')
  call.typed()
  call.reply({ text: 'New answer.', running: false, over: true })
  assert.deepEqual(spoken, ['First.', 'New answer.'])
})
test('questions, silence, failures and lost words are told apart', async () => {
  const asks = await screen()
  await asks.call.said('Delete it.')
  asks.call.reply({ text: '', running: true, over: false, ask: 'q1' })
  asks.call.reply({ text: '', running: true, over: false, ask: 'q1' })
  asks.call.reply({ text: '', running: false, over: true })
  assert.deepEqual(asks.spoken, ['<ask>', '<nothing>'])
  const silent = await screen({ silent: true })
  await silent.call.said('Explain.')
  silent.call.reply({ text: 'All of it.', running: false, over: true })
  assert.deepEqual([silent.spoken, silent.call.state().phase], [[], 'listening'])
  const lost = await screen({ sends: false })
  await lost.call.said('Explain.')
  assert.deepEqual([lost.kept, lost.call.state().phase], [['Explain.'], 'listening'])
})
test('a microphone that is off stays off through an answer, and ending forgets everything', async () => {
  const { call, ears, spoken } = await screen()
  call.mic(true)
  call.draft('not heard')
  assert.equal(call.state().draft, '')
  call.typed()
  call.reply({ text: 'Answer.', running: false, over: true })
  assert.deepEqual(ears, ['off'])
  call.end('idle')
  assert.deepEqual([call.state().phase, call.state().ended], ['idle', 'idle'])
  call.reply({ text: 'Answer. More.', running: false, over: true })
  assert.deepEqual(spoken, ['Answer.'])
})
