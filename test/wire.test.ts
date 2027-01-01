const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict'),
  { api } = require('../dist/main/agents/api.js')
const http = require('node:http') as typeof import('node:http'),
  { rpc } = require('../dist/main/agents/rpc.js')
test('native Anthropic, Google, Vertex and Bedrock response formats', async () => {
  const server = http.createServer(async (req, res) => {
    let data = ''
    for await (const c of req) data += c
    const p = JSON.parse(data)
    if (req.url!.includes('Bedrock')) {
      assert.equal(p.messages[0].content[0].text, 'prompt')
      res.setHeader('Content-Type', 'application/json')
      res.end(
        JSON.stringify({
          output: { message: { content: [{ text: 'hi' }] } },
          usage: { inputTokens: 5, outputTokens: 1 }
        })
      )
    } else {
      const anthropic = req.url!.includes('Anthropic')
      if (anthropic) {
        assert.equal(req.headers['x-api-key'], 'test')
        assert.equal(p.messages[0].content[0].text, 'prompt')
      } else assert.equal(p.contents[0].parts[0].text, 'prompt')
      res.setHeader('Content-Type', 'text/event-stream')
      const chunks = anthropic
        ? [
            { message: { usage: { input_tokens: 5 } } },
            { delta: { text: 'hi' } },
            { usage: { output_tokens: 1 } }
          ]
        : [
            {
              candidates: [{ content: { parts: [{ text: 'hi' }] } }],
              usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 1 }
            }
          ]
      for (const c of chunks) res.write('data: ' + JSON.stringify(c) + '\r\n\r\n')
      res.end()
    }
  })
  await new Promise<void>((ok) => server!.listen(0, '127.0.0.1', ok))
  try {
    for (const provider of ['Anthropic', 'Google', 'Vertex AI', 'Amazon Bedrock']) {
      let text = ''
      const thread = { provider, model: 'm' }
      const result = await api({
        thread,
        body: 'prompt',
        context: '',
        images: [],
        emit: (x: string) => (text += x),
        config: () => ({
          url:
            'http://127.0.0.1:' +
            (server.address() as import('node:net').AddressInfo).port +
            '/' +
            encodeURIComponent(provider),
          key: 'test'
        })
      })
      assert.equal(text, 'hi')
      const r = require('../dist/main/organization/org.js').receipt(
        { task: {}, t: thread, state: 'done', result },
        false
      )
      assert.equal(r.input, 5)
      assert.equal(r.output, 1)
    }
  } finally {
    server.close()
  }
})
test('ACP permission result is returned to the requesting process', async () => {
  for (const decision of [null, 0]) {
    let output = ''
    const result = await rpc(process.execPath, ['test/permission.ts'], {
      thread: { root: process.cwd() },
      context: '',
      body: 'hello',
      images: [],
      signal: new AbortController().signal,
      emit: (v: string) => (output += v),
      ask: async (k: string, v: unknown, options: string[]) => {
        assert.equal(k, 'permission')
        assert.equal(options[0], 'Once')
        return decision
      }
    })
    assert.equal(result.remote, 'new')
    assert.equal(output, decision === 0 ? 'yes' : 'cancelled')
  }
})
test('ACP refusals use the option the agent offered for them', async () => {
  for (const [decision, expected] of [
    [null, 'no'],
    [0, 'yes'],
    [1, 'always']
  ] as const) {
    let output = ''
    await rpc(process.execPath, ['test/permission.ts'], {
      thread: { root: process.cwd() },
      context: '',
      body: 'kinds',
      images: [],
      signal: new AbortController().signal,
      emit: (v: string) => (output += v),
      ask: async (_: string, __: unknown, options: string[]) => {
        assert.deepEqual(options, ['allow', 'allowAlways'])
        return decision
      }
    })
    assert.equal(output, expected)
  }
})
