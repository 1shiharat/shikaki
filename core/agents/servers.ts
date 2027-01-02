import { z } from 'zod'

const MAX_PASTE = 200000
const MAX_COMMAND = 1000
const MAX_ARGS = 100
const MAX_ARG = 4000
const MAX_MAP = 50
const MAX_VALUE = 8000

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
const ENV_KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/
const HEADER_KEY_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/
const BAD_CONTROL_RE = /[\x00-\x08\x0a-\x1f\x7f]/
const ANY_CONTROL_RE = /[\x00-\x1f\x7f]/

const LOCAL_HTTP_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

export const serverName: z.ZodString = z
  .string()
  .regex(NAME_RE, 'Invalid server name')
  .refine((value) => value.toLowerCase() !== 'shikaki', 'Reserved server name')

export type ServerPlan =
  | { kind: 'program'; command: string; args: string[]; env: Record<string, string> }
  | { kind: 'url'; url: string; transport: 'http' | 'sse'; headers: Record<string, string> }

export type FailWhy = 'form' | 'secretUrl' | 'plain'

function checkUrl(raw: string): { ok: true; url: string } | { ok: false; why: FailWhy } {
  if (!raw || raw.length > MAX_VALUE || ANY_CONTROL_RE.test(raw)) return { ok: false, why: 'form' }
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    return { ok: false, why: 'form' }
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return { ok: false, why: 'form' }
  if (!parsed.hostname) return { ok: false, why: 'form' }
  if (parsed.username !== '' || parsed.password !== '') return { ok: false, why: 'secretUrl' }
  if (parsed.protocol === 'http:' && !LOCAL_HTTP_HOSTS.has(parsed.hostname.toLowerCase()))
    return { ok: false, why: 'plain' }
  return { ok: true, url: raw }
}

const cleanText = (max: number) =>
  z
    .string()
    .max(max)
    .refine((value) => !BAD_CONTROL_RE.test(value), 'Control characters are not allowed')

const boundedRecord = (keyPattern: RegExp) =>
  z
    .record(z.string().regex(keyPattern), cleanText(MAX_VALUE))
    .refine((map) => Object.keys(map).length <= MAX_MAP, 'Too many entries')

const programPlan = z.strictObject({
  kind: z.literal('program'),
  command: cleanText(MAX_COMMAND).refine((value) => value.trim().length > 0, 'Command is required'),
  args: z.array(cleanText(MAX_ARG)).max(MAX_ARGS),
  env: boundedRecord(ENV_KEY_RE)
})

const urlPlan = z.strictObject({
  kind: z.literal('url'),
  url: z.string().refine((value) => checkUrl(value).ok, 'Invalid server URL'),
  transport: z.enum(['http', 'sse']),
  headers: boundedRecord(HEADER_KEY_RE)
})

export const serverPlan: z.ZodType<ServerPlan> = z.discriminatedUnion('kind', [programPlan, urlPlan])

export type Found = { name: string; plan: ServerPlan; note?: 'renamed' }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function fitName(raw: string, used: Set<string>, hadName: boolean): { name: string; renamed: boolean } {
  const valid = NAME_RE.test(raw) && raw.toLowerCase() !== 'shikaki'
  let base = valid
    ? raw
    : raw
        .replace(/[^A-Za-z0-9_-]+/g, '-')
        .replace(/^[^A-Za-z0-9]+/, '')
        .replace(/-+$/, '')
        .slice(0, 64)
  if (!base) base = 'server'
  let candidate = base
  if (candidate.toLowerCase() === 'shikaki' || used.has(candidate)) {
    let n = 2
    while (true) {
      const suffix = '-' + n
      candidate = base.slice(0, 64 - suffix.length) + suffix
      if (!used.has(candidate) && candidate.toLowerCase() !== 'shikaki') break
      n++
    }
  }
  used.add(candidate)
  const renamed = hadName ? candidate !== raw : candidate !== base
  return { name: candidate, renamed }
}

function nameFromCommand(command: string): string {
  const trimmed = command.trim()
  const base = trimmed.split(/[\\/]/).pop() || trimmed
  return base.replace(/\.(?:exe|cmd|bat|ps1|sh|mjs|cjs|js|py)$/i, '') || 'server'
}

