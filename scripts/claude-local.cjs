const http = require('node:http'),
  fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict')
const home = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'claude-local-'))
const fixture = 'Local receipt'
const edit = process.argv.includes('--edit')
const target = path.join(fs.realpathSync(home), 'proof.txt')
let issued = false
const message = {
  id: 'msg_test',
  model: 'sample',
  type: 'message',
  role: 'assistant',
  content: [],
  stop_reason: null,
  usage: { input_tokens: 8, output_tokens: 2 }
}
let requests = 0
const server = http.createServer((req, res) => {
  req.resume()
  requests++
  const write = edit && !issued && req.url.split('?')[0].endsWith('/messages')
  if (write) issued = true
  res.writeHead(200, { 'Content-Type': 'text/event-stream' })
  for (const e of [
    { type: 'message_start', message },
    {
      type: 'content_block_start',
      index: 0,
      content_block: write
        ? { type: 'tool_use', name: 'Write', id: 'toolu_local', input: {} }
        : { type: 'text', text: '' }
    },
    {
      type: 'content_block_delta',
      index: 0,
      delta: write
        ? { type: 'input_json_delta', partial_json: JSON.stringify({ file_path: target, content: fixture }) }
        : { type: 'text_delta', text: fixture }
    },
    { type: 'content_block_stop', index: 0 },
    {
      type: 'message_delta',
      delta: { stop_reason: write ? 'tool_use' : 'end_turn', stop_sequence: null },
      usage: message.usage
    },
    { type: 'message_stop' }
  ])
    res.write('event: ' + e.type + '\ndata: ' + JSON.stringify(e) + '\n\n')
  res.end()
})
async function run() {
  assert.equal(process.env.LOCAL_ONLY, '1')
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok))
  Object.assign(process.env, {
    HOME: home,
    CLAUDE_CONFIG_DIR: home,
    ANTHROPIC_BASE_URL: 'http://127.0.0.1:' + server.address().port,
    ANTHROPIC_API_KEY: require('node:crypto').randomUUID(),
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1'
  })
  let result = ''
  const reply = await require('../dist/main/agents/agents').agent({
    thread: { root: home, provider: 'claude' },
    body: edit ? 'Write Local receipt to proof.txt.' : 'Return OK',
    access: edit ? 'edit' : 'read',
    images: [],
    ask: async () => 0,
    context: '',
    signal: AbortSignal.timeout(15000),
    emit: (s) => (result += s)
  })
  console.log('Local HTTP requests', requests, 'usage', !!reply.usage)
  if (edit) {
    assert.equal(fs.readFileSync(target, 'utf8').trim(), fixture)
    console.log('Approved non-interactive write OK')
  }
  assert.ok(requests > 0 && result.includes(fixture))
}
run()
  .catch((e) => {
    console.error(String(e).slice(0, 100))
    process.exitCode = 1
  })
  .finally(() => {
    server.close()
    fs.rmSync(home, { recursive: true, force: true })
  })
