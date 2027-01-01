const send = (v: object) => console.log(JSON.stringify({ jsonrpc: '2.0', ...v }))
;(require('node:readline') as typeof import('node:readline'))
  .createInterface({ input: process.stdin })
  .on('line', (l) => {
    const { id, method } = JSON.parse(l)
    if (method === 'session/prompt')
      send({
        method: 'session/update',
        params: { update: { sessionUpdate: 'agent_message_chunk', content: { text: 'receipt' } } }
      })
    if (id)
      send({
        id,
        result: { sessionId: 'example', tools: [{ name: 'test' }], content: [{ text: 'receipt' }] }
      })
  })
