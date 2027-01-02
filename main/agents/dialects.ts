import { z } from 'zod'
import type { AgentTools, Attachment } from '../../shared/model'

/**
 * How each kind of service takes a conversation and the tools, and how it answers. What the AI said goes back
 * just as it came: most of them refuse to go on when their own marks are missing.
 */
export type Call = { id?: string; name: string; input: unknown; broken?: boolean }
export type Done = Call & { text: string; failed: boolean }
/** One answer, put together from its pieces. */
type Reading = {
  take: (o: Frame) => void
  /** What it wants to do next. Nothing when the answer was cut off or held back. */
  calls: () => Call[]
  /** The answer as it has to be sent back. */
  said: () => object[]
}
export type Dialect = {
  ask: (prompt: string, images: Attachment[]) => object
  /** What goes into the request besides who is asked. `last` means that it has to answer now. */
  body: (messages: object[], tools?: AgentTools['list'], last?: boolean) => Record<string, unknown>
  read: () => Reading
  results: (done: Done[]) => object[]
  /** Whoever tells things in another form than the rest brings them into this one. */
  heard?: (raw: unknown) => Frame
  /** Where it is asked, when that is not the address the person gave. */
  at?: (url: string) => string
}
const loose = z.record(z.string(), z.unknown())
const pieces = z.array(z.looseObject({ text: z.string().nullish() }))
const wanted = z.array(
  z.looseObject({
    index: z.number().nullish(),
    id: z.string().nullish(),
    function: z.object({ name: z.string().nullish(), arguments: z.string().nullish() }).nullish()
  })
)
const spoken = z.looseObject({
  // Some send a list, where thoughts stand beside the words.
  content: z.union([z.string(), pieces]).nullish(),
  tool_calls: wanted.nullish(),
  reasoning_content: z.string().nullish(),
  reasoning_details: z.array(loose).nullish()
})
export const frame = z.object({
  type: z.string().optional(),
  index: z.number().optional(),
  error: z.unknown().optional(),
  usage: loose.nullish(),
  usageMetadata: loose.optional(),
  message: z.object({ usage: loose.nullish() }).optional(),
  choices: z
    .array(
      z.object({
        delta: spoken.nullish(),
        message: spoken.nullish(),
        finish_reason: z.string().nullish()
      })
    )
    .optional(),
  delta: z
    .looseObject({
      text: z.string().optional(),
      partial_json: z.string().optional(),
      thinking: z.string().optional(),
      signature: z.string().optional(),
      stop_reason: z.string().nullish()
    })
    .optional(),
  content_block: z.looseObject({ type: z.string().optional(), text: z.string().optional() }).optional(),
  content: pieces.optional(),
  candidates: z
    .array(
      z.object({
        content: z.object({ parts: pieces.optional() }).optional(),
        finishReason: z.string().optional()
      })
    )
    .optional(),
  output: z.object({ message: z.looseObject({ content: pieces }).optional() }).optional(),
  stopReason: z.string().optional()
})
/** `ended`: it said itself that nothing more comes. Without any such sign it may have been cut off. */
export type Frame = z.output<typeof frame> & { ended?: boolean; items?: [number, Record<string, unknown>][] }

/** Arguments arrive as text, and sometimes that text is not what it should be. */
function parsed(text: string): Pick<Call, 'input' | 'broken'> {
  try {
    return { input: loose.parse(JSON.parse(text.trim() || '{}')) }
  } catch {
    return { input: {}, broken: true }
  }
}
const words = (list: z.output<typeof pieces> = []) =>
  list
    .filter((x) => x.thought !== true)
    .map((x) => x.text ?? '')
    .join('')