function nameFromUrl(raw: string): string {
  try {
    const host = new URL(raw).hostname.replace(/^\[|\]$/g, '').replace(/^www\./i, '')
    return host || 'server'
  } catch {
    return 'server'
  }
}

function readStringMap(
  raw: unknown,
  keyPattern: RegExp
): { ok: true; value: Record<string, string> } | { ok: false } {
  if (raw === undefined) return { ok: true, value: {} }
  if (!isRecord(raw)) return { ok: false }
  const entries = Object.entries(raw)
  if (entries.length > MAX_MAP) return { ok: false }
  const pairs: [string, string][] = []
  for (const [k, v] of entries) {
    if (typeof v !== 'string') return { ok: false }
    if (!keyPattern.test(k) || v.length > MAX_VALUE || BAD_CONTROL_RE.test(v)) return { ok: false }
    pairs.push([k, v])
  }
  return { ok: true, value: Object.fromEntries(pairs) }
}

function readTransport(
  raw: Record<string, unknown>
): { ok: true; value?: 'stdio' | 'http' | 'sse' } | { ok: false } {
  const types: ('stdio' | 'http' | 'sse')[] = []
  for (const key of ['type', 'transport'] as const) {
    if (!Object.hasOwn(raw, key) || raw[key] === undefined) continue
    const val = raw[key]
    if (val === 'stdio' || val === 'http' || val === 'sse') types.push(val)
    else if (val === 'streamable-http') types.push('http')
    else return { ok: false }
  }
  if (types.length === 2 && types[0] !== types[1]) return { ok: false }
  return { ok: true, value: types[0] }
}

function readUrlField(raw: Record<string, unknown>): { ok: true; value?: string } | { ok: false } {
  const urls: string[] = []
  for (const key of ['url', 'serverUrl', 'httpUrl'] as const) {
    if (!Object.hasOwn(raw, key) || raw[key] === undefined) continue
    if (typeof raw[key] !== 'string') return { ok: false }
    urls.push(raw[key])
  }
  if (urls.length > 1 && new Set(urls).size > 1) return { ok: false }
  return { ok: true, value: urls[0] }
}

function parseEntry(
  raw: unknown
): { ok: true; plan: ServerPlan; fallbackName: string } | { ok: false; why: FailWhy } {
  if (!isRecord(raw)) return { ok: false, why: 'form' }
  const transport = readTransport(raw)
  if (!transport.ok) return { ok: false, why: 'form' }

  const hasCommand = Object.hasOwn(raw, 'command') && raw.command !== undefined
  const urlField = readUrlField(raw)
  if (!urlField.ok) return { ok: false, why: 'form' }
  const hasUrl = urlField.value !== undefined

  if (hasCommand && hasUrl) return { ok: false, why: 'form' }

  if (transport.value === 'stdio' || (!transport.value && hasCommand)) {
    if (!hasCommand || typeof raw.command !== 'string') return { ok: false, why: 'form' }
    if (raw.headers !== undefined || raw.http_headers !== undefined) return { ok: false, why: 'form' }
    const command = raw.command
    if (command.trim().length === 0 || command.length > MAX_COMMAND || BAD_CONTROL_RE.test(command))
      return { ok: false, why: 'form' }
    let args: string[] = []
    if (raw.args !== undefined) {
      if (!Array.isArray(raw.args) || raw.args.length > MAX_ARGS) return { ok: false, why: 'form' }
      args = []
      for (const item of raw.args) {
        if (typeof item !== 'string' || item.length > MAX_ARG || BAD_CONTROL_RE.test(item))
          return { ok: false, why: 'form' }
        args.push(item)
      }
    }
    const env = readStringMap(raw.env, ENV_KEY_RE)
    if (!env.ok) return { ok: false, why: 'form' }
    const plan: ServerPlan = { kind: 'program', command, args, env: env.value }
    if (!serverPlan.safeParse(plan).success) return { ok: false, why: 'form' }
    return { ok: true, plan, fallbackName: nameFromCommand(command) }
  }

  if (transport.value === 'http' || transport.value === 'sse' || hasUrl) {
    if (urlField.value === undefined) return { ok: false, why: 'form' }
    if (raw.args !== undefined || raw.env !== undefined) return { ok: false, why: 'form' }
    const checked = checkUrl(urlField.value.trim())
    if (!checked.ok) return { ok: false, why: checked.why }
    const hasHeaders = Object.hasOwn(raw, 'headers') && raw.headers !== undefined
    const hasHttpHeaders = Object.hasOwn(raw, 'http_headers') && raw.http_headers !== undefined
    if (hasHeaders && hasHttpHeaders) return { ok: false, why: 'form' }
    const headers = readStringMap(hasHeaders ? raw.headers : raw.http_headers, HEADER_KEY_RE)
    if (!headers.ok) return { ok: false, why: 'form' }
    const plan: ServerPlan = {
      kind: 'url',
      url: checked.url,
      transport: transport.value === 'sse' ? 'sse' : 'http',
      headers: headers.value
    }
    if (!serverPlan.safeParse(plan).success) return { ok: false, why: 'form' }
    return { ok: true, plan, fallbackName: nameFromUrl(checked.url) }
  }

  return { ok: false, why: 'form' }
}

