import * as fs from 'node:fs'
import * as path from 'node:path'
import type { FileCommit, LineOrigin } from '../../shared/review'
import { run } from './git'

const pageSize = 50
const maxLines = 400
const diffFlags = ['--no-ext-diff', '--no-textconv', '--no-color']
const hashPattern = /^[0-9a-fA-F]{7,64}$/
const fullHashPattern = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/
const statusPattern = /^[ACDMRTUXB]+\d*$/

function checkFile(file: string) {
  if (
    !file ||
    file.includes('\0') ||
    path.isAbsolute(file) ||
    file.startsWith('\\') ||
    file.split(/[\\/]/).some((part) => part === '..' || part.toLowerCase() === '.git')
  )
    throw Error('Invalid file path')
}

function checkHash(hash: string) {
  if (!hashPattern.test(hash)) throw Error('Invalid commit hash')
}

function unquoteGitPath(raw: string): string {
  if (raw.length < 2 || raw[0] !== '"' || raw[raw.length - 1] !== '"') return raw
  const bytes: number[] = []
  for (let i = 1; i < raw.length - 1; i++) {
    if (raw[i] !== '\\') {
      const cp = raw.codePointAt(i)!
      for (const b of Buffer.from(String.fromCodePoint(cp), 'utf8')) bytes.push(b)
      if (cp > 0xffff) i++
      continue
    }
    const next = raw[++i]
    if (next >= '0' && next <= '7') {
      const oct = raw.slice(i, i + 3)
      bytes.push(parseInt(oct, 8))
      i += oct.length - 1
    } else if (next === 'n') bytes.push(0x0a)
    else if (next === 'r') bytes.push(0x0d)
    else if (next === 't') bytes.push(0x09)
    else if (next === 'a') bytes.push(0x07)
    else if (next === 'b') bytes.push(0x08)
    else if (next === 'f') bytes.push(0x0c)
    else if (next === 'v') bytes.push(0x0b)
    else if (next !== undefined) {
      const cp = raw.codePointAt(i)!
      for (const b of Buffer.from(String.fromCodePoint(cp), 'utf8')) bytes.push(b)
      if (cp > 0xffff) i++
    }
  }
  return Buffer.from(bytes).toString('utf8')
}

function countLines(text: string): number {
  if (!text) return 0
  let count = 0
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') count++
  return text.endsWith('\n') ? count : count + 1
}

function parseLog(output: string, initialFile: string): FileCommit[] {
  if (!output) return []
  const tokens = output.split('\0')
  const commits: FileCommit[] = []
  let tracked = initialFile
  let i = 0

  while (i < tokens.length) {
    if (!tokens[i]) {
      i++
      continue
    }
    const hash = tokens[i++]
    const short = tokens[i++] ?? ''
    const author = tokens[i++] ?? ''
    const atRaw = tokens[i++] ?? '0'
    const subject = tokens[i++] ?? ''
    let commitFile = tracked
    let sawPath = false

    // Merge commits under --cc emit an extra NUL before optional combined status entries.
    if (i < tokens.length && tokens[i] === '') i++

    while (i < tokens.length) {
      const tok = tokens[i]
      if (!tok || fullHashPattern.test(tok)) break
      const status = tok.startsWith('\n') ? tok.slice(1) : tok
      if (!statusPattern.test(status)) break
      i++
      if (/^[RC]\d*$/.test(status)) {
        const oldPath = tokens[i++] ?? tracked
        const newPath = tokens[i++] ?? tracked
        if (!sawPath) {
          commitFile = newPath
          sawPath = true
        }
        tracked = oldPath
      } else {
        const filePath = tokens[i++] ?? tracked
        if (!sawPath) {
          commitFile = filePath
          sawPath = true
        }
        tracked = filePath
      }
    }

    commits.push({
      hash,
      short,
      author,
      at: Number(atRaw) * 1000,
      subject,
      file: commitFile
    })
  }

  return commits
}

