import { apiLimits } from './limits'
import { z } from 'zod'
import type { AgentOptions, Attachment } from '../../shared/model'
import { loopback } from '../files/workspace.js'
import { apis } from '../../shared/apis'
import { lead } from './attached'
function endpoint(url: string) {
  const parsed = new URL(url)
  if (parsed.username || parsed.password || (!loopback(url) && parsed.protocol !== 'https:'))
    throw Error('HTTPS')
  return url
}
function payload(
  provider: string,
  url: string,
  key: string,
  model: string,
  effort: string,
  prompt: string,
  images: Attachment[]
) {
  if (!model) throw Error('Model ID')
  const headers: Record<string, string> = { 'Content-Type': 'application/json' },
    text = { type: 'text', text: prompt }
  let body: Record<string, unknown>
  if (provider === 'Anthropic') {
    headers['x-api-key'] = key
    headers['anthropic-version'] = '2023-06-01'
    body = {
      model,
      max_tokens: 8192,
      stream: true,
      messages: [
        {
          role: 'user',
          content: [
            text,
            ...images.map((i) => ({
              type: 'image',
              source: { type: 'base64', media_type: i.mime, data: i.data }
            }))
          ]
        }
      ]
    }
  } else if (['Google', 'Vertex AI'].includes(provider)) {
    if (provider === 'Google') headers['x-goog-api-key'] = key
    else headers.Authorization = 'Bearer ' + key
    body = {
      contents: [
        {
          role: 'user',
          parts: [
            { text: prompt },
            ...images.map((i) => ({ inlineData: { mimeType: i.mime, data: i.data } }))
          ]
        }
      ]
    }
  } else if (provider === 'Amazon Bedrock') {
    body = {
      messages: [
        {
          role: 'user',
          content: [
            { text: prompt },
            ...images.map((i) => ({
              image: { format: i.mime!.split('/')[1], source: { bytes: i.data } }
            }))
          ]
        }
      ]
    }
    if (key.startsWith('{')) {
      const { host, pathname, search } = new URL(url)
      require('aws4').sign(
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
    } else headers.Authorization = 'Bearer ' + key
  } else {
    if (provider === 'Azure OpenAI') headers['api-key'] = key
    else if (key) headers.Authorization = 'Bearer ' + key
    body = {
      model,
      stream: true,
      messages: [
        {
          role: 'user',
          content: images.length
            ? [
                text,
                ...images.map((i) => ({
                  type: 'image_url',
                  image_url: { url: 'data:' + i.mime + ';base64,' + i.data }
                }))
              ]
            : prompt
        }
      ]
    }
    if (['OpenAI', 'OpenRouter', 'Groq', 'Azure OpenAI', 'xAI'].includes(provider))
      body.stream_options = { include_usage: true }
    if (effort) body.reasoning_effort = effort
  }
  return { method: 'POST', headers, body: JSON.stringify(body), redirect: 'error' as const }
}
const textPart = z.object({ text: z.string().optional() })
const parts = z.array(textPart)
const usageData = z.record(z.string(), z.unknown())
const streamFrame = z.object({
  type: z.string().optional(),
  error: z.unknown().optional(),
  usage: usageData.nullish(),
  usageMetadata: usageData.optional(),
  message: z.object({ usage: usageData.nullish() }).optional(),
  choices: z
    .array(
      z.object({
        delta: z.object({ content: z.string().nullish(), tool_calls: z.unknown().optional() }).optional(),
        message: z.object({ content: z.string().nullish() }).optional()
      })
    )
    .optional(),
  delta: textPart.optional(),
  content_block: textPart.optional(),
  content: parts.optional(),
  candidates: z.array(z.object({ content: z.object({ parts: parts.optional() }).optional() })).optional(),
  output: z.object({ message: z.object({ content: parts }).optional() }).optional()
})
async function api(options: AgentOptions) {
  const { thread: t, body, images, emit, signal, config, limits } = options
  const { url, key } = config(t.provider)
  if (!url) throw Error('URL')
  const target = endpoint(url.replace('{model}', encodeURIComponent(t.model)))
  const res = await fetch(target, {
    ...payload(t.provider, target, key || '', t.model, t.effort, lead(options, true) + body, images),
    redirect: 'error',
    signal
  })
  limits?.(apiLimits(t.provider, url, res))
  if (!res.ok) throw Error('HTTP ' + res.status)
  const usage = {}
  function parse(raw: unknown) {
    const o = streamFrame.parse(raw)
    if (o.error || o.type === 'error') throw Error('API error')
    Object.assign(usage, o.usage || o.message?.usage || o.usageMetadata)
    const choice = o.choices?.[0],
      tokens =
        choice?.delta?.content ??
        choice?.message?.content ??
        o.delta?.text ??
        o.content_block?.text ??
        (o.candidates?.[0]?.content?.parts || o.output?.message?.content || o.content || [])
          .map((x) => x.text)
          .join('')
    if (tokens) emit(tokens)
    if (choice?.delta?.tool_calls) emit(JSON.stringify(choice.delta.tool_calls), 'tool')
  }
  if (res.headers.get('content-type')?.includes('text/event-stream')) {
    let pending = ''
    for await (const chunk of res.body!.pipeThrough(new TextDecoderStream())) {
      const lines = (pending + chunk).split('\n')
      pending = lines.pop() ?? ''
      for (const line of lines)
        if (line.startsWith('data:') && line.slice(5).trim() !== '[DONE]') parse(JSON.parse(line.slice(5)))
    }
  } else parse(await res.json())
  return { usage }
}
export { api, apis, endpoint, payload }