/** Reads a map of named MCP server objects into validated plans, renaming invalid or colliding names. */
export function readServerMap(entries: Record<string, unknown>): {
  found: Found[]
  failed: { name: string; why: FailWhy }[]
} {
  const found: Found[] = []
  const failed: { name: string; why: FailWhy }[] = []
  const used = new Set<string>()
  for (const [rawName, entry] of Object.entries(entries)) {
    const parsed = parseEntry(entry)
    if (!parsed.ok) {
      failed.push({ name: rawName, why: parsed.why })
      continue
    }
    const fitted = fitName(rawName, used, true)
    found.push(
      fitted.renamed
        ? { name: fitted.name, plan: parsed.plan, note: 'renamed' }
        : { name: fitted.name, plan: parsed.plan }
    )
  }
  return { found, failed }
}

/** Strips line/block comments and trailing commas from JSON text while preserving string literals. */
function parseJsonc(text: string): { ok: true; value: unknown } | { ok: false } {
  let noComments = ''
  let inString = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inString) {
      noComments += ch
      if (ch === '\\') {
        if (i + 1 >= text.length) return { ok: false }
        noComments += text[++i]
      } else if (ch === '"') {
        inString = false
      }
      continue
    }
    if (ch === '"') {
      inString = true
      noComments += ch
    } else if (ch === '/' && text[i + 1] === '/') {
      i += 2
      while (i < text.length && text[i] !== '\n') i++
      if (i < text.length) noComments += '\n'
    } else if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2)
      if (end === -1) return { ok: false }
      noComments += ' '
      i = end + 1
    } else {
      noComments += ch
    }
  }
  if (inString) return { ok: false }

  let cleaned = ''
  inString = false
  for (let i = 0; i < noComments.length; i++) {
    const ch = noComments[i]
    if (inString) {
      cleaned += ch
      if (ch === '\\') {
        if (i + 1 >= noComments.length) return { ok: false }
        cleaned += noComments[++i]
      } else if (ch === '"') {
        inString = false
      }
      continue
    }
    if (ch === '"') {
      inString = true
      cleaned += ch
    } else if (ch === ',') {
      let j = i + 1
      while (
        j < noComments.length &&
        (noComments[j] === ' ' || noComments[j] === '\t' || noComments[j] === '\r' || noComments[j] === '\n')
      )
        j++
      if (noComments[j] !== '}' && noComments[j] !== ']') cleaned += ch
    } else {
      cleaned += ch
    }
  }

  try {
    return { ok: true, value: JSON.parse(cleaned) }
  } catch {
    return { ok: false }
  }
}

function looksLikeSingleServer(obj: Record<string, unknown>): boolean {
  for (const key of ['command', 'url', 'serverUrl', 'httpUrl'] as const) {
    if (Object.hasOwn(obj, key) && !isRecord(obj[key])) return true
  }
  return false
}

