/** Speaks the protocol the way agents of today do: with settings, commands and a conversation to go on with. */
const send = (v: object) => console.log(JSON.stringify({ jsonrpc: '2.0', ...v }))
const update = (value: object) =>
  send({ method: 'session/update', params: { sessionId: 'one', update: value } })
const talk = (text: string) =>
  update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text } })
const old = process.argv.includes('old')
const now: Record<string, string> = { model: 'small', mode: 'build' }
const configOptions = [
  {
    id: 'model',
    name: 'Model',
    category: 'model',
    type: 'select',
    currentValue: 'small',
    options: [{ group: 'All', name: 'All', options: [{ value: 'small' }, { value: 'large' }] }]
  },
  {
    id: 'work',
    name: 'Session Mode',
    category: 'mode',
    type: 'select',
    currentValue: 'build',
    options: [
      { value: 'build', name: 'Build' },
      { value: 'plan', name: 'Plan', description: 'Changes nothing' }
    ]
  },
  { id: 'loud', name: 'Loud', type: 'boolean', currentValue: true },
  {
    id: 'tone',
    name: 'Tone',
    type: 'select',
    currentValue: 'plain',
    options: [{ value: 'plain' }, { value: 'warm' }]
  }
]
const modes = {
  currentModeId: 'build',
  availableModes: [
    { id: 'build', name: 'Build' },
    { id: 'plan', name: 'Plan' }
  ]
}
;(require('node:readline') as typeof import('node:readline'))
  .createInterface({ input: process.stdin })
  .on('line', (line) => {
    const { id, method, params } = JSON.parse(line)
    let result: object = {}
    if (method === 'initialize') result = { agentCapabilities: { loadSession: true } }
    if (method === 'session/new' || method === 'session/load') {
      // Everything that was said comes again when a conversation is loaded.
      if (method === 'session/load') talk('Said before. ')
      result = { sessionId: 'one', ...(old ? { modes } : { configOptions }) }
    }
    if (method === 'session/set_config_option') now[params.configId] = params.value
    if (method === 'session/set_mode') now.mode = params.modeId
    if (method === 'session/set_model') now.model = params.modelId
    if (method === 'session/prompt') talk(JSON.stringify(now))
    send({ id, result })
    if (method === 'session/new')
      update({
        sessionUpdate: 'available_commands_update',
        availableCommands: [{ name: 'init', description: 'Sets up', input: { hint: 'folder' } }]
      })
  })
