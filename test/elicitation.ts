const send = (value: object) => console.log(JSON.stringify({ jsonrpc: '2.0', ...value }))
let current: number
;(require('node:readline') as typeof import('node:readline'))
  .createInterface({ input: process.stdin })
  .on('line', (line) => {
    const { method, id, result } = JSON.parse(line)
    if (method === 'tools/call') {
      current = id
      send({
        id: 800,
        method: 'elicitation/create',
        params: {
          message: 'Choose how to review',
          requestedSchema: {
            type: 'object',
            required: ['layout', 'checks', 'answer'],
            properties: {
              layout: { title: 'Layout', type: 'string', enum: ['Unified', 'Split'] },
              checks: { title: 'Checks', type: 'array', items: { type: 'string', enum: ['Types', 'Tests'] } },
              answer: { title: 'Notes', type: 'string' }
            }
          }
        }
      })
    } else if (id === 800)
      send({ id: current, result: { content: [{ text: JSON.stringify(result.content) }] } })
    else if (id) send({ id, result: { tools: [{ name: 'demo' }] } })
  })
