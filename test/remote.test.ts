const { test } = require('node:test') as typeof import('node:test')
const assert = require('node:assert/strict')
const { createServer } = require('node:http') as typeof import('node:http')
const { runRemote } = require('../dist/main/playbooks/remote') as typeof import('../main/playbooks/remote')
test('Streamed MCP binds the negotiated session, checks names and redacts credentials', async (t) => {
  const key = crypto.randomUUID()
  let calls = 0
  const server = createServer((req, res) => {
    let text = ''
    req.on('data', (part) => (text += part))
    req.on('end', () => {
      const { id, method } = JSON.parse(text)
      assert.equal(req.headers.authorization, 'Bearer ' + key)
      if (method === 'initialize') res.setHeader('Mcp-Session-Id', 'sample')
      else assert.equal(req.headers['mcp-session-id'], 'sample')
      if (!id) {
        res.writeHead(202).end()
        return
      }
      if (method === 'tools/call') calls++
      const result =
        id === 1
          ? { protocolVersion: '2025-06-18' }
          : id === 2
            ? { tools: [{ name: 'count' }] }
            : { content: key + ' result' }
      res.setHeader('Content-Type', 'text/event-stream')
      res.write('data: ' + JSON.stringify({ jsonrpc: '2.0', id: 8, result: {} }) + '\n\n')
      res.end('data: ' + JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n\n')
    })
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  t.after(() => {
    server.close()
  })
  const spec = {
    kind: 'mcp' as const,
    url: 'http://127.0.0.1:' + (server.address() as import('node:net').AddressInfo).port
  }
  assert.match(await runRemote(spec, key, '*'), /count/)
  await assert.rejects(runRemote(spec, key, '{"name":"other"}'))
  const result = await runRemote(spec, key, '{"name":"count"}')
  assert.ok(!result.includes(key))
  assert.match(result, /result/)
  assert.equal(calls, 1)
})
