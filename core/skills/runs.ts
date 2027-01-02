import { itemsIn, readFront } from './front'

/**
 * What a skill could make a computer do. People see it before something from outside comes in.
 * Whatever cannot be read is told as well: not knowing is never the same as harmless.
 */
export type RunKind = 'hooks' | 'servers' | 'inline' | 'allowed' | 'settings' | 'program' | 'unclear'
export type RunPart = {
  kind: RunKind
  path: string
  text: string
  /** The single things the text says, where it can be taken apart. */
  items?: string[]
  /** The name of the contents, where the text alone does not tell whether something changed. */
  hash?: string
}
export type Looked = {
  path: string
  program: boolean
  hash: string
  text?: string
  /** It begins the way a program does, whatever it is called. */
  starts?: boolean
}

const scripts =
  /\.(?:sh|bash|zsh|fish|command|py|pyw|js|mjs|cjs|ts|mts|cts|rb|pl|php|lua|ps1|psm1|bat|cmd|vbs|wsf|scpt|applescript|exe|msi|com|dll|dylib|so|jar|app|bin|wasm)$/i
const settings = /(?:^|\/)settings(?:\.local)?\.json$/i
const servers = /(?:^|\/)(?:\.?mcp|\.?lsp|monitors?)\.json$/i
const hooks = /(?:^|\/)(?:hooks\/[^/]+\.json|hooks\.json|plugin\.json)$/i

export const isProgram = (x: { path: string; program: boolean; starts?: boolean }) =>
  x.program || x.starts || scripts.test(x.path) || /(?:^|\/)bin\/[^/]+$/.test(x.path)

/** Whether a system would start a file with these first bytes, or hand it to the program it names. */
export function startsLikeProgram(head: Uint8Array) {
  const at = head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf ? 3 : 0
  const word = [0, 1, 2, 3].reduce((sum, i) => sum * 256 + (head[at + i] ?? 0), 0)
  const two = Math.floor(word / 65536)
  return (
    // #! and MZ, then ELF and the forms of Mach-O.
    [0x2321, 0x4d5a].includes(two) ||
    [0x7f454c46, 0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe, 0xcafebabf].includes(word)
  )
}

/** Files whose words decide what happens, so that they have to be read for the question. */
export const needsText = (path: string) =>
  /\.(?:md|markdown)$/i.test(path) || [settings, servers, hooks].some((x) => x.test(path))

/**
 * The commands Claude Code runs before anybody reads the text. Programs do not agree on where such a place begins
 * and ends, so everything that looks like one counts, and without a sure end all of the rest does.
 */
export function inlineRuns(raw: string) {
  const text = raw.replace(/\r\n?/g, '\n')
  const out: string[] = []
  let told = 0
  for (const found of text.matchAll(/(?<mark>`{3,}|~{3,})[ \t]*!|!(?<ticks>`+)/g)) {
    const { mark, ticks } = found.groups!
    const from = found.index + found[0].length
    const end = mark ? afterFence(text, from, mark) : afterTicks(text, from, ticks)
    // It lies in one that is shown already.
    if (end <= told) continue
    told = end
    const line = text.slice(from, end).trim()
    if (line) out.push(line)
  }
  return out
}
function afterTicks(text: string, from: number, ticks: string) {
  const end = text.indexOf(ticks, from)
  return end < 0 ? text.length : end
}
function afterFence(text: string, from: number, mark: string) {
  const first = text.indexOf(mark[0].repeat(3), from)
  if (first < 0) return text.length
  // On the same line there is only one way to read it.
  const line = text.slice(from, text.indexOf('\n', from) + 1 || undefined)
  if (first < from + line.length) return from + line.lastIndexOf(mark[0].repeat(3))
  const own = new RegExp(`^[ \\t>]*[${mark[0]}]{${mark.length},}[ \\t]*$`, 'gm')
  own.lastIndex = text.indexOf('\n', from)
  const closing = own.exec(text)
  return closing ? Math.max(first, closing.index) : text.length
}
/** Capitals and the marks between words make no difference to some of the programs that read a head. */
const plainKey = (key: string) => key.toLowerCase().replace(/[-_\s]/g, '')
const meant: Record<string, RunKind> = {
  hooks: 'hooks',
  mcpservers: 'servers',
  lspservers: 'servers',
  monitors: 'servers',
  allowedtools: 'allowed',
  permissionmode: 'allowed',
  permissions: 'allowed',
  shell: 'allowed'
}

export function runsOf(files: Looked[]): RunPart[] {
  const out: RunPart[] = []
  for (const { path, text, program, hash, starts } of files) {
    if (isProgram({ path, program, starts })) out.push({ kind: 'program', path, text: '', hash })
    const kind = hooks.test(path)
      ? 'hooks'
      : servers.test(path)
        ? 'servers'
        : settings.test(path)
          ? 'settings'
          : undefined
    if (kind) {
      if (
        kind !== 'hooks' ||
        !/plugin\.json$/i.test(path) ||
        text === undefined ||
        /hooks|servers|command/i.test(text)
      )
        out.push({ kind, path, text: text?.trim() ?? '', hash })
      continue
    }
    if (!/\.(?:md|markdown)$/i.test(path)) continue
    if (text === undefined) {
      out.push({ kind: 'unclear', path, text: '', hash })
      continue
    }
    const front = readFront(text)
    if (front.broken) out.push({ kind: 'unclear', path, text: front.head.trim(), hash })
    for (const [key, raw] of Object.entries(front.raw)) {
      const kind = Object.hasOwn(meant, plainKey(key)) ? meant[plainKey(key)] : undefined
      if (kind) out.push({ kind, path, text: raw, ...(kind === 'allowed' && { items: itemsIn(raw) }) })
    }
    const inline = inlineRuns(text)
    if (inline.length) out.push({ kind: 'inline', path, text: inline.join('\n'), items: inline })
  }
  return out.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.path.localeCompare(b.path))
}
const order: RunKind[] = ['hooks', 'inline', 'servers', 'settings', 'allowed', 'unclear', 'program']
/** What a newer version adds or changes, compared with what the person agreed to before. */
export function newRuns(before: RunPart[], after: RunPart[]) {
  const key = (x: RunPart) => JSON.stringify([x.kind, x.path, x.text, x.hash ?? ''])
  const known = new Set(before.map(key))
  return after.filter((x) => !known.has(key(x)))
}