function splitShellLines(text: string): { ok: true; lines: string[] } | { ok: false } {
  const lines: string[] = []
  let current = ''
  let quote: '' | "'" | '"' = ''
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quote === "'") {
      current += ch
      if (ch === "'") quote = ''
      continue
    }
    if (ch === '\\') {
      if (text[i + 1] === '\n') {
        i++
        continue
      }
      if (text[i + 1] === '\r' && text[i + 2] === '\n') {
        i += 2
        continue
      }
      if (i + 1 >= text.length) return { ok: false }
      current += ch + text[++i]
      continue
    }
    if (quote === '"') {
      current += ch
      if (ch === '"') quote = ''
      continue
    }
    if (ch === "'" || ch === '"') {
      quote = ch
      current += ch
    } else if (ch === '\n' || ch === '\r') {
      if (current.trim()) lines.push(current)
      current = ''
    } else {
      current += ch
    }
  }
  if (quote !== '') return { ok: false }
  if (current.trim()) lines.push(current)
  return { ok: true, lines }
}

function splitShellWords(line: string): { ok: true; words: string[] } | { ok: false } {
  const words: string[] = []
  let current = ''
  let active = false
  let quote: '' | "'" | '"' = ''

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quote === "'") {
      if (ch === "'") {
        quote = ''
      } else {
        current += ch
      }
      continue
    }
    if (quote === '"') {
      if (ch === '"') {
        quote = ''
      } else if (ch === '\\') {
        if (i + 1 >= line.length) return { ok: false }
        const next = line[++i]
        // POSIX double-quote backslash only escapes $, `, ", \, and newline.
        if (next === '$' || next === '`' || next === '"' || next === '\\') current += next
        else current += '\\' + next
      } else if (ch === '$' || ch === '`') {
        return { ok: false }
      } else {
        current += ch
      }
      continue
    }
    if (ch === ' ' || ch === '\t') {
      if (active) {
        words.push(current)
        current = ''
        active = false
      }
      continue
    }
    if (ch === "'" || ch === '"') {
      quote = ch
      active = true
      continue
    }
    if (ch === '\\') {
      if (i + 1 >= line.length) return { ok: false }
      current += line[++i]
      active = true
      continue
    }
    if (ch === '$' || ch === '`' || ch === ';' || ch === '|' || ch === '&' || ch === '<' || ch === '>')
      return { ok: false }
    current += ch
    active = true
  }

  if (quote !== '') return { ok: false }
  if (active) words.push(current)
  return { ok: true, words }
}

function parseKeyValue(raw: string, sep: '=' | ':'): { key: string; value: string } | null {
  const idx = raw.indexOf(sep)
  if (idx <= 0) return null
  const key = sep === ':' ? raw.slice(0, idx).trim() : raw.slice(0, idx)
  const value = sep === ':' ? raw.slice(idx + 1).trim() : raw.slice(idx + 1)
  return { key, value }
}

