import { release } from '../../shared/identity'
import { z } from 'zod'
import { endpoint } from '../agents/api'
import type { tool } from '../../core/playbooks/library'

const envelope = z.object({ jsonrpc: z.literal('2.0'), id: z.number(), result: z.unknown() })
const request = z.strictObject({
  name: z.string().min(1),
  arguments: z.record(z.string(), z.unknown()).default({})
})
const catalog = z.object({ tools: z.array(z.object({ name: z.string() })) })
const version = '2025-06-18'
const limit = 512000

async function content(response: Response, id?: number) {
  const reader = response.body?.getReader()
  if (!reader) return ''
  let bytes = 0
  const decoder = new TextDecoder()
  let text = ''
  const events = id !== undefined && response.headers.get('content-type')?.startsWith('text/event-stream')
  try {
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      bytes += chunk.value.byteLength
      if (bytes > limit) throw Error('Response too large')
      text += decoder.decode(chunk.value, { stream: true })
      if (!events) continue
      const messages = text.split(/\r?\n\r?\n/)
      text = messages.pop() || ''
      for (const message of messages) {
        const data = message
          .split(/\r?\n/)
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trimStart())
          .join('\n')
        if (data && envelope.safeParse(JSON.parse(data)).data?.id === id) return data
      }
    }
    return text + decoder.decode()
  } finally {
    await reader.cancel()
  }
}

type RemoteTool = Exclude<z.output<typeof tool>, { kind: 'stdio' }>
export async function runRemote(spec: RemoteTool, key: string, input: string) {
  const target = endpoint(spec.url)
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream'
  }
  if (key) headers.Authorization = 'Bearer ' + key
  const signal = AbortSignal.timeout(15000)
  async function send(body: string, method = 'POST') {
    const response = await fetch(target, {
      body: method === 'GET' ? undefined : body,
      method,
      signal,
      headers,
      redirect: 'error'
    })
    if (!response.ok) {
      await response.body?.cancel()
      throw Error('HTTP ' + response.status)
    }
    return response
  }
  const visible = (text: string) => (key ? text.replaceAll(key, '…') : text).slice(0, 32000)
  if (spec.kind === 'http') return visible(await content(await send(input, spec.method)))
  async function call(id: number, method: string, params: object) {
    const response = await send(JSON.stringify({ jsonrpc: '2.0', id, method, params }))
    const session = response.headers.get('mcp-session-id')
    if (id === 1 && session) headers['Mcp-Session-Id'] = session
    const value = envelope.parse(JSON.parse(await content(response, id)))
    if (value.id !== id || value.result === undefined) throw Error('MCP')
    return value.result
  }
  const init = await call(1, 'initialize', {
    protocolVersion: version,
    capabilities: {},
    clientInfo: { name: 'Shikaki', version: release }
  })
  z.object({ protocolVersion: z.literal(version) }).parse(init)
  headers['MCP-Protocol-Version'] = version
  const ready = await send(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }))
  await ready.body?.cancel()
  const tools = await call(2, 'tools/list', {})
  if (!input.trim() || input.trim() === '*') return visible(JSON.stringify(tools, null, 2))
  const selected = request.parse(JSON.parse(input))
  if (!catalog.parse(tools).tools.some((item) => item.name === selected.name)) throw Error('Tool')
  const result = await call(3, 'tools/call', selected)
  return visible(JSON.stringify(result, null, 2))
}
