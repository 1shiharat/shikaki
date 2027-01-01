const send = (p: object) => console.log(JSON.stringify({ jsonrpc: '2.0', ...p }))
let prompt: number
;(require('node:readline') as typeof import('node:readline'))
  .createInterface({ input: process.stdin })
  .on('line', (line) => {
    const { method, id, result, params } = JSON.parse(line)
    if (method === 'session/prompt') {
      prompt = id
      if (params.prompt[0].text.endsWith('parallel')) {
        const update = (payload: object) => send({ method: 'session/update', params: { update: payload } })
        for (const task of ['Review', 'Tests'])
          update({
            sessionUpdate: 'tool_call',
            toolCallId: task,
            title: task,
            kind: 'agent',
            status: 'in_progress',
            rawInput: { prompt: task + ' request' }
          })
        for (const task of ['Tests', 'Review'])
          update({
            sessionUpdate: 'tool_call_update',
            toolCallId: task,
            status: 'completed',
            content: [{ type: 'content', content: { text: task + ' result' } }]
          })
        send({ id, result: {} })
        return
      }
      const options = params.prompt[0].text.endsWith('kinds')
        ? [
            { name: 'Yes', kind: 'allow_once', optionId: 'yes' },
            { name: 'No', kind: 'reject_once', optionId: 'no' },
            { name: 'Always', kind: 'allow_always', optionId: 'always' }
          ]
        : [{ name: 'Once', optionId: 'yes' }]
      send({
        id: 120,
        method: 'session/request_permission',
        params: { toolCall: { title: 'Edit' }, options }
      })
    } else if (id === 120) {
      send({
        method: 'session/update',
        params: {
          update: {
            sessionUpdate: 'agent_message_chunk',
            content: { text: result.outcome.optionId ?? result.outcome.outcome }
          }
        }
      })
      send({ id: prompt, result: {} })
    } else send({ id, result: { sessionId: 'new' } })
  })
