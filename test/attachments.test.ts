const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const { attached } = require('../dist/main/agents/attached') as typeof import('../main/agents/attached')
const { agent } = require('../dist/main/agents/agents') as typeof import('../main/agents/agents')
const { program } = require('./fixtures.ts') as { program: (file: string, text: string) => string }
const { checkRoom, waitingFiles } =
  require('../dist/main/files/waiting') as typeof import('../main/files/waiting')
const { pictureRoom, seesPictures } =
  require('../dist/shared/attachments') as typeof import('../shared/attachments')
type Attachment = import('../shared/model').Attachment
type Options = import('../shared/model').AgentOptions

const picture = (name: string, data = 'YWJj', named?: boolean): Attachment => ({
  name,
  data,
  mime: 'image/png',
  named
})
const files = [picture('image.png'), picture('note-3.png', 'Mw==', true), picture('note-1.png', 'MQ==', true)]

/** Asks an agent once, and keeps what it was asked before. */
async function ask(more: object, answer: number | null = 0) {
  const asked: [string, unknown, string[] | undefined][] = []
  let said = ''
  const options = {
    access: 'full',
    signal: new AbortController().signal,
    context: '',
    body: 'go',
    files,
    ask: async (kind: string, value: unknown, choices?: string[]) => {
      asked.push([kind, value, choices])
      return answer
    },
    emit: (x: string) => (said += x),
    config: () => ({ cmd: process.execPath, args: ['test/acpDouble.ts'] }),
    plugin: async (_: string, body: string) => 'plugin:' + body,
    ...more
  } as unknown as Options
  await agent(options)
  return { asked, said }
}

test('Pictures the request speaks of are told by their place, and all others look as before', () => {
  const words = { name: 'a.txt', data: 'A' }
  assert.deepEqual(attached('Look', [picture('image.png'), words]), {
    body: 'Look\na.txt\nA',
    images: [picture('image.png')]
  })
  const { body, images } = attached('Look', [...files, words])
  assert.equal(body, 'Look\na.txt\nA\n[image 2: note-3.png]\n[image 3: note-1.png]')
  assert.deepEqual(images, files)
})
test('What cannot look at pictures is known, and asks before it goes on without them', async () => {
  for (const key of ['codex', 'claude', 'gemini', 'ACP', 'OpenAI', 'Anthropic'])
    assert.ok(seesPictures(key), key)
  for (const key of ['@mine', 'MCP', 'offline', 'pi', 'aider', 'crush'])
    assert.equal(seesPictures(key), false, key)
  const thread = { provider: '@mine', root: process.cwd() }
  const { asked, said } = await ask({ thread })
  assert.deepEqual(asked, [['permission', { pictures: files.map((x) => x.name) }, ['sendWords']]])
  assert.equal(said, 'plugin:go')
  await assert.rejects(ask({ thread }, null), /^Error: Images$/)
  assert.deepEqual((await ask({ thread, files: [] })).asked, [])
})
test('An agent that says it takes no pictures gets none', async () => {
  const thread = { provider: 'ACP', root: process.cwd() }
  const blind = await ask({
    thread,
    config: () => ({ cmd: process.execPath, args: ['test/acpDouble.ts', 'heard'] })
  })
  assert.equal(blind.asked.length, 1)
  assert.match(blind.said, /\[{"type":"text","text":"go"}\]/)
  const args = ['test/acpDouble.ts', 'heard', 'sees']
  const sees = await ask({ thread, config: () => ({ cmd: process.execPath, args }) })
  assert.equal(sees.asked.length, 0)
  assert.match(sees.said, /go\\n\[image 2: note-3.png\].*"YWJj".*"Mw==".*"MQ=="/)
})
test('Codex gets pictures in the order their names are told', async () => {
  const folder = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'codex-'))
  const before = process.env.PATH
  const script = `#!${process.execPath}
const images = process.argv.flatMap((x, i, all) => (all[i - 1] === '--image' ? require('node:fs').readFileSync(x, 'base64') : []))
process.stdin.resume().on('end', () => console.log(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: images.join() } })))
`
  try {
    program(path.join(folder, 'codex'), script)
    process.env.PATH = folder + path.delimiter + before
    const { said } = await ask({ thread: { provider: 'codex', root: folder }, scheduled: true })
    assert.equal(said, files.map((x) => x.data).join())
  } finally {
    process.env.PATH = before
    fs.rmSync(folder, { recursive: true, force: true })
  }
})
test('Too much for one message is said before anything is sent', () => {
  const { size, pictures } = pictureRoom('claude')
  const many = (n: number, data = 'x') => Array.from({ length: n }, () => picture('a.png', data))
  checkRoom(many(pictures), 'claude')
  checkRoom([{ name: 'a.txt', data: 'x'.repeat(size + 1) }], 'claude')
  assert.throws(() => checkRoom(many(2, 'x'.repeat(size / 2 + 1)), 'claude'), /too large/)
  assert.throws(() => checkRoom(many(4), 'Groq'), /too many/)
})
test('Files of a draft are never dropped to make room, and go when the draft lets go of them', () => {
  const gone = new Set<number>()
  const told: unknown[] = []
  const waiting = waitingFiles(
    (sid) => !gone.has(sid),
    (...news) => void told.push(news)
  )
  const ids = Array.from({ length: 100 }, (_, i) => waiting.add(i < 50 ? 1 : 2, picture(i + '.png')))
  waiting.hold(ids)
  assert.throws(() => waiting.add(1, picture('more.png')), /Files full/)
  assert.equal(waiting.read(1, ids[0]).name, '0.png')
  assert.throws(() => waiting.read(2, ids[0]), /Attachment/)
  waiting.hold(ids.slice(1))
  assert.throws(() => waiting.read(1, ids[0]), /Attachment/)
  const one = waiting.add(1, picture('more.png', 'x', true))
  assert.deepEqual(waiting.read(1, one), picture('more.png', 'x', true))
  // What was not sent after all goes back into its draft, as far as there is room.
  waiting.hold(ids.slice(3))
  waiting.back(1, [picture('again.png', 'eA=='), picture('b.png'), picture('c.png')])
  assert.equal(told.length, 2)
  assert.match(
    JSON.stringify(told[0]),
    /^\["attachImage",{"sid":1,"file":{.*"again.png","src":"data:image\/png;base64,eA=="/
  )
  // Those of a conversation that was deleted are missed by nobody.
  gone.add(2)
  waiting.add(1, picture('last.png'))
  assert.equal(waiting.read(1, ids[3]).name, '3.png')
})
