import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { readServerMap, type Found } from '../../core/agents/servers'

const MAX_BYTES = 5 * 1024 * 1024

export type Seen = Found & { from: 'claude' | 'codex' | 'folder'; file: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** `inside` keeps a file of a folder from pointing out of it. The person's own files may be links. */
async function readSafe(
  file: string,
  inside = false
): Promise<{ kind: 'ok'; text: string } | { kind: 'missing' } | { kind: 'failed' }> {
  let lstat: fs.Stats
  try {
    lstat = await fs.promises.lstat(file)
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR') return { kind: 'missing' }
    return { kind: 'failed' }
  }

  let target = file
  if (lstat.isSymbolicLink()) {
    try {
      if (!inside) return await readSafe(await fs.promises.realpath(file))
      const dirReal = await fs.promises.realpath(path.dirname(file))
      const targetReal = await fs.promises.realpath(file)
      const rel = path.relative(dirReal, targetReal)
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return { kind: 'failed' }
      target = targetReal
    } catch {
      return { kind: 'failed' }
    }
  } else if (!lstat.isFile()) {
    return { kind: 'failed' }
  }

  let handle: fs.promises.FileHandle | undefined
  try {
    handle = await fs.promises.open(target, 'r')
    const stat = await handle.stat()
    if (!stat.isFile() || stat.size > MAX_BYTES) return { kind: 'failed' }
    const buf = Buffer.alloc(stat.size + 1)
    let offset = 0
    while (offset < buf.length) {
      const { bytesRead } = await handle.read(buf, offset, buf.length - offset, offset)
      if (bytesRead === 0) break
      offset += bytesRead
    }
    if (offset > MAX_BYTES) return { kind: 'failed' }
    return { kind: 'ok', text: buf.subarray(0, offset).toString('utf8') }
  } catch {
    return { kind: 'failed' }
  } finally {
    await handle?.close().catch(() => false)
  }
}

type TomlValue = string | string[] | boolean | number | Record<string, string>

class TomlScanner {
  pos = 0
  constructor(readonly src: string) {}

  get eof() {
    return this.pos >= this.src.length
  }

  skipInlineSpace() {
    while (this.pos < this.src.length && (this.src[this.pos] === ' ' || this.src[this.pos] === '\t'))
      this.pos++
  }

  skipLineEnd(): boolean {
    this.skipInlineSpace()
    if (this.src[this.pos] === '#') {
      while (this.pos < this.src.length && this.src[this.pos] !== '\n') this.pos++
    }
    if (this.pos >= this.src.length) return true
    if (this.src[this.pos] === '\r' && this.src[this.pos + 1] === '\n') {
      this.pos += 2
      return true
    }
    if (this.src[this.pos] === '\n') {
      this.pos++
      return true
    }
    return false
  }

  skipWhitespaceAndComments() {
    while (this.pos < this.src.length) {
      const ch = this.src[this.pos]
      if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
        this.pos++
      } else if (ch === '#') {
        while (this.pos < this.src.length && this.src[this.pos] !== '\n') this.pos++
      } else {
        break
      }
    }
  }

  /** Advances past the current non-header content until the next line starting with `[`. */
  skipUntilNextHeader() {
    if (this.pos === 0 || this.src[this.pos - 1] === '\n') {
      const lineStart = this.pos
      this.skipInlineSpace()
      if (this.src[this.pos] === '[') {
        this.pos = lineStart
        return
      }
      this.pos = lineStart
    }
    while (this.pos < this.src.length) {
      const ch = this.src[this.pos]
      if (ch === '#') {
        while (this.pos < this.src.length && this.src[this.pos] !== '\n') this.pos++
      } else if (this.src.startsWith('"""', this.pos)) {
        this.pos += 3
        while (this.pos < this.src.length && !this.src.startsWith('"""', this.pos)) {
          if (this.src[this.pos] === '\\') this.pos += 2
          else this.pos++
        }
        if (this.src.startsWith('"""', this.pos)) this.pos += 3
      } else if (this.src.startsWith("'''", this.pos)) {
        this.pos += 3
        const end = this.src.indexOf("'''", this.pos)
        this.pos = end === -1 ? this.src.length : end + 3
      } else if (ch === '"') {
        this.pos++
        while (this.pos < this.src.length && this.src[this.pos] !== '"' && this.src[this.pos] !== '\n') {
          if (this.src[this.pos] === '\\') this.pos += 2
          else this.pos++
        }
        if (this.src[this.pos] === '"') this.pos++
      } else if (ch === "'") {
        this.pos++
        while (this.pos < this.src.length && this.src[this.pos] !== "'" && this.src[this.pos] !== '\n')
          this.pos++
        if (this.src[this.pos] === "'") this.pos++
      } else if (ch === '\n') {
        this.pos++
        const lineStart = this.pos
        this.skipInlineSpace()
        if (this.src[this.pos] === '[') {
          this.pos = lineStart
          return
        }
      } else {
        this.pos++
      }
    }
  }

  readBasicString(): string | null {
    if (this.src[this.pos] !== '"' || this.src.startsWith('"""', this.pos)) return null
    this.pos++
    let out = ''
    while (this.pos < this.src.length) {
      const ch = this.src[this.pos++]
      if (ch === '"') return out
      const code = ch.charCodeAt(0)
      if (code <= 0x08 || (code >= 0x0a && code <= 0x1f) || code === 0x7f) return null
      if (ch === '\\') {
        if (this.pos >= this.src.length) return null
        const esc = this.src[this.pos++]
        if (esc === '"') out += '"'
        else if (esc === '\\') out += '\\'
        else if (esc === 'b') out += '\b'
        else if (esc === 't') out += '\t'
        else if (esc === 'n') out += '\n'
        else if (esc === 'f') out += '\f'
        else if (esc === 'r') out += '\r'
        else if (esc === 'u' || esc === 'U') {
          const len = esc === 'u' ? 4 : 8
          const hex = this.src.slice(this.pos, this.pos + len)
          if (!/^[0-9A-Fa-f]+$/.test(hex) || hex.length !== len) return null
          const code = parseInt(hex, 16)
          if (code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return null
          out += String.fromCodePoint(code)
          this.pos += len
        } else {
          return null
        }
      } else {
        out += ch
      }
    }
    return null
  }

  readLiteralString(): string | null {
    if (this.src[this.pos] !== "'" || this.src.startsWith("'''", this.pos)) return null
    this.pos++
    const start = this.pos
    while (this.pos < this.src.length) {
      const ch = this.src[this.pos]
      if (ch === "'") {
        const value = this.src.slice(start, this.pos)
        this.pos++
        return value
      }
      const code = ch.charCodeAt(0)
      if (code <= 0x08 || (code >= 0x0a && code <= 0x1f) || code === 0x7f) return null
      this.pos++
    }
    return null
  }

  readString(): string | null {
    if (this.src[this.pos] === '"') return this.readBasicString()
    if (this.src[this.pos] === "'") return this.readLiteralString()
    return null
  }

  readKeyPart(): string | null {
    this.skipInlineSpace()
    if (this.src[this.pos] === '"' || this.src[this.pos] === "'") return this.readString()
    const start = this.pos
    while (this.pos < this.src.length && /[A-Za-z0-9_-]/.test(this.src[this.pos])) this.pos++
    return this.pos > start ? this.src.slice(start, this.pos) : null
  }

  readKeyPath(): string[] | null {
    const parts: string[] = []
    const first = this.readKeyPart()
    if (first === null) return null
    parts.push(first)
    while (true) {
      this.skipInlineSpace()
      if (this.src[this.pos] !== '.') break
      this.pos++
      const next = this.readKeyPart()
      if (next === null) return null
      parts.push(next)
    }
    return parts
  }

  readStringArray(): string[] | null {
    if (this.src[this.pos] !== '[') return null
    this.pos++
    const items: string[] = []
    while (true) {
      this.skipWhitespaceAndComments()
      if (this.src[this.pos] === ']') {
        this.pos++
        return items
      }
      const item = this.readString()
      if (item === null) return null
      items.push(item)
      this.skipWhitespaceAndComments()
      if (this.src[this.pos] === ',') {
        this.pos++
      } else if (this.src[this.pos] === ']') {
        this.pos++
        return items
      } else {
        return null
      }
    }
  }

  readInlineStringTable(): Record<string, string> | null {
    if (this.src[this.pos] !== '{') return null
    this.pos++
    const pairs: [string, string][] = []
    const seen = new Set<string>()
    this.skipInlineSpace()
    if (this.src[this.pos] === '}') {
      this.pos++
      return {}
    }
    while (true) {
      const key = this.readKeyPart()
      if (key === null || seen.has(key)) return null
      seen.add(key)
      this.skipInlineSpace()
      if (this.src[this.pos] !== '=') return null
      this.pos++
      this.skipInlineSpace()
      const val = this.readString()
      if (val === null) return null
      pairs.push([key, val])
      this.skipInlineSpace()
      if (this.src[this.pos] === ',') {
        this.pos++
        this.skipInlineSpace()
      } else if (this.src[this.pos] === '}') {
        this.pos++
        return Object.fromEntries(pairs)
      } else {
        return null
      }
    }
  }

  readValue(): TomlValue | null {
    this.skipInlineSpace()
    const ch = this.src[this.pos]
    if (ch === '"' || ch === "'") return this.readString()
    if (ch === '[') return this.readStringArray()
    if (ch === '{') return this.readInlineStringTable()
    const start = this.pos
    while (this.pos < this.src.length && !/[\s#,\]}]/.test(this.src[this.pos])) this.pos++
    const token = this.src.slice(start, this.pos)
    if (token === 'true') return true
    if (token === 'false') return false
    if (/^[+-]?(?:0|[1-9](?:_?[0-9])*)$/.test(token)) {
      const num = Number(token.replaceAll('_', ''))
      return Number.isSafeInteger(num) ? num : null
    }
    return null
  }
}

function readCodexToml(text: string): Record<string, Record<string, unknown>> {
  const scanner = new TomlScanner(text.startsWith('\uFEFF') ? text.slice(1) : text)
  const servers = new Map<string, Record<string, unknown>>()
  const defined = new Set<string>()
  const bad = new Set<string>()
  let section: { name: string; sub: null | 'env' | 'http_headers' } | null = null

  const ensureServer = (name: string) => {
    let entry = servers.get(name)
    if (!entry) {
      entry = Object.create(null) as Record<string, unknown>
      servers.set(name, entry)
    }
    return entry
  }

  const failServer = (name: string) => {
    bad.add(name)
    section = null
    scanner.skipUntilNextHeader()
  }

  while (!scanner.eof) {
    scanner.skipWhitespaceAndComments()
    if (scanner.eof) break

    if (scanner.src[scanner.pos] === '[') {
      // Array-of-tables header `[[...]]` cannot be an mcp_servers table; skip it.
      if (scanner.src[scanner.pos + 1] === '[') {
        section = null
        scanner.pos += 2
        scanner.skipUntilNextHeader()
        continue
      }
      scanner.pos++
      const pathParts = scanner.readKeyPath()
      scanner.skipInlineSpace()
      const closed = pathParts !== null && scanner.src[scanner.pos] === ']'
      if (closed) scanner.pos++
      const ended = closed && scanner.skipLineEnd()

      if (!pathParts || !ended) {
        if (pathParts?.[0] === 'mcp_servers' && pathParts[1]) failServer(pathParts[1])
        else {
          section = null
          scanner.skipUntilNextHeader()
        }
        continue
      }

      if (pathParts[0] !== 'mcp_servers') {
        section = null
        scanner.skipUntilNextHeader()
        continue
      }

      if (pathParts.length === 2) {
        const name = pathParts[1]
        if (bad.has(name) || defined.has(name)) {
          failServer(name)
          continue
        }
        defined.add(name)
        ensureServer(name)
        section = { name, sub: null }
        continue
      }

      if (pathParts.length === 3 && (pathParts[2] === 'env' || pathParts[2] === 'http_headers')) {
        const name = pathParts[1]
        const sub = pathParts[2]
        if (bad.has(name)) {
          section = null
          scanner.skipUntilNextHeader()
          continue
        }
        const entry = ensureServer(name)
        if (Object.hasOwn(entry, sub)) {
          failServer(name)
          continue
        }
        entry[sub] = Object.create(null) as Record<string, string>
        section = { name, sub }
        continue
      }

      if (pathParts.length >= 2) failServer(pathParts[1])
      else {
        section = null
        scanner.skipUntilNextHeader()
      }
      continue
    }

    if (!section) {
      scanner.skipUntilNextHeader()
      continue
    }

    const keys = scanner.readKeyPath()
    scanner.skipInlineSpace()
    if (!keys || scanner.src[scanner.pos] !== '=') {
      failServer(section.name)
      continue
    }
    scanner.pos++
    const value = scanner.readValue()
    if (value === null || !scanner.skipLineEnd()) {
      failServer(section.name)
      continue
    }

    const entry = ensureServer(section.name)
    if (section.sub) {
      if (keys.length !== 1 || typeof value !== 'string') {
        failServer(section.name)
        continue
      }
      const subMap = entry[section.sub] as Record<string, string>
      if (Object.hasOwn(subMap, keys[0])) {
        failServer(section.name)
        continue
      }
      subMap[keys[0]] = value
    } else if (keys.length === 1) {
      const key = keys[0]
      if (Object.hasOwn(entry, key)) {
        failServer(section.name)
        continue
      }
      entry[key] = value
    } else if (
      keys.length === 2 &&
      (keys[0] === 'env' || keys[0] === 'http_headers') &&
      typeof value === 'string'
    ) {
      const sub = keys[0]
      if (!Object.hasOwn(entry, sub)) entry[sub] = Object.create(null) as Record<string, string>
      const subMap = entry[sub]
      if (!isRecord(subMap) || Object.hasOwn(subMap, keys[1])) {
        failServer(section.name)
        continue
      }
      subMap[keys[1]] = value
    } else {
      failServer(section.name)
    }
  }

  const result: Record<string, Record<string, unknown>> = Object.create(null)
  for (const [name, entry] of servers) {
    if (!bad.has(name)) result[name] = entry
  }
  return result
}

async function projectServers(
  projects: Record<string, unknown>,
  root: string
): Promise<Record<string, unknown> | undefined> {
  const candidates = [root, path.resolve(root)]
  const real = await fs.promises.realpath(root).catch(() => '')
  if (real) candidates.push(real)
  for (const key of new Set(candidates)) {
    const entry = projects[key]
    if (isRecord(entry) && isRecord(entry.mcpServers)) return entry.mcpServers
  }
  return undefined
}

/** Looks where Claude Code and Codex keep their servers. Only reads. */
export async function seenServers(
  root: string | undefined,
  home?: string,
  env?: NodeJS.ProcessEnv
): Promise<{ seen: Seen[]; failed: { file: string }[] }> {
  const baseHome = home ?? os.homedir()
  const vars = env ?? process.env
  const seen: Seen[] = []
  const failed: { file: string }[] = []

  const addFromMap = (map: Record<string, unknown>, from: Seen['from'], file: string) => {
    for (const item of readServerMap(map).found) seen.push({ ...item, from, file })
  }

  // 1. Claude Code config: <CLAUDE_CONFIG_DIR or ~>/.claude.json
  const claudeFile = path.join(vars.CLAUDE_CONFIG_DIR || baseHome, '.claude.json')
  const claudeRead = await readSafe(claudeFile)
  if (claudeRead.kind === 'failed') {
    failed.push({ file: claudeFile })
  } else if (claudeRead.kind === 'ok') {
    let parsed: unknown
    try {
      parsed = JSON.parse(claudeRead.text)
    } catch {
      parsed = null
    }
    if (!isRecord(parsed) || (Object.hasOwn(parsed, 'mcpServers') && !isRecord(parsed.mcpServers))) {
      failed.push({ file: claudeFile })
    } else {
      const merged: Record<string, unknown> = Object.create(null)
      if (isRecord(parsed.mcpServers)) {
        for (const [k, v] of Object.entries(parsed.mcpServers)) merged[k] = v
      }
      if (root && isRecord(parsed.projects)) {
        const proj = await projectServers(parsed.projects, root)
        if (proj) {
          for (const [k, v] of Object.entries(proj)) merged[k] = v
        }
      }
      addFromMap(merged, 'claude', claudeFile)
    }
  }

  // 2. Folder config: <root>/.mcp.json
  if (root) {
    const folderFile = path.join(root, '.mcp.json')
    const folderRead = await readSafe(folderFile, true)
    if (folderRead.kind === 'failed') {
      failed.push({ file: folderFile })
    } else if (folderRead.kind === 'ok') {
      let parsed: unknown
      try {
        parsed = JSON.parse(folderRead.text)
      } catch {
        parsed = null
      }
      if (!isRecord(parsed) || (Object.hasOwn(parsed, 'mcpServers') && !isRecord(parsed.mcpServers))) {
        failed.push({ file: folderFile })
      } else if (isRecord(parsed.mcpServers)) {
        addFromMap(parsed.mcpServers, 'folder', folderFile)
      }
    }
  }

  // 3. Codex config: <CODEX_HOME or ~/.codex>/config.toml
  const codexFile = path.join(vars.CODEX_HOME || path.join(baseHome, '.codex'), 'config.toml')
  const codexRead = await readSafe(codexFile)
  if (codexRead.kind === 'failed') {
    failed.push({ file: codexFile })
  } else if (codexRead.kind === 'ok') {
    addFromMap(readCodexToml(codexRead.text), 'codex', codexFile)
  }

  return { seen, failed }
}