function parseClaudeAdd(
  words: string[]
): { ok: true; name: string; plan: ServerPlan } | { ok: false; name: string; why: FailWhy } {
  let transport: 'stdio' | 'http' | 'sse' | undefined
  const envPairs: [string, string][] = []
  const headerPairs: [string, string][] = []
  let name: string | undefined
  let target: string | undefined
  let restArgs: string[] = []
  let afterDoubleDash = false

  const takeValue = (i: number, inline?: string): { value: string; next: number } | null => {
    if (inline !== undefined) return { value: inline, next: i }
    if (i + 1 >= words.length) return null
    return { value: words[i + 1], next: i + 1 }
  }

  const readFlag = (i: number): { ok: true; next: number } | { ok: false } | null => {
    const word = words[i]
    const eq = word.startsWith('--') ? word.indexOf('=') : -1
    const flag = eq > 0 ? word.slice(0, eq) : word
    const inline = eq > 0 ? word.slice(eq + 1) : undefined

    if (flag === '-s' || flag === '--scope') {
      const taken = takeValue(i, inline)
      if (!taken || !taken.value) return { ok: false }
      return { ok: true, next: taken.next }
    }
    if (flag === '-t' || flag === '--transport') {
      const taken = takeValue(i, inline)
      if (!taken) return { ok: false }
      if (taken.value === 'stdio' || taken.value === 'http' || taken.value === 'sse') transport = taken.value
      else if (taken.value === 'streamable-http') transport = 'http'
      else return { ok: false }
      return { ok: true, next: taken.next }
    }
    if (flag === '-e' || flag === '--env') {
      const taken = takeValue(i, inline)
      if (!taken) return { ok: false }
      const kv = parseKeyValue(taken.value, '=')
      if (!kv || !ENV_KEY_RE.test(kv.key) || kv.value.length > MAX_VALUE || BAD_CONTROL_RE.test(kv.value))
        return { ok: false }
      envPairs.push([kv.key, kv.value])
      return { ok: true, next: taken.next }
    }
    if (flag === '-H' || flag === '--header') {
      const taken = takeValue(i, inline)
      if (!taken) return { ok: false }
      const kv = parseKeyValue(taken.value, ':')
      if (!kv || !HEADER_KEY_RE.test(kv.key) || kv.value.length > MAX_VALUE || BAD_CONTROL_RE.test(kv.value))
        return { ok: false }
      headerPairs.push([kv.key, kv.value])
      return { ok: true, next: taken.next }
    }
    return null
  }

  for (let i = 3; i < words.length; i++) {
    const word = words[i]
    if (word === '--') {
      afterDoubleDash = true
      if (!name) return { ok: false, name: '', why: 'form' }
      if (i + 1 >= words.length) return { ok: false, name, why: 'form' }
      target = words[i + 1]
      restArgs = words.slice(i + 2)
      break
    }

    const flagged = readFlag(i)
    if (flagged) {
      if (!flagged.ok) return { ok: false, name: name ?? '', why: 'form' }
      i = flagged.next
      continue
    }

    if (word.startsWith('-')) return { ok: false, name: name ?? '', why: 'form' }

    if (!name) {
      name = word
      continue
    }

    target = word
    // Allow trailing claude flags after a URL target, while keeping everything after a program command as args.
    const isUrlTarget =
      transport === 'http' ||
      transport === 'sse' ||
      (!transport && /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(target))
    if (isUrlTarget) {
      for (let j = i + 1; j < words.length; j++) {
        const trailing = readFlag(j)
        if (!trailing || !trailing.ok) return { ok: false, name, why: 'form' }
        j = trailing.next
      }
      restArgs = []
    } else {
      restArgs = words.slice(i + 1)
    }
    break
  }

  if (!name || !target) return { ok: false, name: name ?? '', why: 'form' }

  const treatAsUrl =
    transport === 'http' ||
    transport === 'sse' ||
    (!transport && !afterDoubleDash && restArgs.length === 0 && /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(target))

  if (treatAsUrl) {
    if (afterDoubleDash || restArgs.length > 0 || envPairs.length > 0) return { ok: false, name, why: 'form' }
    const checked = checkUrl(target)
    if (!checked.ok) return { ok: false, name, why: checked.why }
    const headers = Object.fromEntries(headerPairs)
    const plan: ServerPlan = {
      kind: 'url',
      url: checked.url,
      transport: transport === 'sse' ? 'sse' : 'http',
      headers
    }
    if (!serverPlan.safeParse(plan).success) return { ok: false, name, why: 'form' }
    return { ok: true, name, plan }
  }

  if (headerPairs.length > 0) return { ok: false, name, why: 'form' }
  const env = Object.fromEntries(envPairs)
  const plan: ServerPlan = { kind: 'program', command: target, args: restArgs, env }
  if (!serverPlan.safeParse(plan).success) return { ok: false, name, why: 'form' }
  return { ok: true, name, plan }
}