/** The commits that changed a file, newest first, also under earlier names. */
export async function fileStory(
  root: string,
  file: string,
  skip = 0
): Promise<{ commits: FileCommit[]; more: boolean }> {
  checkFile(file)
  if (!Number.isInteger(skip) || skip < 0) throw Error('Skip must be a non-negative integer')
  const log = (merges: string[]) =>
    run(root, 'git', [
      '--no-pager',
      '--literal-pathspecs',
      '-c',
      'core.quotepath=false',
      'log',
      ...diffFlags,
      '--follow',
      ...merges,
      '-z',
      '--name-status',
      '-n',
      String(pageSize + 1),
      '--skip',
      String(skip),
      '--format=%H%x00%h%x00%an%x00%at%x00%s',
      '--',
      file
    ])
  let out: string
  try {
    // Before Git 2.35 a merge cannot say what was changed while it was made, and is left out.
    out = await log(['--diff-merges=remerge']).catch((error: unknown) => {
      if (!/diff-merges/.test(String(error))) throw error
      return log([])
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (/does not have any commits yet|bad default revision/i.test(message)) {
      return { commits: [], more: false }
    }
    throw error
  }
  const all = parseLog(out, file)
  return { commits: all.slice(0, pageSize), more: all.length > pageSize }
}

/** What one commit did to the file. */
export async function storyPatch(root: string, hash: string, file: string, calm = false): Promise<string> {
  checkHash(hash)
  checkFile(file)
  return run(root, 'git', [
    '--no-pager',
    '--literal-pathspecs',
    '-c',
    'core.quotepath=false',
    'show',
    '-m',
    '--first-parent',
    ...diffFlags,
    ...(calm ? ['--ignore-all-space'] : []),
    '--format=',
    hash,
    '--',
    file
  ])
}

type CachedCommit = { author: string; at: number; subject: string; file: string }

function parseBlame(output: string): LineOrigin[] {
  const lines = output.split('\n')
  const origins: LineOrigin[] = []
  const cache = new Map<string, CachedCommit>()
  let currentHash = ''
  let currentOrig = 0
  let currentLine = 0

  for (const raw of lines) {
    if (!raw && !currentHash) continue
    if (raw.startsWith('\t')) {
      if (!currentHash) continue
      if (/^0+$/.test(currentHash)) {
        origins.push({ line: currentLine, own: true })
      } else {
        const info = cache.get(currentHash)
        origins.push({
          line: currentLine,
          hash: currentHash,
          short: currentHash.slice(0, 7),
          author: info?.author ?? '',
          at: info?.at ?? 0,
          subject: info?.subject ?? '',
          file: info?.file ?? '',
          from: currentOrig
        })
      }
      currentHash = ''
      continue
    }

    if (!currentHash) {
      const header = raw.match(/^([0-9a-f]{40,64}) (\d+) (\d+)(?: \d+)?$/)
      if (!header) continue
      currentHash = header[1]
      currentOrig = Number(header[2])
      currentLine = Number(header[3])
      if (!cache.has(currentHash)) cache.set(currentHash, { author: '', at: 0, subject: '', file: '' })
      continue
    }

    const info = cache.get(currentHash)
    if (!info) continue
    if (raw.startsWith('author ')) info.author = raw.slice(7)
    else if (raw.startsWith('author-time ')) info.at = Number(raw.slice(12)) * 1000
    else if (raw.startsWith('summary ')) info.subject = raw.slice(8)
    else if (raw.startsWith('filename ')) info.file = unquoteGitPath(raw.slice(9))
  }

  return origins
}

function ownRange(root: string, file: string, from: number, to: number, body?: string): LineOrigin[] {
  let content: string
  if (body !== undefined) {
    content = body
  } else {
    const realRoot = fs.realpathSync(root)
    const realFile = fs.realpathSync(path.join(root, file))
    const rel = path.relative(realRoot, realFile)
    if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel))
      throw Error('Invalid file path')
    content = fs.readFileSync(realFile, 'utf8')
  }
  const total = countLines(content)
  if (from > total) throw Error(`Line ${from} is past the end of ${file} (has ${total} lines)`)
  const end = Math.min(to, total)
  const out: LineOrigin[] = []
  for (let line = from; line <= end; line++) out.push({ line, own: true })
  return out
}

/** Who last changed each line, for at most 400 lines. Lines that are not committed yet are `own`. */
export async function lineStory(
  root: string,
  file: string,
  from: number,
  to: number,
  body?: string
): Promise<LineOrigin[]> {
  checkFile(file)
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < 1) {
    throw Error('Line range must use positive integers')
  }
  if (from > to) throw Error(`Start line ${from} is greater than end line ${to}`)
  if (to - from + 1 > maxLines) throw Error(`Line range ${from}..${to} exceeds the ${maxLines}-line limit`)

  const args = [
    '--no-pager',
    '--literal-pathspecs',
    '-c',
    'core.quotepath=false',
    'blame',
    '--porcelain',
    '-L',
    `${from},${to}`
  ]
  if (body !== undefined) args.push('--contents', '-')
  args.push('--', file)

  try {
    const out = await run(root, 'git', args, body !== undefined ? { input: body } : undefined)
    return parseBlame(out)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (/no such ref: HEAD|no such path .* in HEAD/i.test(message)) {
      return ownRange(root, file, from, to, body)
    }
    const only = message.match(/has only (\d+) lines?/)
    if (only) {
      const n = Number(only[1])
      throw Error(`Line ${from} is past the end of ${file} (has ${n} ${n === 1 ? 'line' : 'lines'})`)
    }
    throw error
  }
}