/** What there is to show of a piece, whichever form it has. */
export function textOf(o: Frame) {
  const choice = o.choices?.[0]
  const said = choice?.delta?.content ?? choice?.message?.content
  return typeof said === 'string'
    ? said
    : (o.delta?.text ??
        o.content_block?.text ??
        words(said ?? o.candidates?.[0]?.content?.parts ?? o.output?.message?.content ?? o.content))
}
const anthropic: Dialect = {
  ask: (prompt, images) => ({
    role: 'user',
    content: [
      { type: 'text', text: prompt },
      ...images.map((i) => ({
        type: 'image',
        source: { type: 'base64', media_type: i.mime, data: i.data }
      }))
    ]
  }),
  body: (messages, tools, last) => ({
    messages,
    ...(tools && {
      tools: tools.map((x) => ({ name: x.name, description: x.description, input_schema: x.inputSchema })),
      ...(last && { tool_choice: { type: 'none' } })
    })
  }),
  read() {
    const blocks: Record<string, unknown>[] = []
    const asked = new Map<number, string>()
    let stopped = ''
    const inputs = () =>
      blocks.flatMap((x, i) => (x.type === 'tool_use' ? [{ x, ...parsed(asked.get(i) ?? '') }] : []))
    return {
      take({ index = 0, delta, content_block: begun }) {
        if (begun) blocks[index] = { ...begun }
        const block = blocks[index]
        if (block && delta)
          for (const key of ['text', 'thinking', 'signature'] as const)
            if (delta[key] !== undefined) block[key] = String(block[key] ?? '') + delta[key]
        if (delta?.partial_json) asked.set(index, (asked.get(index) ?? '') + delta.partial_json)
        stopped = delta?.stop_reason ?? stopped
      },
      calls: () =>
        stopped === 'tool_use'
          ? inputs().map(({ x, ...rest }) => ({ id: String(x.id), name: String(x.name), ...rest }))
          : [],
      said() {
        for (const { x, input } of inputs()) x.input = input
        // It does not take back words that are empty.
        return [{ role: 'assistant', content: blocks.filter((x) => x && (x.type !== 'text' || x.text)) }]
      }
    }
  },
  results: (done) => [
    {
      role: 'user',
      content: done.map((x) => ({
        type: 'tool_result',
        tool_use_id: x.id,
        content: x.text,
        ...(x.failed && { is_error: true })
      }))
    }
  ]
}
const google: Dialect = {
  ask: (prompt, images) => ({
    role: 'user',
    parts: [{ text: prompt }, ...images.map((i) => ({ inlineData: { mimeType: i.mime, data: i.data } }))]
  }),
  body: (contents, tools, last) => ({
    contents,
    ...(tools && {
      tools: [
        {
          functionDeclarations: tools.map((x) => ({
            name: x.name,
            description: x.description,
            parametersJsonSchema: x.inputSchema
          }))
        }
      ],
      ...(last && { toolConfig: { functionCallingConfig: { mode: 'NONE' } } })
    })
  }),
  read() {
    const parts: z.output<typeof pieces> = []
    let stopped = ''
    return {
      take({ candidates }) {
        const [first] = candidates ?? []
        const list = first?.content?.parts ?? []
        stopped = first?.finishReason ?? stopped
        // A mark may come alone, with words that are empty. It belongs to what came before.
        parts.push(...list.filter((x) => x.text !== '' || Object.keys(x).length > 1))
      },
      calls: () =>
        stopped === 'STOP'
          ? parts.flatMap((x) => {
              const found = z
                .object({ id: z.string().optional(), name: z.string(), args: loose.default({}) })
                .safeParse(x.functionCall)
              return found.success
                ? [{ id: found.data.id, name: found.data.name, input: found.data.args }]
                : []
            })
          : [],
      said: () => [{ role: 'model', parts }]
    }
  },
  results: (done) => [
    {
      role: 'user',
      parts: done.map(({ id, name, text, failed }) => ({
        functionResponse: { ...(id && { id }), name, response: { [failed ? 'error' : 'output']: text } }
      }))
    }
  ]
}
const bedrock: Dialect = {
  ask: (prompt, images) => ({
    role: 'user',
    content: [
      { text: prompt },
      ...images.map((i) => ({ image: { format: i.mime!.split('/')[1], source: { bytes: i.data } } }))
    ]
  }),
  // It knows no way to forbid them once they were used. What it still asks for then is not done.
  body: (messages, tools) => ({
    messages,
    ...(tools && {
      toolConfig: {
        tools: tools.map((x) => ({
          toolSpec: { name: x.name, description: x.description, inputSchema: { json: x.inputSchema } }
        }))
      }
    })
  }),
  read() {
    let message: { content: z.output<typeof pieces> } = { content: [] }
    let stopped: string | undefined
    return {
      take({ output, stopReason }) {
        message = output?.message ?? message
        stopped = stopReason
      },
      calls: () =>
        stopped === 'tool_use'
          ? message.content.flatMap((x) => {
              const found = z
                .object({ toolUseId: z.string(), name: z.string(), input: z.unknown() })
                .safeParse(x.toolUse)
              return found.success
                ? [{ id: found.data.toolUseId, name: found.data.name, input: found.data.input ?? {} }]
                : []
            })
          : [],
      said: () => [{ role: 'assistant', ...message }]
    }
  },
  results: (done) => [
    {
      role: 'user',
      content: done.map(({ id, text, failed }) => ({
        toolResult: { toolUseId: id, content: [{ text }], status: failed ? 'error' : 'success' }
      }))
    }
  ]
}
/** How those of the form most others took over say that something is missing. */
const cut = /length|max|filter|error|insufficient|safety/i
/** The form most others took over. `thoughts` have to be sent back to those who ask for them, and to no others. */
const open = (thoughts: boolean): Dialect => ({
  ask: (prompt, images) => ({
    role: 'user',
    content: images.length
      ? [
          { type: 'text', text: prompt },
          ...images.map((i) => ({
            type: 'image_url',
            image_url: { url: 'data:' + i.mime + ';base64,' + i.data }
          }))
        ]
      : prompt
  }),
  body: (messages, tools, last) => ({
    messages,
    ...(tools && {
      tools: tools.map((x) => ({
        type: 'function',
        function: { name: x.name, description: x.description, parameters: x.inputSchema }
      })),
      ...(last && { tool_choice: 'none' })
    })
  }),
  read() {
    type Wanted = { id: string; rest: object; name: string; input: string }
    const list: Wanted[] = []
    const at = new Map<number, Wanted>()
    const details: object[] = []
    let text = ''
    let thought = ''
    let stopped = ''
    let whole = false
    return {
      take({ choices, ended }) {
        const [first] = choices ?? []
        const piece = first?.delta ?? first?.message
        stopped = first?.finish_reason ?? stopped
        whole ||= !!ended
        if (!piece) return
        for (const { index, id, function: f, ...rest } of piece.tool_calls ?? []) {
          // Some count every call as the first one, and tell them apart by their names alone. Some do not
          // count at all, and then a piece without a name belongs to the call before it.
          let call = index != null ? at.get(index) : id ? list.find((x) => x.id === id) : list.at(-1)
          if (!call || (id && call.id && id !== call.id)) {
            call = { id: id ?? '', rest, name: '', input: '' }
            list.push(call)
            if (index != null) at.set(index, call)
          }
          call.id ||= id ?? ''
          call.name ||= f?.name ?? ''
          call.input += f?.arguments ?? ''
        }
        thought += piece.reasoning_content ?? ''
        details.push(...(piece.reasoning_details ?? []))
        text += typeof piece.content === 'string' ? piece.content : words(piece.content ?? undefined)
      },
      calls() {
        if (stopped ? cut.test(stopped) : !whole) return []
        list.forEach((x, i) => (x.id ||= 'call' + String(i).padStart(5, '0')))
        return list.map((x) => ({ id: x.id, name: x.name, ...parsed(x.input) }))
      },
      said: () => [
        {
          role: 'assistant',
          content: text || null,
          ...(thoughts && thought && { reasoning_content: thought }),
          ...(thoughts && details.length && { reasoning_details: details }),
          tool_calls: list.map((x) => ({
            type: 'function',
            ...x.rest,
            id: x.id,
            function: { name: x.name, arguments: parsed(x.input).broken ? '{}' : x.input || '{}' }
          }))
        }
      ]
    }
  },
  results: (done) => done.map((x) => ({ role: 'tool', tool_call_id: x.id, content: x.text }))
})
const reply = z.looseObject({
  output: z.array(loose).nullish(),
  usage: loose.nullish(),
  status: z.string().nullish()
})
const told = z.looseObject({
  type: z.string().optional(),
  delta: z.unknown().optional(),
  output_index: z.number().optional(),
  item: loose.optional(),
  response: reply.optional()
})
const asked = z.object({
  type: z.literal('function_call'),
  call_id: z.string(),
  name: z.string(),
  arguments: z.string()
})
const talks = (url: string) => /\/(?:chat\/completions|responses)\/?$/.test(url)
/**
 * The Responses API of OpenAI, the only one in which its newer models can use tools.
 */