function parseCodexAdd(
  words: string[]
): { ok: true; name: string; plan: ServerPlan } | { ok: false; name: string; why: FailWhy } {
  const envPairs: [string, string][] = []
  let name: string | undefined
  let url: string | undefined
  let command: string | undefined
  let args: string[] = []
  let sawDoubleDash = false

  for (let i = 3; i < words.length; i++) {
    const word = words[i]
    if (word === '--') {
      sawDoubleDash = true
      if (!name || url !== undefined || i + 1 >= words.length)
        return { ok: false, name: name ?? '', why: 'form' }
      command = words[i + 1]
      args = words.slice(i + 2)
      break
    }
    if (word === '--env' || word.startsWith('--env=')) {
      const value = word === '--env' ? words[++i] : word.slice(6)
      if (value === undefined) return { ok: false, name: name ?? '', why: 'form' }
      const kv = parseKeyValue(value, '=')
      if (!kv || !ENV_KEY_RE.test(kv.key) || kv.value.length > MAX_VALUE || BAD_CONTROL_RE.test(kv.value))
        return { ok: false, name: name ?? '', why: 'form' }
      envPairs.push([kv.key, kv.value])
      continue
    }
    if (word === '--url' || word.startsWith('--url=')) {
      if (url !== undefined) return { ok: false, name: name ?? '', why: 'form' }
      const value = word === '--url' ? words[++i] : word.slice(6)
      if (value === undefined) return { ok: false, name: name ?? '', why: 'form' }
      url = value
      continue
    }
    if (word.startsWith('-')) return { ok: false, name: name ?? '', why: 'form' }
    if (!name) {
      name = word
      continue
    }
    return { ok: false, name, why: 'form' }
  }

  if (!name) return { ok: false, name: '', why: 'form' }

  if (url !== undefined) {
    if (sawDoubleDash || envPairs.length > 0) return { ok: false, name, why: 'form' }
    const checked = checkUrl(url)
    if (!checked.ok) return { ok: false, name, why: checked.why }
    const plan: ServerPlan = { kind: 'url', url: checked.url, transport: 'http', headers: {} }
    if (!serverPlan.safeParse(plan).success) return { ok: false, name, why: 'form' }
    return { ok: true, name, plan }
  }

  if (!sawDoubleDash || !command) return { ok: false, name, why: 'form' }
  const plan: ServerPlan = { kind: 'program', command, args, env: Object.fromEntries(envPairs) }
  if (!serverPlan.safeParse(plan).success) return { ok: false, name, why: 'form' }
  return { ok: true, name, plan }
}

