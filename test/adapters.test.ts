const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict'),
  http = require('node:http') as typeof import('node:http')
const { apis, endpoint } = require('../dist/main/agents/api.js'),
  { agent } = require('../dist/main/agents/agents.js'),
  { commands, tui, acp, direct } = require('../dist/shared/catalog.js')
test('every CLI has a single transport', () => {
  assert.equal(Object.keys(commands).length, 47)
  for (const k in commands) {
    assert.equal([tui, acp, direct].filter((v) => v[k]).length, 1)
    assert.match(commands[k], /^[a-z0-9 -]+$/)
  }
})
test('all API profiles handle streamed usage, text, images and failures', async () => {
  assert.throws(() => endpoint('http://example.org'))
  let payload
  const server = http.createServer(async (req, res) => {
    let data = ''
    for await (const part of req) data += part
    payload = JSON.parse(data)
    res.writeHead(req.url === '/bad' ? 401 : 200, { 'content-type': 'text/event-stream' })
    for (const delta of ['a', 'b'])
      res.write(
        'data: ' +
          JSON.stringify({ choices: [{ delta: { content: delta } }], usage: { output_tokens: 2 } }) +
          '\n\n'
      )
    res.end('data: [DONE]\n\n')
  })
  await new Promise<void>((ok) => server!.listen(0, '127.0.0.1', ok))
  try {
    for (const provider in apis) {
      const url = 'http://127.0.0.1:' + (server.address() as import('node:net').AddressInfo).port
      let output = ''
      const options = {
        thread: { provider, model: 'test' },
        body: 'hello',
        context: '',
        config: () => ({ url, key: 'test' }),
        files: [{ mime: 'image/png', data: 'YWJj' }],
        emit: (x: string) => (output += x)
      }
      const result = await agent(options)
      assert.equal(result.usage.output_tokens, 2)
      assert.equal(output, 'ab')
      assert.match(JSON.stringify(payload), /YWJj/)
      await assert.rejects(agent({ ...options, config: () => ({ url: url + '/bad', key: 'test' }) }), /401/)
    }
  } finally {
    server.close()
  }
})
test('ACP and MCP via stdio', async () => {
  for (const provider of ['ACP', 'MCP']) {
    let output = ''
    await agent({
      access: 'edit',
      thread: { provider, root: process.cwd() },
      signal: new AbortController().signal,
      context: '',
      body: '{"name":"test","arguments":{}}',
      ask: async () => 0,
      emit: (x: string) => (output += x),
      config: () => ({ cmd: process.execPath, args: ['test/rpc.ts'] })
    })
    assert.match(output, /receipt/)
  }
})
