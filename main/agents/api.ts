import { apiLimits } from './limits'
import type { AgentOptions, Thread } from '../../shared/model'
import { loopback } from '../files/workspace.js'
import { apis } from '../../shared/apis'
import { lead } from './attached'
import { dialect, frame, textOf, type Call, type Done, type Frame } from './dialects'
function endpoint(url: string) {
  const parsed = new URL(url)
  if (parsed.username || parsed.password || (!loopback(url) && parsed.protocol !== 'https:'))
    throw Error('HTTPS')
  return url
}
/** How often an AI may use the tools before it has to answer, and how many of them at once. */
const most = { rounds: 12, calls: 20 }
function payload(
  { provider, model, effort }: Pick<Thread, 'provider' | 'model' | 'effort'>,
  url: string,
  key: string,
  said: Record<string, unknown>
) {
  if (!model) throw Error('Model ID')
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  let body = said
  if (provider === 'Anthropic') {
    headers['x-api-key'] = key
    headers['anthropic-version'] = '2023-06-01'
    body = { model, max_tokens: 8192, stream: true, ...said }
  } else if (provider === 'Google') headers['x-goog-api-key'] = key
  else if (provider === 'Vertex AI') headers.Authorization = 'Bearer ' + key
  else if (provider === 'Amazon Bedrock') {
    if (key.startsWith('{')) {
      const { host, pathname, search } = new URL(url)
      const signed = require('aws4').sign(
        {
          service: 'bedrock',
          region: host.split('.')[1],
          method: 'POST',
          host,
          path: pathname + search,
          body: JSON.stringify(body),
          headers
        },
        JSON.parse(key)
      )
      // It signs a copy. The address and the length are written again when it is sent.
      const { Host: _, 'Content-Length': __, ...rest } = signed.headers
      Object.assign(headers, rest)
    } else headers.Authorization = 'Bearer ' + key
  } else {
    if (provider === 'Azure OpenAI') headers['api-key'] = key
    else if (key) headers.Authorization = 'Bearer ' + key
    body = { model, stream: true, ...said }
    if ('input' in said) {
      if (effort) body.reasoning = { effort }
    } else {
      if (['OpenAI', 'OpenRouter', 'Groq', 'Azure OpenAI', 'xAI'].includes(provider))
        body.stream_options = { include_usage: true }
      if (effort) body.reasoning_effort = effort
    }
  }
  return { method: 'POST', headers, body: JSON.stringify(body), redirect: 'error' as const }
}
/** `own`: its form has a word of its own for the end, and the line that only closes a stream does not count. */
async function* frames(res: Response, heard: (raw: unknown) => Frame, own: boolean): AsyncGenerator<Frame> {
  if (!res.headers.get('content-type')?.includes('text/event-stream')) {
    // What comes in one piece is all there is, unless it says otherwise.
    yield { ended: true, ...heard(await res.json()) }
    return
  }
  let pending = ''
  for await (const chunk of res.body!.pipeThrough(new TextDecoderStream())) {
    const lines = (pending + chunk).split('\n')
    pending = lines.pop() ?? ''
    for (const line of lines) {
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      yield data === '[DONE]' ? { ended: !own } : heard(JSON.parse(data))
    }
  }
}
/** Not every model can use tools. What else may be wrong with them is another matter. */
const toolless = (why: string) =>
  /\b(?:tools?|function.?call\w*)\b/i.test(why) &&
  /not (?:support|enabled|available)|n[’']t support|unsupported|no endpoints found/i.test(why) &&
  !/schema/i.test(why)
async function api(options: AgentOptions) {
  const { thread: t, body, images, emit, signal, config, limits } = options
  // What came from outside gets none of the tools, however it was put.
  const tools = options.sealed ? undefined : options.tools
  const { url, key } = config(t.provider)
  if (!url) throw Error('URL')
  const target = endpoint(url.replace('{model}', encodeURIComponent(t.model)))
  const way = dialect(t.provider, target, !!tools)
  const at = way.at?.(target) ?? target
  const heard = way.heard ?? ((raw: unknown) => frame.parse(raw))
  const messages = [way.ask(lead(options, true) + body, images)]
  const usage: Record<string, unknown> = {}
  let steps = 0
  /** Uses one tool, and shows it the way the steps of every other agent are shown. */
  async function use(call: Call): Promise<Done> {
    signal.throwIfAborted()
    const step = { id: 'step' + ++steps, name: 'mcp__shikaki__' + call.name, input: call.input }
    emit(JSON.stringify({ ...step, status: 'running' }), 'tool')
    let text: string
    let failed = false
    try {
      if (call.broken) throw Error('The arguments were not valid JSON.')
      const said = await tools!.call(call.name, call.input)
      text = (typeof said === 'string' ? said : said.text) || 'Done.'
    } catch (e) {
      text = e instanceof Error ? e.message : String(e)
      failed = true
    }
    emit(JSON.stringify({ ...step, output: text, status: failed ? 'failed' : 'completed' }), 'tool')
    return { ...call, text, failed }
  }
  for (let round = 1; ; round++) {
    const last = round === most.rounds
    const res = await fetch(at, {
      ...payload(t, at, key || '', way.body(messages, tools?.list, last)),
      redirect: 'error',
      signal
    })
    limits?.(apiLimits(t.provider, url, res))
    if (!res.ok) {
      // Not every model can use tools, and a bot without them could keep nothing.
      const why = tools && round === 1 && [400, 404, 422].includes(res.status) ? await res.text() : ''
      throw Error(toolless(why) ? 'Model without tools' : 'HTTP ' + res.status)
    }
    const reading = way.read()
    const spent: Record<string, unknown> = {}
    let spoke = false
    try {
      for await (const o of frames(res, heard, !!way.heard)) {
        Object.assign(spent, o.usage || o.message?.usage || o.usageMetadata)
        if (o.error || o.type === 'error') throw Error('API error')
        reading.take(o)
        const text = textOf(o)
        if (text) emit(text)
        spoke ||= !!text
      }
    } finally {
      // Every round is paid for, so every round counts, also when it breaks off.
      for (const [name, n] of Object.entries(spent)) {
        const before = usage[name]
        usage[name] = typeof n === 'number' && typeof before === 'number' ? before + n : n
      }
      if (Object.keys(spent).length) options.used?.({ ...usage })
    }
    const calls = tools ? reading.calls() : []
    if (!calls.length) return { usage }
    if (last) {
      if (spoke) return { usage }
      throw Error('Too many rounds')
    }
    messages.push(...reading.said())
    const done: Done[] = []
    for (const [i, call] of calls.entries())
      done.push(
        i < most.calls
          ? await use(call)
          : { ...call, text: 'Too many at once. This one was not done.', failed: true }
      )
    signal.throwIfAborted()
    if (round === most.rounds - 1) done.at(-1)!.text += '\n\n(You used the tools often enough. Answer now.)'
    messages.push(...way.results(done))
  }
}
export { api, apis, endpoint, payload }