/** Reads what a person pasted: JSON of one or many servers, `claude mcp add …`, `codex mcp add …`, or a plain URL. */
export function readPasted(text: string): {
  found: Found[]
  failed: { name: string; why: FailWhy }[]
} {
  if (text.length > MAX_PASTE) return { found: [], failed: [{ name: '', why: 'form' }] }
  const trimmed = text.trim()
  if (!trimmed) return { found: [], failed: [] }

  // JSON form (allowing leading comments before the opening brace or bracket).
  if (/^(?:\/\/[^\n]*\n\s*|\/\*[\s\S]*?\*\/\s*)*[{[]/.test(trimmed)) {
    const parsed = parseJsonc(trimmed)
    if (!parsed.ok || !isRecord(parsed.value)) return { found: [], failed: [{ name: '', why: 'form' }] }
    const obj = parsed.value
    if (Object.hasOwn(obj, 'mcpServers')) {
      if (!isRecord(obj.mcpServers)) return { found: [], failed: [{ name: '', why: 'form' }] }
      return readServerMap(obj.mcpServers)
    }
    if (Object.hasOwn(obj, 'servers')) {
      if (!isRecord(obj.servers)) return { found: [], failed: [{ name: '', why: 'form' }] }
      return readServerMap(obj.servers)
    }
    if (looksLikeSingleServer(obj)) {
      const entry = parseEntry(obj)
      if (!entry.ok) return { found: [], failed: [{ name: '', why: entry.why }] }
      const fitted = fitName(entry.fallbackName, new Set(), false)
      return {
        found: [
          fitted.renamed
            ? { name: fitted.name, plan: entry.plan, note: 'renamed' }
            : { name: fitted.name, plan: entry.plan }
        ],
        failed: []
      }
    }
    if (Object.keys(obj).length === 0) return { found: [], failed: [{ name: '', why: 'form' }] }
    return readServerMap(obj)
  }

  // Plain URL form.
  if (!/\s/.test(trimmed) && /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)) {
    const checked = checkUrl(trimmed)
    if (!checked.ok) return { found: [], failed: [{ name: '', why: checked.why }] }
    const plan: ServerPlan = { kind: 'url', url: checked.url, transport: 'http', headers: {} }
    if (!serverPlan.safeParse(plan).success) return { found: [], failed: [{ name: '', why: 'form' }] }
    const fitted = fitName(nameFromUrl(checked.url), new Set(), false)
    return {
      found: [fitted.renamed ? { name: fitted.name, plan, note: 'renamed' } : { name: fitted.name, plan }],
      failed: []
    }
  }

  // CLI add command form(s).
  const split = splitShellLines(trimmed)
  if (!split.ok) return { found: [], failed: [{ name: '', why: 'form' }] }

  const found: Found[] = []
  const failed: { name: string; why: FailWhy }[] = []
  const used = new Set<string>()

  for (const line of split.lines) {
    const tokenized = splitShellWords(line)
    if (!tokenized.ok || tokenized.words.length < 3) {
      failed.push({ name: '', why: 'form' })
      continue
    }
    const { words } = tokenized
    let result: { ok: true; name: string; plan: ServerPlan } | { ok: false; name: string; why: FailWhy }
    if (words[0] === 'claude' && words[1] === 'mcp' && words[2] === 'add') {
      result = parseClaudeAdd(words)
    } else if (words[0] === 'codex' && words[1] === 'mcp' && words[2] === 'add') {
      result = parseCodexAdd(words)
    } else {
      failed.push({ name: '', why: 'form' })
      continue
    }
    if (!result.ok) {
      failed.push({ name: result.name, why: result.why })
      continue
    }
    const fitted = fitName(result.name, used, true)
    found.push(
      fitted.renamed
        ? { name: fitted.name, plan: result.plan, note: 'renamed' }
        : { name: fitted.name, plan: result.plan }
    )
  }

  return { found, failed }
}

/** The configuration a program of that kind reads. */
export function forClaude(name: string, plan: ServerPlan): Record<string, unknown> {
  serverName.parse(name)
  const valid = serverPlan.parse(plan)
  if (valid.kind === 'program') {
    return {
      type: 'stdio',
      command: valid.command,
      args: [...valid.args],
      ...(Object.keys(valid.env).length ? { env: { ...valid.env } } : {})
    }
  }
  return {
    type: valid.transport,
    url: valid.url,
    ...(Object.keys(valid.headers).length ? { headers: { ...valid.headers } } : {})
  }
}

export function forCodex(name: string, plan: ServerPlan): Record<string, unknown> {
  serverName.parse(name)
  const valid = serverPlan.parse(plan)
  if (valid.kind === 'program') {
    return {
      command: valid.command,
      ...(valid.args.length ? { args: [...valid.args] } : {}),
      ...(Object.keys(valid.env).length ? { env: { ...valid.env } } : {})
    }
  }
  if (valid.transport === 'sse') throw Error('SSE')
  return {
    url: valid.url,
    ...(Object.keys(valid.headers).length ? { http_headers: { ...valid.headers } } : {})
  }
}

export const MASK = '•••'
export const SECRET_FLAG_RE =
  /^(?:--?)?(?:[A-Za-z0-9_-]*[-_])?(?:token|secret|password|passwd|pwd|apikey|api[-_]?key|access[-_]?key|auth|authorization|bearer|credential|credentials|private[-_]?key|client[-_]?secret|cookie|jwt|pat)$/i
const SECRET_PREFIX_RE =
  /^(?:sk-|pk-|rk-|gh[pousr]_|github_pat_|glpat-|xox[baprs]-|AIza|AKIA|ASIA|npm_|pypi-|hf_)[A-Za-z0-9_-]{4,}$/
const JWT_RE = /^eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}$/
const HEX_SECRET_RE = /^[0-9a-fA-F]{32,}$/
export const SECRET_HEADER_RE =
  /^(authorization|proxy-authorization|cookie|set-cookie|[!#$%&'*+\-.^_`|~0-9A-Za-z]*(?:token|key|secret|auth)[!#$%&'*+\-.^_`|~0-9A-Za-z]*)\s*:\s*.+$/i

export function looksSecretValue(value: string): boolean {
  if (!value) return false
  if (SECRET_PREFIX_RE.test(value) || JWT_RE.test(value) || HEX_SECRET_RE.test(value)) return true
  if (/^bearer\s+\S+/i.test(value) || /^basic\s+\S+/i.test(value)) return true
  if (value.startsWith('-') || value.startsWith('/') || value.startsWith('.') || value.startsWith('@'))
    return false
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(value)) return false
  if (/^[A-Za-z0-9+/]{24,}={0,2}$/.test(value)) {
    const classes = Number(/[A-Z]/.test(value)) + Number(/[a-z]/.test(value)) + Number(/[0-9]/.test(value))
    if (value.includes('+') || value.endsWith('=')) return true
    if (!value.includes('/') && (classes >= 3 || (value.length >= 40 && classes >= 2))) return true
  }
  if (/^[A-Za-z0-9_-]{24,}$/.test(value)) {
    const classes = Number(/[A-Z]/.test(value)) + Number(/[a-z]/.test(value)) + Number(/[0-9]/.test(value))
    if (classes >= 3 || (value.length >= 40 && classes >= 2)) return true
  }
  return false
}

function cleanUrlPlace(raw: string): string {
  try {
    const parsed = new URL(raw)
    return parsed.origin + (parsed.pathname === '/' ? '' : parsed.pathname)
  } catch {
    return ''
  }
}

function maskArg(arg: string, afterSecretFlag: boolean, afterHeaderFlag: boolean): string {
  if (afterSecretFlag) return MASK
  if (afterHeaderFlag) {
    const match = SECRET_HEADER_RE.exec(arg)
    if (match) return `${match[1]}: ${MASK}`
  }
  const eq = arg.indexOf('=')
  if (eq > 0) {
    const left = arg.slice(0, eq)
    const right = arg.slice(eq + 1)
    if (SECRET_FLAG_RE.test(left) || looksSecretValue(right)) return `${left}=${MASK}`
    if (/^https?:\/\//i.test(right)) return `${left}=${cleanUrlPlace(right)}`
  }
  if (looksSecretValue(arg)) return MASK
  if (/^https?:\/\//i.test(arg)) return cleanUrlPlace(arg)
  return arg
}

/** Where it goes, without anything secret: the program and its arguments, or the address without its query and user. */
export function shownPlace(plan: ServerPlan): string {
  if (plan.kind === 'url') return cleanUrlPlace(plan.url)
  const parts = [plan.command]
  let secretNext = false
  let headerNext = false
  for (const arg of plan.args) {
    parts.push(maskArg(arg, secretNext, headerNext))
    if (secretNext || headerNext) {
      secretNext = false
      headerNext = false
      continue
    }
    const isFlag = arg.startsWith('-') && !arg.includes('=')
    secretNext = isFlag && SECRET_FLAG_RE.test(arg)
    headerNext = arg === '-H' || arg === '--header'
  }
  return parts.join(' ')
}

/** A path of Windows is shown as it is. Written like a string, every mark between its folders would double. */
const windowsPath = /^(?:[a-z]:|\\)\\[^"\p{Cc}]*$/iu
const separate = (x: string) => {
  const path = windowsPath.test(x)
  return /^[\w@%+=:,./~-]+$/.test(path ? x.replaceAll('\\', '/') : x)
    ? x
    : path
      ? `"${x}"`
      : JSON.stringify(x)
}
/** Signs that hide, or turn the order of what is read, are written out. */
export const visible = (text: string) =>
  text.replace(
    /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu,
    (x) => '\\u{' + x.codePointAt(0)!.toString(16).padStart(4, '0') + '}'
  )
/** All of it, for the person who decides whether it may start. An argument with a space shows where it ends. */
export const wholePlace = (plan: ServerPlan) =>
  visible(plan.kind === 'url' ? plan.url : [plan.command, ...plan.args].map(separate).join(' '))