const responses: Dialect = {
  at: (url) => url.replace(/\/chat\/completions\/?$/, '/responses'),
  ask: (prompt, images) => ({
    role: 'user',
    content: images.length
      ? [
          { type: 'input_text', text: prompt },
          ...images.map((i) => ({
            type: 'input_image',
            image_url: 'data:' + i.mime + ';base64,' + i.data,
            detail: 'auto'
          }))
        ]
      : prompt
  }),
  body: (input, tools, last) => ({
    input,
    // Nothing of it stays there, so the thoughts come along, sealed, and go back with the rest.
    store: false,
    ...(tools && {
      tools: tools.map((x) => ({
        type: 'function',
        name: x.name,
        description: x.description,
        parameters: x.inputSchema,
        strict: false
      })),
      ...(last && { tool_choice: 'none' })
    })
  }),
  heard(raw) {
    const o = told.parse(raw)
    const numbered = (list: Record<string, unknown>[] | null | undefined) =>
      (list ?? []).map((x, i): [number, Record<string, unknown>] => [i, x])
    // Without a stream it is the answer itself.
    const whole = o.type === undefined ? reply.parse(raw) : undefined
    const { usage, output } = whole ?? o.response ?? {}
    if (whole) {
      const content = (output ?? []).flatMap((x) => (Array.isArray(x.content) ? x.content : []))
      return {
        usage,
        content: pieces.parse(content),
        items: numbered(output),
        ended: whole.status === 'completed',
        ...(whole.status === 'failed' && { type: 'error' })
      }
    }
    switch (o.type) {
      case 'response.output_text.delta':
      case 'response.refusal.delta':
        return { delta: { text: String(o.delta ?? '') } }
      case 'response.output_item.done':
        return { items: o.item && [[o.output_index ?? 0, o.item]] }
      case 'response.completed':
        return { usage, items: numbered(output), ended: true }
      case 'response.incomplete':
        return { usage }
      case 'response.failed':
      case 'error':
        return { usage, type: 'error' }
      default:
        return {}
    }
  },
  read() {
    const items = new Map<number, Record<string, unknown>>()
    let whole = false
    const list = () => [...items].sort(([a], [b]) => a - b).map(([, x]) => x)
    return {
      take(o) {
        for (const [i, x] of o.items ?? []) items.set(i, x)
        whole ||= !!o.ended
      },
      calls: () =>
        whole
          ? list().flatMap((x) => {
              const found = asked.safeParse(x)
              return found.success
                ? [{ id: found.data.call_id, name: found.data.name, ...parsed(found.data.arguments) }]
                : []
            })
          : [],
      said: list
    }
  },
  results: (done) => done.map((x) => ({ type: 'function_call_output', call_id: x.id, output: x.text }))
}
/** `tools`: it is given some. That decides in which form OpenAI has to be asked. */
export function dialect(provider: string, url = '', tools = false): Dialect {
  if (provider === 'OpenAI' && tools && talks(url)) return responses
  if (provider === 'Anthropic') return anthropic
  if (['Google', 'Vertex AI'].includes(provider)) return google
  if (provider === 'Amazon Bedrock') return bedrock
  return open(['DeepSeek', 'OpenRouter', 'OpenAI compatible'].includes(provider))
}
