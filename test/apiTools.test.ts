/** Services that only answer with words get the tools of Shikaki as functions, each in its own form. */
const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const http = require('node:http') as typeof import('node:http')
const { api } = require('../dist/main/agents/api') as typeof import('../main/agents/api')
const { tokens } = require('../dist/main/agents/usage') as typeof import('../main/agents/usage')
type Loose = Record<string, any>
type Options = import('../shared/model').AgentOptions

const schema = { type: 'object', properties: { text: { type: 'string', maxLength: 9 } }, required: ['text'] }
/** What a service sends for a round: a list is a stream, anything else one piece. A number refuses it. */
type Round = object[] | object | { status: number; text: string }

async function talk(
  t: import('node:test').TestContext,
  provider: string,
  rounds: (n: number, body: Loose) => Round,
  more: object = {},
  { path = '/x', end = 'data: [DONE]\n\n' } = {}
) {
  const heard: Loose[] = []
  const used: [string, unknown][] = []
  const shown: { part: string; kind?: string }[] = []
  const server = http.createServer(async (req, res) => {
    let data = ''
    for await (const c of req) data += c
    const body = JSON.parse(data)
    heard.push({ ...body, headers: req.headers, path: req.url })
    const round = rounds(heard.length, body) as Loose
    if (typeof round.status === 'number') {
      res.statusCode = round.status
      return void res.end(round.text)
    }
    if (!Array.isArray(round)) {
      res.setHeader('Content-Type', 'application/json')
      return void res.end(JSON.stringify(round))
    }
    res.setHeader('Content-Type', 'text/event-stream')
    for (const x of round) res.write('data: ' + JSON.stringify(x) + '\n\n')
    res.end(end)
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  t.after(() => void server.close())
  const { port } = server.address() as import('node:net').AddressInfo
  const options = {
    thread: { provider, model: 'm', effort: '' },
    body: 'prompt',
    context: 'before ',
    images: [],
    signal: new AbortController().signal,
    emit: (part: string, kind?: string) => shown.push({ part, kind }),
    config: () => ({ url: 'http://127.0.0.1:' + port + path, key: 'test' }),
    tools: {
      version: '1',
      list: [{ name: 'remember', description: 'Keeps it', inputSchema: schema }],
      call: async (name: string, input: unknown) => {
        used.push([name, input])
        if (name !== 'remember') throw Error('There is no such tool.')
        return 'Kept.'
      }
    },
    ...more
  } as unknown as Options
  const spent: unknown[] = []
  const run = api({ used: (usage) => spent.push(usage), ...options })
  return {
    spent,
    heard,
    used,
    run,
    said: () =>
      shown
        .filter((x) => !x.kind)
        .map((x) => x.part)
        .join(''),
    steps: () =>
      shown
        .filter((x) => x.kind === 'tool')
        .map((x) => JSON.parse(x.part))
        .map((x) => [x.id, x.name, x.status, x.output])
  }
}
const chunk = (delta: object, finish_reason: string | null = null) => ({
  choices: [{ delta, finish_reason }]
})
const ask = (index: number, id: string, name: string, args: string) => ({
  tool_calls: [{ index, id, type: 'function', function: { name, arguments: args } }]
})
const openUsage = (prompt_tokens: number, completion_tokens: number) => ({
  choices: [],
  usage: { prompt_tokens, completion_tokens }
})
const steps = [
  ['step1', 'mcp__shikaki__remember', 'running', undefined],
  ['step1', 'mcp__shikaki__remember', 'completed', 'Kept.'],
  ['step2', 'mcp__shikaki__gone', 'running', undefined],
  ['step2', 'mcp__shikaki__gone', 'failed', 'There is no such tool.']
]
const calls = [
  ['remember', { text: 'a' }],
  ['gone', {}]
]

test('OpenAI and those that took over its form', async (t) => {
  for (const provider of ['OpenAI', 'DeepSeek', 'Ollama'])
    await t.test(provider, async (t) => {
      const it = await talk(t, provider, (n) =>
        n === 1
          ? [
              chunk({ role: 'assistant', content: null, reasoning_content: 'Hm' }),
              chunk({ reasoning_content: 'm.' }),
              chunk({ content: 'Let me see. ' }),
              chunk(ask(0, 'a1', 'remember', '')),
              chunk({ tool_calls: [{ index: 0, function: { arguments: '{"te' } }] }),
              chunk({ tool_calls: [{ index: 0, function: { arguments: 'xt":"a"}' } }] }),
              // Some give every call the same number.
              chunk(ask(provider === 'Ollama' ? 0 : 1, 'a2', 'gone', '{}')),
              chunk({}, 'tool_calls'),
              openUsage(5, 2)
            ]
          : [chunk({ content: 'Kept it.' }, 'stop'), openUsage(9, 3)]
      )
      const { usage } = await it.run
      assert.deepEqual(it.used, calls)
      assert.deepEqual(it.steps(), steps)
      assert.equal(it.said(), 'Let me see. Kept it.')
      assert.deepEqual(tokens(usage as Loose), { input: 14, output: 5 })
      const [first, second] = it.heard
      assert.deepEqual(first.messages, [{ role: 'user', content: 'before prompt' }])
      assert.deepEqual(first.tools, [
        { type: 'function', function: { name: 'remember', description: 'Keeps it', parameters: schema } }
      ])
      assert.deepEqual(second.tools, first.tools)
      assert.equal(first.tool_choice, undefined)
      assert.deepEqual(second.messages, [
        ...first.messages,
        {
          role: 'assistant',
          content: 'Let me see. ',
          // DeepSeek refuses to go on without its thoughts. Others do not know the word.
          ...(provider === 'DeepSeek' && { reasoning_content: 'Hmm.' }),
          tool_calls: [
            { type: 'function', id: 'a1', function: { name: 'remember', arguments: '{"text":"a"}' } },
            { type: 'function', id: 'a2', function: { name: 'gone', arguments: '{}' } }
          ]
        },
        { role: 'tool', tool_call_id: 'a1', content: 'Kept.' },
        { role: 'tool', tool_call_id: 'a2', content: 'There is no such tool.' }
      ])
    })
})
/** The events in which the Responses API of OpenAI tells what it says. */
const event = {
  words: (delta: string) => ({ type: 'response.output_text.delta', item_id: 'm1', output_index: 1, delta }),
  item: (output_index: number, item: object) => ({ type: 'response.output_item.done', output_index, item }),
  over: (how: string, output: object[], input_tokens = 5, output_tokens = 2, more: object = {}) => ({
    type: 'response.' + how,
    response: { object: 'response', status: how, output, usage: { input_tokens, output_tokens }, ...more }
  })
}
const wanted = (name: string, call_id: string, args: string) => ({
  type: 'function_call',
  id: 'fc_' + call_id,
  call_id,
  name,
  arguments: args,
  status: 'completed'
})
const path = '/v1/chat/completions'
test('OpenAI itself gets the tools where its newer models can use them', async (t) => {
  const output = [
    { type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'SEALED' },
    {
      type: 'message',
      id: 'm1',
      role: 'assistant',
      phase: 'commentary',
      status: 'completed',
      content: [{ type: 'output_text', text: 'Let me see. ', annotations: [] }]
    },
    wanted('remember', 'a1', '{"text":"a"}'),
    wanted('gone', 'a2', '{}')
  ]
  const answer = [
    { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Kept it.' }] }
  ]
  for (const whole of [false, true])
    await t.test(whole ? 'in one piece' : 'as a stream', async (t) => {
      const it = await talk(
        t,
        'OpenAI',
        (n) =>
          whole
            ? event.over('completed', n === 1 ? output : answer, n === 1 ? 5 : 9, n === 1 ? 2 : 3).response
            : n === 1
              ? [
                  { type: 'response.created', response: { status: 'in_progress', output: [], usage: null } },
                  { type: 'response.output_item.added', output_index: 2, item: { type: 'function_call' } },
                  event.words('Let me '),
                  event.words('see. '),
                  { type: 'response.function_call_arguments.delta', output_index: 2, delta: '{"te' },
                  { type: 'response.output_text.done', text: 'Let me see. ' },
                  ...output.map((x, i) => event.item(i, x)),
                  event.over('completed', output)
                ]
              : [event.words('Kept it.'), event.item(0, answer[0]), event.over('completed', answer, 9, 3)],
        { thread: { provider: 'OpenAI', model: 'gpt-6-luna', effort: 'high' } },
        { path, end: '' }
      )
      const { usage } = await it.run
      assert.deepEqual(it.used, calls)
      assert.deepEqual(it.steps(), steps)
      assert.equal(it.said(), 'Let me see. Kept it.')
      assert.deepEqual(tokens(usage as Loose), { input: 14, output: 5 })
      const [{ headers, ...first }, second] = it.heard
      assert.equal(headers.authorization, 'Bearer test')
      assert.deepEqual(first, {
        path: '/v1/responses',
        model: 'gpt-6-luna',
        stream: true,
        // What was said is kept here and nowhere else.
        store: false,
        reasoning: { effort: 'high' },
        input: [{ role: 'user', content: 'before prompt' }],
        tools: [
          { type: 'function', name: 'remember', description: 'Keeps it', parameters: schema, strict: false }
        ]
      })
      // It goes back whole and in its order, with the thoughts nobody can read.
      assert.deepEqual(second.input, [
        ...first.input,
        ...output,
        { type: 'function_call_output', call_id: 'a1', output: 'Kept.' },
        { type: 'function_call_output', call_id: 'a2', output: 'There is no such tool.' }
      ])
    })
  await t.test('a picture, and an address of its own', async (t) => {
    const images = [{ name: 'a.png', mime: 'image/png', data: 'AA==' }]
    const it = await talk(
      t,
      'OpenAI',
      () => [event.over('completed', answer)],
      { images },
      {
        path: '/v1/responses',
        end: ''
      }
    )
    await it.run
    assert.equal(it.heard[0].path, '/v1/responses')
    assert.equal(it.heard[0].reasoning, undefined)
    assert.deepEqual(it.heard[0].input[0].content, [
      { type: 'input_text', text: 'before prompt' },
      { type: 'input_image', image_url: 'data:image/png;base64,AA==', detail: 'auto' }
    ])
  })
  await t.test('what did not end as it should is not done', async (t) => {
    for (const end of [
      [],
      [event.over('incomplete', output, 5, 2, { incomplete_details: { reason: 'max_output_tokens' } })]
    ]) {
      const it = await talk(
        t,
        'OpenAI',
        () => [...output.map((x, i) => event.item(i, x)), ...end],
        {},
        { path }
      )
      await it.run
      assert.deepEqual([it.used, it.heard.length], [[], 1])
    }
    for (const end of [
      event.over('failed', [], 7, 1, { error: { message: 'x' } }),
      { type: 'error', code: 'x', message: 'Broken', param: null }
    ]) {
      const it = await talk(t, 'OpenAI', () => [event.item(0, output[2]), end], {}, { path })
      await assert.rejects(it.run, /API error/)
      assert.deepEqual(it.used, [])
    }
  })
  // It has to answer in the end here as well.
  const long = await talk(
    t,
    'OpenAI',
    (_, body) =>
      body.tool_choice === 'none'
        ? [event.words('Well.'), event.over('completed', answer, 1, 1)]
        : [event.over('completed', [wanted('remember', 'a', '{}')], 1, 1)],
    {},
    { path }
  )
  assert.deepEqual(tokens((await long.run).usage as Loose), { input: 12, output: 12 })
})
test('without tools OpenAI is asked as before, and the others always are', async (t) => {
  for (const [provider, more] of [
    ['OpenAI', { tools: undefined }],
    ['OpenAI', { sealed: true }],
    ['Azure OpenAI', {}],
    ['Groq', {}],
    ['xAI', {}],
    ['OpenAI compatible', {}]
  ] as const) {
    const it = await talk(t, provider, () => [chunk({ content: 'x' }, 'stop')], more, { path })
    await it.run
    assert.equal(it.heard[0].path, path)
    assert.ok(it.heard[0].messages)
    assert.equal(it.heard[0].store, undefined)
  }
})
test('Anthropic, with its thoughts sent back as they came', async (t) => {
  const it = await talk(t, 'Anthropic', (n) =>
    n === 1
      ? [
          { type: 'message_start', message: { usage: { input_tokens: 5, output_tokens: 1 } } },
          { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
          { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Hm' } },
          { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'SIG' } },
          { type: 'content_block_start', index: 1, content_block: { type: 'redacted_thinking', data: 'X' } },
          { type: 'content_block_start', index: 2, content_block: { type: 'text', text: '' } },
          { type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: 'Let me see. ' } },
          {
            type: 'content_block_start',
            index: 3,
            content_block: { type: 'tool_use', id: 'u1', name: 'remember', input: {} }
          },
          {
            type: 'content_block_delta',
            index: 3,
            delta: { type: 'input_json_delta', partial_json: '{"te' }
          },
          {
            type: 'content_block_delta',
            index: 3,
            delta: { type: 'input_json_delta', partial_json: 'xt":"a"}' }
          },
          {
            type: 'content_block_start',
            index: 4,
            content_block: { type: 'tool_use', id: 'u2', name: 'gone', input: {} }
          },
          { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 2 } },
          { type: 'message_stop' }
        ]
      : [
          { type: 'message_start', message: { usage: { input_tokens: 9, output_tokens: 1 } } },
          { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
          { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Kept it.' } },
          { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } }
        ]
  )
  const { usage } = await it.run
  assert.deepEqual(it.used, calls)
  assert.deepEqual(it.steps(), steps)
  assert.equal(it.said(), 'Let me see. Kept it.')
  assert.deepEqual(tokens(usage as Loose), { input: 14, output: 5 })
  assert.deepEqual(it.heard[0].tools, [{ name: 'remember', description: 'Keeps it', input_schema: schema }])
  assert.deepEqual(it.heard[1].messages.slice(1), [
    {
      role: 'assistant',
      content: [
        { type: 'thinking', thinking: 'Hm', signature: 'SIG' },
        { type: 'redacted_thinking', data: 'X' },
        { type: 'text', text: 'Let me see. ' },
        { type: 'tool_use', id: 'u1', name: 'remember', input: { text: 'a' } },
        { type: 'tool_use', id: 'u2', name: 'gone', input: {} }
      ]
    },
    {
      role: 'user',
      content: [
        { type: 'tool_result', tool_use_id: 'u1', content: 'Kept.' },
        { type: 'tool_result', tool_use_id: 'u2', content: 'There is no such tool.', is_error: true }
      ]
    }
  ])
})
test('Google, with its marks sent back where they stood', async (t) => {
  for (const provider of ['Google', 'Vertex AI'])
    await t.test(provider, async (t) => {
      const said = [
        { text: 'Hidden', thought: true },
        { text: 'Let me see. ' },
        { functionCall: { id: 'g1', name: 'remember', args: { text: 'a' } }, thoughtSignature: 'SIG' },
        { functionCall: { name: 'gone' } },
        { text: '', thoughtSignature: 'END' }
      ]
      const piece = (parts: object[], finishReason?: string, usageMetadata?: object) => ({
        candidates: [{ content: { role: 'model', parts }, finishReason }],
        usageMetadata
      })
      const it = await talk(t, provider, (n) =>
        n === 1
          ? [
              piece(said.slice(0, 2)),
              piece(said.slice(2, 4)),
              piece([{ text: '' }, said[4]], 'STOP', { promptTokenCount: 5, candidatesTokenCount: 2 })
            ]
          : [piece([{ text: 'Kept it.' }], 'STOP', { promptTokenCount: 9, candidatesTokenCount: 3 })]
      )
      const { usage } = await it.run
      assert.deepEqual(it.used, calls)
      assert.deepEqual(it.steps(), steps)
      assert.equal(it.said(), 'Let me see. Kept it.')
      assert.deepEqual(tokens(usage as Loose), { input: 14, output: 5 })
      assert.deepEqual(it.heard[0].tools, [
        {
          functionDeclarations: [{ name: 'remember', description: 'Keeps it', parametersJsonSchema: schema }]
        }
      ])
      assert.deepEqual(it.heard[1].contents.slice(1), [
        { role: 'model', parts: said },
        {
          role: 'user',
          parts: [
            { functionResponse: { id: 'g1', name: 'remember', response: { output: 'Kept.' } } },
            { functionResponse: { name: 'gone', response: { error: 'There is no such tool.' } } }
          ]
        }
      ])
    })
})
test('Bedrock, which signs every round anew', async (t) => {
  const content = [
    { reasoningContent: { reasoningText: { text: 'Hm', signature: 'SIG' } } },
    { text: 'Let me see. ' },
    { toolUse: { toolUseId: 'b1', name: 'remember', input: { text: 'a' } } },
    { toolUse: { toolUseId: 'b2', name: 'gone', input: {} } }
  ]
  const it = await talk(t, 'Amazon Bedrock', (n) =>
    n === 1
      ? {
          output: { message: { role: 'assistant', content } },
          stopReason: 'tool_use',
          usage: { inputTokens: 5, outputTokens: 2 }
        }
      : {
          output: { message: { role: 'assistant', content: [{ text: 'Kept it.' }] } },
          stopReason: 'end_turn',
          usage: { inputTokens: 9, outputTokens: 3 }
        }
  )
  const { usage } = await it.run
  assert.deepEqual(it.used, calls)
  assert.deepEqual(it.steps(), steps)
  assert.equal(it.said(), 'Let me see. Kept it.')
  assert.deepEqual(tokens(usage as Loose), { input: 14, output: 5 })
  assert.deepEqual(it.heard[0].toolConfig, {
    tools: [{ toolSpec: { name: 'remember', description: 'Keeps it', inputSchema: { json: schema } } }]
  })
  assert.deepEqual(it.heard[1].messages.slice(1), [
    { role: 'assistant', content },
    {
      role: 'user',
      content: [
        { toolResult: { toolUseId: 'b1', content: [{ text: 'Kept.' }], status: 'success' } },
        { toolResult: { toolUseId: 'b2', content: [{ text: 'There is no such tool.' }], status: 'error' } }
      ]
    }
  ])
  const key = JSON.stringify({ accessKeyId: 'a', secretAccessKey: 'b' })
  const { payload } = require('../dist/main/agents/api') as typeof import('../main/agents/api')
  const of = (body: object) =>
    payload(
      { provider: 'Amazon Bedrock', model: 'm', effort: '' },
      'https://bedrock-runtime.us-east-1.amazonaws.com/model/m/converse',
      key,
      body as Loose
    ).headers.Authorization
  assert.match(of({ a: 1 }), /^AWS4-HMAC-SHA256/)
  assert.notEqual(of({ a: 1 }), of({ a: 2 }))
})
test('it has to answer after so many rounds, and what is paid for is counted', async (t) => {
  for (const [provider, stubborn] of [
    ['OpenAI', false],
    ['OpenAI', true]
  ] as const)
    await t.test(String(stubborn), async (t) => {
      const it = await talk(t, provider, (_, body) =>
        body.tool_choice === 'none' && !stubborn
          ? [chunk({ content: 'Well.' }, 'stop'), openUsage(1, 1)]
          : [chunk(ask(0, 'a', 'remember', '{"text":"a"}'), 'tool_calls'), openUsage(1, 1)]
      )
      if (stubborn) await assert.rejects(it.run, /Too many rounds/)
      else assert.deepEqual(tokens((await it.run).usage as Loose), { input: 12, output: 12 })
      assert.equal(it.heard.length, 12)
      assert.equal(it.used.length, 11)
      assert.match(it.heard[11].messages.at(-1).content, /Answer now/)
      assert.ok(!/Answer now/.test(it.heard[10].messages.at(-1).content))
    })
  const many = await talk(t, 'OpenAI', (n) =>
    n === 1
      ? [
          ...Array.from({ length: 30 }, (_, i) => chunk(ask(i, 'a' + i, 'remember', '{}'))),
          chunk({}, 'tool_calls')
        ]
      : [chunk({ content: 'x' }, 'stop')]
  )
  await many.run
  assert.equal(many.used.length, 20)
  assert.equal(many.heard[1].messages.filter((x: Loose) => x.role === 'tool').length, 30)
})
test('what is cut off or broken is not done', async (t) => {
  const cut = await talk(t, 'OpenAI', () => [
    chunk({ content: 'So' }),
    chunk(ask(0, 'a', 'remember', '{"text":"all of')),
    chunk({}, 'length')
  ])
  await cut.run
  assert.deepEqual([cut.used, cut.heard.length, cut.said()], [[], 1, 'So'])
  const held = await talk(t, 'Anthropic', () => [
    { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'u', name: 'remember' } },
    { type: 'message_delta', delta: { stop_reason: 'refusal' } }
  ])
  await held.run
  assert.deepEqual([held.used, held.heard.length], [[], 1])
  const broken = await talk(t, 'OpenAI', (n) =>
    n === 1 ? [chunk(ask(0, 'a', 'remember', '{"text":'), 'tool_calls')] : [chunk({ content: 'x' }, 'stop')]
  )
  await broken.run
  assert.deepEqual(broken.used, [])
  assert.match(broken.heard[1].messages.at(-1).content, /not valid JSON/)
  assert.equal(broken.heard[1].messages.at(-2).tool_calls[0].function.arguments, '{}')
  // Without any mark of an end nobody knows what else would have come.
  const call = { type: 'tool_use', id: 'u', name: 'remember', input: {} }
  for (const [provider, round] of [
    ['DeepSeek', [chunk(ask(0, 'a', 'remember', '{"text":"a"}'))]],
    ['Anthropic', [{ type: 'content_block_start', index: 0, content_block: call }]],
    ['Google', [{ candidates: [{ content: { parts: [{ functionCall: { name: 'remember', args: {} } }] } }] }]]
  ] as const) {
    const it = await talk(t, provider, () => [...round], {}, { end: '' })
    await it.run
    assert.deepEqual([provider, it.used, it.heard.length], [provider, [], 1])
  }
  // Some servers say it in their own way, or send everything at once.
  for (const [round, end] of [
    [[chunk(ask(0, 'a', 'remember', '{}'))], undefined],
    [[chunk(ask(0, 'a', 'remember', '{}'), 'stop')], ''],
    [{ choices: [{ message: ask(0, 'a', 'remember', '{}') }] }, '']
  ] as const) {
    const it = await talk(
      t,
      'Ollama',
      (n) => (n === 1 ? (round as Round) : [chunk({ content: 'x' }, 'stop')]),
      {},
      { end }
    )
    await it.run
    assert.equal(it.used.length, 1)
  }
  for (const how of ['model_length', 'error', 'content_filter', 'insufficient_system_resource']) {
    const it = await talk(t, 'Mistral', () => [chunk(ask(0, 'a', 'remember', '{}'), how)])
    await it.run
    assert.deepEqual([how, it.used], [how, []])
  }
  // Nothing more is done once the person stopped it.
  const stop = new AbortController()
  const stopped = await talk(
    t,
    'OpenAI',
    () => [chunk(ask(0, 'a', 'remember', '{}')), chunk(ask(1, 'b', 'remember', '{}'), 'tool_calls')],
    {
      signal: stop.signal,
      tools: {
        version: '',
        list: [{ name: 'remember', description: '', inputSchema: schema }],
        call: async () => {
          stop.abort()
          return 'Kept.'
        }
      }
    }
  )
  await assert.rejects(stopped.run)
  assert.equal(stopped.heard.length, 1)
  assert.equal(stopped.steps().length, 2)
})
test('a call in pieces without a number stays one call', async (t) => {
  const piece = (args: string, more: object = {}, name?: string) =>
    chunk({ tool_calls: [{ ...more, function: { name, arguments: args } }] })
  const it = await talk(t, 'OpenAI compatible', (n) =>
    n === 1
      ? [
          piece('{"te', { id: 'a', type: 'function' }, 'remember'),
          piece('xt":"a"}'),
          piece('{"text":', { id: 'b', type: 'function' }, 'remember'),
          piece('"b"}', { id: 'b' }),
          chunk({}, 'tool_calls')
        ]
      : [chunk({ content: 'x' }, 'stop')]
  )
  await it.run
  assert.deepEqual(it.used, [
    ['remember', { text: 'a' }],
    ['remember', { text: 'b' }]
  ])
})
test('what was used counts, however it ends', async (t) => {
  const round = [chunk(ask(0, 'a', 'remember', '{"text":"a"}'), 'tool_calls'), openUsage(1000, 10)]
  const late = await talk(t, 'Groq', (n) => (n < 4 ? round : { status: 429, text: 'slow' }))
  await assert.rejects(late.run, /HTTP 429/)
  assert.deepEqual(tokens(late.spent.at(-1) as Loose), { input: 3000, output: 30 })
  const endless = await talk(t, 'Groq', () => round)
  await assert.rejects(endless.run, /Too many rounds/)
  assert.deepEqual(tokens(endless.spent.at(-1) as Loose), { input: 12000, output: 120 })
  // Also what the last round told before it broke.
  const broken = await talk(t, 'Anthropic', () => [
    { type: 'message_start', message: { usage: { input_tokens: 5, output_tokens: 1 } } },
    { type: 'error', error: { type: 'overloaded_error' } }
  ])
  await assert.rejects(broken.run, /API error/)
  assert.deepEqual(tokens(broken.spent.at(-1) as Loose), { input: 5, output: 1 })
  const stop = new AbortController()
  const stopped = await talk(t, 'Groq', () => round, {
    signal: stop.signal,
    tools: {
      version: '',
      list: [{ name: 'remember', description: '', inputSchema: schema }],
      call: async () => (stop.abort(), 'Kept.')
    }
  })
  await assert.rejects(stopped.run)
  assert.deepEqual(tokens(stopped.spent.at(-1) as Loose), { input: 1000, output: 10 })
})
test('a model that cannot use tools says so, and another refusal stays what it is', async (t) => {
  for (const [status, text, why] of [
    [400, 'registry.ollama.ai/library/x does not support tools', /Model without tools/],
    [404, 'No endpoints found that support tool use', /Model without tools/],
    [
      400,
      'Function tools with reasoning_effort are not supported for gpt-5.4 in /v1/chat/completions.',
      /Model without tools/
    ],
    [400, "Invalid schema for function 'remember': tools[0] is wrong", /^Error: HTTP 400$/],
    [400, 'max_tokens is too large', /^Error: HTTP 400$/],
    [401, 'no tools for you', /^Error: HTTP 401$/]
  ] as const) {
    const it = await talk(t, 'Ollama', () => ({ status, text }))
    await assert.rejects(it.run, (e: Error) => why.test(String(e)))
  }
})
test('without tools, or with something from outside, nothing is offered and nothing is done', async (t) => {
  for (const more of [{ tools: undefined }, { sealed: true }])
    for (const provider of ['OpenAI', 'Anthropic', 'Google', 'Amazon Bedrock']) {
      const it = await talk(t, provider, () => [chunk(ask(0, 'a', 'remember', '{}'), 'tool_calls')], more)
      await it.run
      const { headers: _, ...body } = it.heard[0]
      assert.deepEqual(
        Object.keys(body).filter((x) => /tool/i.test(x)),
        []
      )
      assert.deepEqual([it.used, it.heard.length], [[], 1])
    }
})
