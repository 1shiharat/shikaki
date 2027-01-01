export type Inline =
  | { type: 'text'; text: string }
  | { type: 'code'; text: string }
  | { type: 'strong' | 'em' | 'del'; children: Inline[] }
  | { type: 'link'; href: string; children: Inline[] }
  | { type: 'file'; path: string; line?: number; text: string }
  | { type: 'break' }
export type Item = { checked?: boolean; blocks: Block[] }
export type Block =
  | { type: 'paragraph'; children: Inline[] }
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; children: Inline[] }
  | { type: 'code'; language: string; text: string; open: boolean }
  | { type: 'list'; ordered: boolean; start: number; tight: boolean; items: Item[] }
  | { type: 'quote'; blocks: Block[] }
  | { type: 'table'; align: ('left' | 'center' | 'right' | null)[]; head: Inline[][]; rows: Inline[][][] }
  | { type: 'rule' }

const MAX_DEPTH = 12
const MAX_LINK_PAREN_DEPTH = 32
const INLINE_SPECIAL = /[\\`*_~[<\n\r:]/
const ASCII_PUNCT = /^[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]$/
const UNICODE_PUNCT = /^[\p{P}\p{S}]$/u
const CJK_OR_FULLWIDTH =
  /^[\u1100-\u11FF\u3000-\u303F\u3040-\u30FF\u31F0-\u31FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFFEF]$/
const URL_STOP = /[\s<>"'`\u3000。、）」』】〕〉》「『（【〔〈《！？：；・]/
const URL_TRAILING_PUNCT = /^[.,:;!?~'"*_。、）」』】〕〉》！？：；・]$/
const ALLOWED_URL_SCHEME = /^https?:\/\//i
const MAILTO_SCHEME = /^mailto:/i
const FILE_SCHEME = /^file:/i
const WINDOWS_DRIVE = /^[a-zA-Z]:[\\/]/

type Line = { text: string; start: number; end: number }

function splitLines(text: string): Line[] {
  const lines: Line[] = []
  let i = 0
  const n = text.length
  while (i < n) {
    const start = i
    while (i < n && text.charCodeAt(i) !== 10 && text.charCodeAt(i) !== 13) i++
    const contentEnd = i
    if (i < n) {
      if (text.charCodeAt(i) === 13 && i + 1 < n && text.charCodeAt(i + 1) === 10) i += 2
      else i += 1
    }
    lines.push({ text: text.slice(start, contentEnd), start, end: i })
  }
  return lines
}

function isBlank(line: string): boolean {
  for (let i = 0; i < line.length; i++) {
    const c = line.charCodeAt(i)
    if (c !== 32 && c !== 9) return false
  }
  return true
}

function measureIndent(line: string): { cols: number; index: number } {
  let cols = 0
  let i = 0
  while (i < line.length) {
    const c = line.charCodeAt(i)
    if (c === 32) {
      cols += 1
      i += 1
    } else if (c === 9) {
      cols += 4 - (cols % 4)
      i += 1
    } else {
      break
    }
  }
  return { cols, index: i }
}

function stripIndent(line: string, targetCols: number): string {
  let cols = 0
  let i = 0
  while (i < line.length && cols < targetCols) {
    const c = line.charCodeAt(i)
    if (c === 32) {
      cols += 1
      i += 1
    } else if (c === 9) {
      const next = cols + (4 - (cols % 4))
      i += 1
      if (next > targetCols) return ' '.repeat(next - targetCols) + line.slice(i)
      cols = next
    } else {
      break
    }
  }
  return line.slice(i)
}

function unescapeAsciiPunct(text: string): string {
  if (!text.includes('\\')) return text
  let out = ''
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 92 && i + 1 < text.length && ASCII_PUNCT.test(text[i + 1])) {
      out += text[i + 1]
      i += 1
    } else {
      out += text[i]
    }
  }
  return out
}

function isThematicBreak(line: string): boolean {
  const { cols, index } = measureIndent(line)
  if (cols > 3 || index >= line.length) return false
  const ch = line[index]
  if (ch !== '-' && ch !== '*' && ch !== '_') return false
  let count = 0
  for (let i = index; i < line.length; i++) {
    const c = line[i]
    if (c === ch) count += 1
    else if (c !== ' ' && c !== '\t') return false
  }
  return count >= 3
}

function matchHeading(line: string): { level: 1 | 2 | 3 | 4 | 5 | 6; content: string } | null {
  const { cols, index } = measureIndent(line)
  if (cols > 3 || index >= line.length || line.charCodeAt(index) !== 35) return null
  let i = index
  while (i < line.length && line.charCodeAt(i) === 35 && i - index < 7) i++
  const level = i - index
  if (level < 1 || level > 6) return null
  if (i < line.length && line.charCodeAt(i) !== 32 && line.charCodeAt(i) !== 9) return null
  let content = line.slice(i).replace(/^[ \t]+|[ \t]+$/g, '')
  let end = content.length
  while (end > 0 && content.charCodeAt(end - 1) === 35) end--
  if (end === 0) content = ''
  else if (end < content.length && (content.charCodeAt(end - 1) === 32 || content.charCodeAt(end - 1) === 9))
    content = content.slice(0, end).replace(/[ \t]+$/, '')
  return { level: level as 1 | 2 | 3 | 4 | 5 | 6, content }
}

type FenceInfo = { char: '`' | '~'; len: number; indent: number; language: string }

function matchFenceOpen(line: string): FenceInfo | null {
  const { cols, index } = measureIndent(line)
  if (cols > 3 || index >= line.length) return null
  const ch = line[index]
  if (ch !== '`' && ch !== '~') return null
  let i = index
  while (i < line.length && line[i] === ch) i++
  const len = i - index
  if (len < 3) return null
  const info = line.slice(i)
  if (ch === '`' && info.includes('`')) return null
  return { char: ch, len, indent: cols, language: unescapeAsciiPunct(info.trim()) }
}

function isFenceClose(line: string, char: '`' | '~', minLen: number): boolean {
  const { cols, index } = measureIndent(line)
  if (cols > 3 || index >= line.length || line[index] !== char) return false
  let i = index
  while (i < line.length && line[i] === char) i++
  if (i - index < minLen) return false
  while (i < line.length) {
    const c = line.charCodeAt(i)
    if (c !== 32 && c !== 9) return false
    i++
  }
  return true
}

function matchQuote(line: string): string | null {
  const { cols, index } = measureIndent(line)
  if (cols > 3 || index >= line.length || line.charCodeAt(index) !== 62) return null
  const next = index + 1
  if (next >= line.length) return ''
  const c = line.charCodeAt(next)
  if (c === 32) return line.slice(next + 1)
  if (c === 9) {
    const colAfter = cols + 1
    const tabWidth = 4 - (colAfter % 4)
    return ' '.repeat(tabWidth - 1) + line.slice(next + 1)
  }
  return line.slice(next)
}

type ListMarker = {
  ordered: boolean
  start: number
  delimiter: string
  baseIndent: number
  contentIndent: number
  rest: string
}

function matchListMarker(line: string): ListMarker | null {
  const { cols, index } = measureIndent(line)
  if (cols > 3 || index >= line.length) return null
  const first = line[index]
  let ordered = false
  let start = 1
  let delimiter = ''
  let afterMarker = index
  if (first === '-' || first === '+' || first === '*') {
    delimiter = first
    afterMarker = index + 1
  } else if (first >= '0' && first <= '9') {
    let i = index
    while (i < line.length && line[i] >= '0' && line[i] <= '9' && i - index < 10) i++
    const digits = i - index
    if (digits < 1 || digits > 9 || i >= line.length) return null
    const sep = line[i]
    if (sep !== '.' && sep !== ')') return null
    ordered = true
    start = Number(line.slice(index, i))
    delimiter = sep
    afterMarker = i + 1
  } else {
    return null
  }
  if (afterMarker >= line.length) return null
  const nextCh = line.charCodeAt(afterMarker)
  if (nextCh !== 32 && nextCh !== 9) return null
  const markerEndCol = cols + (afterMarker - index)
  let col = markerEndCol
  let j = afterMarker
  while (j < line.length) {
    const c = line.charCodeAt(j)
    if (c === 32) {
      col += 1
      j += 1
    } else if (c === 9) {
      col += 4 - (col % 4)
      j += 1
    } else {
      break
    }
  }
  const spacesAfter = col - markerEndCol
  const emptyRest = j >= line.length
  const effectiveSpaces = emptyRest || spacesAfter >= 5 ? 1 : spacesAfter
  const contentIndent = markerEndCol + effectiveSpaces
  const rest = emptyRest ? '' : stripIndent(line.slice(afterMarker), effectiveSpaces)
  return { ordered, start, delimiter, baseIndent: cols, contentIndent, rest }
}

type BacktickIndex = Map<number, number[]>

function indexBackticks(text: string): BacktickIndex {
  const index: BacktickIndex = new Map()
  let i = 0
  while (i < text.length) {
    if (text.charCodeAt(i) === 96) {
      const start = i
      while (i < text.length && text.charCodeAt(i) === 96) i++
      const len = i - start
      let list = index.get(len)
      if (!list) {
        list = []
        index.set(len, list)
      }
      list.push(start)
    } else {
      i++
    }
  }
  return index
}

function findMatchingBacktick(
  index: BacktickIndex,
  cursors: Map<number, number>,
  len: number,
  afterPos: number
): number {
  const list = index.get(len)
  if (!list) return -1
  let c = cursors.get(len) ?? 0
  while (c < list.length && list[c] <= afterPos) c++
  cursors.set(len, c)
  return c < list.length ? list[c] : -1
}

function splitTableRow(line: string): string[] {
  let start = 0
  let end = line.length
  while (start < end && (line.charCodeAt(start) === 32 || line.charCodeAt(start) === 9)) start++
  while (end > start && (line.charCodeAt(end - 1) === 32 || line.charCodeAt(end - 1) === 9)) end--
  const trimmed = line.slice(start, end)
  const hasTicks = trimmed.includes('`')
  const ticks = hasTicks ? indexBackticks(trimmed) : null
  const cursors = hasTicks ? new Map<number, number>() : null
  const pipePositions: number[] = []
  let i = 0
  while (i < trimmed.length) {
    const ch = trimmed.charCodeAt(i)
    if (ch === 92 && i + 1 < trimmed.length) {
      i += 2
      continue
    }
    if (ch === 96 && ticks && cursors) {
      const runStart = i
      while (i < trimmed.length && trimmed.charCodeAt(i) === 96) i++
      const runLen = i - runStart
      const closePos = findMatchingBacktick(ticks, cursors, runLen, runStart)
      if (closePos !== -1) i = closePos + runLen
      continue
    }
    if (ch === 124) pipePositions.push(i)
    i++
  }
  let left = 0
  let right = trimmed.length
  let pipeStart = 0
  let pipeEnd = pipePositions.length
  if (pipeEnd > 0 && pipePositions[0] === 0) {
    left = 1
    pipeStart = 1
  }
  if (pipeEnd > pipeStart && pipePositions[pipeEnd - 1] === trimmed.length - 1) {
    right = trimmed.length - 1
    pipeEnd -= 1
  }
  const cells: string[] = []
  let prev = left
  for (let p = pipeStart; p < pipeEnd; p++) {
    cells.push(trimmed.slice(prev, pipePositions[p]).trim())
    prev = pipePositions[p] + 1
  }
  cells.push(trimmed.slice(prev, right).trim())
  return cells
}

function parseTableAlign(line: string): ('left' | 'center' | 'right' | null)[] | null {
  if (!line.includes('|')) return null
  const cells = splitTableRow(line)
  if (cells.length === 0) return null
  const align: ('left' | 'center' | 'right' | null)[] = []
  for (const cell of cells) {
    if (!/^:?-{1,}:?$/.test(cell)) return null
    const left = cell.startsWith(':')
    const right = cell.endsWith(':')
    align.push(left && right ? 'center' : left ? 'left' : right ? 'right' : null)
  }
  return align
}

function matchTableHeader(
  lines: Line[],
  index: number
): { align: ('left' | 'center' | 'right' | null)[]; headCells: string[] } | null {
  if (index + 1 >= lines.length) return null
  const align = parseTableAlign(lines[index + 1].text)
  if (!align) return null
  const headCells = splitTableRow(lines[index].text)
  if (headCells.length !== align.length) return null
  return { align, headCells }
}

function canInterruptParagraph(lines: Line[], index: number, depth: number): boolean {
  const line = lines[index].text
  if (isBlank(line)) return true
  if (matchHeading(line) !== null) return true
  if (matchFenceOpen(line) !== null) return true
  if (isThematicBreak(line)) return true
  if (depth < MAX_DEPTH && matchQuote(line) !== null) return true
  if (depth < MAX_DEPTH) {
    const marker = matchListMarker(line)
    if (marker && marker.rest.length > 0 && (!marker.ordered || marker.start === 1)) return true
  }
  if (matchTableHeader(lines, index) !== null) return true
  return false
}

function isTableTerminator(lines: Line[], index: number, depth: number): boolean {
  const line = lines[index].text
  if (isBlank(line)) return true
  if (matchHeading(line) !== null) return true
  if (matchFenceOpen(line) !== null) return true
  if (isThematicBreak(line)) return true
  if (depth < MAX_DEPTH && matchQuote(line) !== null) return true
  if (depth < MAX_DEPTH && matchListMarker(line) !== null) return true
  return false
}

function hasBlankBetweenDirectBlocks(lines: Line[], depth: number): boolean {
  let i = 0
  while (i < lines.length && isBlank(lines[i].text)) i++
  let sawBlock = false
  while (i < lines.length) {
    if (isBlank(lines[i].text)) {
      let j = i
      while (j < lines.length && isBlank(lines[j].text)) j++
      if (sawBlock && j < lines.length) return true
      i = j
      continue
    }
    i = scanBlockEnd(lines, i, depth)
    sawBlock = true
  }
  return false
}

type ScannedList = {
  ordered: boolean
  start: number
  looseBetweenItems: boolean
  rawItems: { lines: string[]; checked?: boolean }[]
  next: number
}

function scanList(lines: Line[], start: number): ScannedList {
  const first = matchListMarker(lines[start].text)
  if (!first) throw Error('Expected list marker')
  const rawItems: { lines: string[]; checked?: boolean }[] = []
  let looseBetweenItems = false
  let i = start
  let current = first

  while (true) {
    const itemLines: string[] = []
    let checked: boolean | undefined
    const taskMatch = current.rest.match(/^\[([ xX])\][ \t]+(.*)$/)
    if (taskMatch) {
      checked = taskMatch[1] !== ' '
      itemLines.push(taskMatch[2])
    } else {
      itemLines.push(current.rest)
    }

    i += 1
    while (i < lines.length) {
      let blanks = 0
      while (i + blanks < lines.length && isBlank(lines[i + blanks].text)) blanks++
      const j = i + blanks
      if (j >= lines.length) break
      const ind = measureIndent(lines[j].text)
      if (ind.cols >= current.contentIndent) {
        for (let b = 0; b < blanks; b++) itemLines.push('')
        itemLines.push(stripIndent(lines[j].text, current.contentIndent))
        i = j + 1
        continue
      }
      break
    }

    rawItems.push(checked === undefined ? { lines: itemLines } : { lines: itemLines, checked })

    let blanks = 0
    while (i + blanks < lines.length && isBlank(lines[i + blanks].text)) blanks++
    const j = i + blanks
    if (j >= lines.length) break
    if (isThematicBreak(lines[j].text)) break
    const nextMarker = matchListMarker(lines[j].text)
    if (nextMarker && nextMarker.ordered === first.ordered && nextMarker.delimiter === first.delimiter) {
      if (blanks > 0) looseBetweenItems = true
      current = nextMarker
      i = j
      continue
    }
    break
  }

  return { ordered: first.ordered, start: first.start, looseBetweenItems, rawItems, next: i }
}

function scanBlockEnd(lines: Line[], start: number, depth: number): number {
  const line = lines[start].text
  if (matchHeading(line) !== null) return start + 1
  const fence = matchFenceOpen(line)
  if (fence) {
    let i = start + 1
    while (i < lines.length) {
      if (isFenceClose(lines[i].text, fence.char, fence.len)) return i + 1
      i++
    }
    return lines.length
  }
  if (isThematicBreak(line)) return start + 1
  if (depth < MAX_DEPTH && matchQuote(line) !== null) {
    let i = start + 1
    while (i < lines.length && matchQuote(lines[i].text) !== null) i++
    return i
  }
  if (depth < MAX_DEPTH && matchListMarker(line) !== null) {
    return scanList(lines, start).next
  }
  if (matchTableHeader(lines, start) !== null) {
    let i = start + 2
    while (i < lines.length && !isTableTerminator(lines, i, depth)) i++
    return i
  }
  let i = start + 1
  while (i < lines.length && !canInterruptParagraph(lines, i, depth)) i++
  return i
}

function parseBlocksFromLines(lines: Line[], depth: number): Block[] {
  const blocks: Block[] = []
  let i = 0
  while (i < lines.length) {
    if (isBlank(lines[i].text)) {
      i++
      continue
    }
    const line = lines[i].text
    const heading = matchHeading(line)
    if (heading) {
      blocks.push({ type: 'heading', level: heading.level, children: parseInline(heading.content) })
      i++
      continue
    }
    const fence = matchFenceOpen(line)
    if (fence) {
      const codeLines: string[] = []
      let open = true
      i++
      while (i < lines.length) {
        if (isFenceClose(lines[i].text, fence.char, fence.len)) {
          open = false
          i++
          break
        }
        codeLines.push(stripIndent(lines[i].text, fence.indent))
        i++
      }
      blocks.push({ type: 'code', language: fence.language, text: codeLines.join('\n'), open })
      continue
    }
    if (isThematicBreak(line)) {
      blocks.push({ type: 'rule' })
      i++
      continue
    }
    if (depth < MAX_DEPTH) {
      const firstQuote = matchQuote(line)
      if (firstQuote !== null) {
        const quoted: Line[] = [{ text: firstQuote, start: 0, end: 0 }]
        i++
        while (i < lines.length) {
          const next = matchQuote(lines[i].text)
          if (next === null) break
          quoted.push({ text: next, start: 0, end: 0 })
          i++
        }
        blocks.push({ type: 'quote', blocks: parseBlocksFromLines(quoted, depth + 1) })
        continue
      }
      if (matchListMarker(line) !== null) {
        const scanned = scanList(lines, i)
        let tight = !scanned.looseBetweenItems
        const items: Item[] = scanned.rawItems.map((raw) => {
          const innerLines: Line[] = raw.lines.map((t) => ({ text: t, start: 0, end: 0 }))
          if (tight && hasBlankBetweenDirectBlocks(innerLines, depth + 1)) tight = false
          const itemBlocks = parseBlocksFromLines(innerLines, depth + 1)
          return raw.checked === undefined
            ? { blocks: itemBlocks }
            : { checked: raw.checked, blocks: itemBlocks }
        })
        blocks.push({
          type: 'list',
          ordered: scanned.ordered,
          start: scanned.start,
          tight,
          items
        })
        i = scanned.next
        continue
      }
    }
    const tableHeader = matchTableHeader(lines, i)
    if (tableHeader) {
      const head = tableHeader.headCells.map((cell) => parseInline(cell))
      const rows: Inline[][][] = []
      i += 2
      while (i < lines.length && !isTableTerminator(lines, i, depth)) {
        const cells = splitTableRow(lines[i].text)
        const row: Inline[][] = []
        for (let c = 0; c < tableHeader.align.length; c++) {
          row.push(c < cells.length ? parseInline(cells[c]) : [])
        }
        rows.push(row)
        i++
      }
      blocks.push({ type: 'table', align: tableHeader.align, head, rows })
      continue
    }
    const paraLines: string[] = [line.replace(/^[ \t]+/, '')]
    i++
    while (i < lines.length && !canInterruptParagraph(lines, i, depth)) {
      paraLines.push(lines[i].text.replace(/^[ \t]+/, ''))
      i++
    }
    paraLines[paraLines.length - 1] = paraLines[paraLines.length - 1].replace(/[ \t]+$/, '')
    blocks.push({ type: 'paragraph', children: parseInline(paraLines.join('\n')) })
  }
  return blocks
}

export function parseMarkdown(text: string): Block[] {
  if (!text) return []
  return parseBlocksFromLines(splitLines(text), 0)
}

/** Split into independently parseable pieces so finished blocks keep identity while streaming. */
export function splitBlocks(text: string): string[] {
  if (!text) return []
  const lines = splitLines(text)
  if (lines.length === 0) return []
  const pieces: string[] = []
  let i = 0
  let pieceStart = 0
  while (i < lines.length && isBlank(lines[i].text)) i++
  if (i >= lines.length) return [text]
  while (i < lines.length) {
    const end = scanBlockEnd(lines, i, 0)
    let next = end
    while (next < lines.length && isBlank(lines[next].text)) next++
    pieces.push(text.slice(pieceStart, lines[next - 1].end))
    pieceStart = lines[next - 1].end
    i = next
  }
  return pieces
}

// Inline AST builder using CommonMark's linear-time linked-list and delimiter-stack strategy.

type INode =
  | { kind: 'text'; text: string; prev: INode | null; next: INode | null }
  | { kind: 'code'; text: string; raw: string; prev: INode | null; next: INode | null }
  | { kind: 'break'; prev: INode | null; next: INode | null }
  | {
      kind: 'wrap'
      tag: 'strong' | 'em' | 'del'
      openRaw: string
      closeRaw: string
      firstChild: INode | null
      prev: INode | null
      next: INode | null
    }
  | {
      kind: 'link'
      href: string
      autolink: boolean
      openRaw: string
      closeRaw: string
      firstChild: INode | null
      prev: INode | null
      next: INode | null
    }
  | {
      kind: 'file'
      path: string
      line?: number
      text: string
      raw: string
      prev: INode | null
      next: INode | null
    }

type Delim = {
  char: '*' | '_' | '~'
  origLen: number
  count: number
  canOpen: boolean
  canClose: boolean
  node: Extract<INode, { kind: 'text' }>
  prev: Delim | null
  next: Delim | null
}

type Bracket = {
  node: Extract<INode, { kind: 'text' }>
  startPos: number
  active: boolean
  delimBottom: Delim | null
  prev: Bracket | null
}

function isWs(ch: string): boolean {
  return !ch || /\s/.test(ch)
}

function isCjkOrFw(ch: string): boolean {
  return !!ch && CJK_OR_FULLWIDTH.test(ch)
}

function isUniPunct(ch: string): boolean {
  return !!ch && UNICODE_PUNCT.test(ch)
}

function isAscPunct(ch: string): boolean {
  return !!ch && ASCII_PUNCT.test(ch)
}

function delimiterFlanking(
  char: '*' | '_' | '~',
  before: string,
  after: string
): { canOpen: boolean; canClose: boolean } {
  const afterWs = isWs(after)
  const beforeWs = isWs(before)
  const leftFlanking =
    !afterWs &&
    (!isAscPunct(after) || beforeWs || isUniPunct(before) || isCjkOrFw(before) || isCjkOrFw(after))
  const rightFlanking =
    !beforeWs &&
    (!isAscPunct(before) || afterWs || isUniPunct(after) || isCjkOrFw(after) || isCjkOrFw(before))
  if (char === '_') {
    return {
      canOpen: leftFlanking && (!rightFlanking || isUniPunct(before) || isCjkOrFw(before)),
      canClose: rightFlanking && (!leftFlanking || isUniPunct(after) || isCjkOrFw(after))
    }
  }
  return { canOpen: leftFlanking, canClose: rightFlanking }
}

function canStartAutolink(prevChar: string): boolean {
  if (!prevChar) return true
  if (/\s/.test(prevChar)) return true
  if (prevChar === ':' || prevChar === '/' || prevChar === '_') return false
  return isUniPunct(prevChar) || isCjkOrFw(prevChar)
}

function scanBareUrl(text: string, start: number): number {
  const slice = text.slice(start, start + 8)
  if (!ALLOWED_URL_SCHEME.test(slice)) return -1
  const schemeEnd = start + (slice[4] === ':' ? 7 : 8)
  let end = schemeEnd
  let parenDepth = 0
  let squareDepth = 0
  let braceDepth = 0
  while (end < text.length) {
    const ch = text[end]
    if (URL_STOP.test(ch)) break
    if (ch === '(') parenDepth++
    else if (ch === ')') {
      if (parenDepth === 0) break
      parenDepth--
    } else if (ch === '[') squareDepth++
    else if (ch === ']') {
      if (squareDepth === 0) break
      squareDepth--
    } else if (ch === '{') braceDepth++
    else if (ch === '}') {
      if (braceDepth === 0) break
      braceDepth--
    }
    end++
  }
  while (end > schemeEnd) {
    const last = text[end - 1]
    if (URL_TRAILING_PUNCT.test(last)) {
      end--
      continue
    }
    if (last === ')' || last === ']' || last === '}') {
      const open = last === ')' ? '(' : last === ']' ? '[' : '{'
      let openCount = 0
      let closeCount = 0
      for (let k = schemeEnd; k < end; k++) {
        if (text[k] === open) openCount++
        else if (text[k] === last) closeCount++
      }
      if (closeCount > openCount) {
        end--
        continue
      }
    }
    break
  }
  if (end <= schemeEnd) return -1
  return end
}

function scanAngleAutolink(text: string, start: number): { href: string; end: number } | null {
  let i = start + 1
  while (i < text.length) {
    const c = text.charCodeAt(i)
    if (c === 62) {
      const inner = text.slice(start + 1, i)
      if (
        (ALLOWED_URL_SCHEME.test(inner) && inner.length > (inner[4] === ':' ? 7 : 8)) ||
        (MAILTO_SCHEME.test(inner) && inner.length > 7)
      ) {
        return { href: inner, end: i + 1 }
      }
      return null
    }
    if (c === 60 || c <= 32) return null
    i++
  }
  return null
}

function parseLinkDest(text: string, openParenPos: number): { dest: string; end: number } | null {
  let i = openParenPos + 1
  const n = text.length
  while (i < n && (text.charCodeAt(i) === 32 || text.charCodeAt(i) === 9)) i++
  if (i >= n) return null
  let dest = ''
  if (text.charCodeAt(i) === 60) {
    i++
    const destStart = i
    while (i < n) {
      const c = text.charCodeAt(i)
      if (c === 92 && i + 1 < n) {
        i += 2
        continue
      }
      if (c === 62) {
        dest = unescapeAsciiPunct(text.slice(destStart, i))
        i++
        break
      }
      if (c === 60 || c === 10 || c === 13) return null
      i++
    }
    if (i > n || text.charCodeAt(i - 1) !== 62) return null
  } else {
    const destStart = i
    let parenDepth = 0
    while (i < n) {
      const c = text.charCodeAt(i)
      if (c === 92 && i + 1 < n && ASCII_PUNCT.test(text[i + 1])) {
        i += 2
        continue
      }
      if (c === 40) {
        parenDepth++
        if (parenDepth > MAX_LINK_PAREN_DEPTH) return null
        i++
        continue
      }
      if (c === 41) {
        if (parenDepth === 0) break
        parenDepth--
        i++
        continue
      }
      if (c <= 32) break
      i++
    }
    dest = unescapeAsciiPunct(text.slice(destStart, i))
  }
  let sawSpace = false
  while (i < n && (text.charCodeAt(i) === 32 || text.charCodeAt(i) === 9)) {
    sawSpace = true
    i++
  }
  if (i < n && sawSpace) {
    const q = text.charCodeAt(i)
    if (q === 34 || q === 39 || q === 40) {
      const closeQ = q === 40 ? 41 : q
      i++
      let closed = false
      while (i < n) {
        const c = text.charCodeAt(i)
        if (c === 92 && i + 1 < n) {
          i += 2
          continue
        }
        if (c === 10 || c === 13) return null
        if (c === closeQ) {
          i++
          closed = true
          break
        }
        i++
      }
      if (!closed) return null
      while (i < n && (text.charCodeAt(i) === 32 || text.charCodeAt(i) === 9)) i++
    }
  }
  if (i >= n || text.charCodeAt(i) !== 41) return null
  return { dest: dest.trim(), end: i + 1 }
}

type DestKind =
  { kind: 'link'; href: string } | { kind: 'file'; path: string; line?: number } | { kind: 'reject' }

function parseFilePathAndLine(raw: string): { path: string; line?: number } | null {
  let target = raw
  let line: number | undefined
  const hashMatch = target.match(/#L(\d+)(?:(?:-L?\d+)|(?:C\d+))?$/i)
  if (hashMatch) {
    const parsed = Number(hashMatch[1])
    if (parsed >= 1) {
      line = parsed
      target = target.slice(0, target.length - hashMatch[0].length)
    }
  } else {
    const colonMatch = target.match(/:(\d+)(?::\d+)?$/)
    if (colonMatch) {
      const parsed = Number(colonMatch[1])
      const before = target.slice(0, target.length - colonMatch[0].length)
      if (parsed >= 1 && before.length > 0 && !WINDOWS_DRIVE.test(target.slice(before.length - 1))) {
        line = parsed
        target = before
      }
    }
  }
  if (!target) return null
  return line === undefined ? { path: target } : { path: target, line }
}

function decodeFileUri(uri: string): string {
  let rest = uri.slice(5)
  if (rest.startsWith('///')) {
    rest = rest.slice(2)
    if (WINDOWS_DRIVE.test(rest.slice(1))) rest = rest.slice(1)
  } else if (rest.startsWith('//localhost/')) {
    rest = rest.slice(11)
  } else if (rest.startsWith('//')) {
    rest = rest.slice(2)
  }
  try {
    return decodeURIComponent(rest)
  } catch {
    return rest
  }
}

function classifyDest(rawDest: string): DestKind {
  const dest = rawDest.trim()
  if (!dest) return { kind: 'reject' }
  for (let i = 0; i < dest.length; i++) {
    if (dest.charCodeAt(i) < 32) return { kind: 'reject' }
  }
  if (ALLOWED_URL_SCHEME.test(dest)) {
    const hostStart = dest[4] === ':' ? 7 : 8
    return dest.length > hostStart ? { kind: 'link', href: dest } : { kind: 'reject' }
  }
  if (MAILTO_SCHEME.test(dest)) {
    return dest.length > 7 ? { kind: 'link', href: dest } : { kind: 'reject' }
  }
  if (FILE_SCHEME.test(dest)) {
    const parsed = parseFilePathAndLine(decodeFileUri(dest))
    return parsed ? { kind: 'file', ...parsed } : { kind: 'reject' }
  }
  if (dest.startsWith('//') || dest.startsWith('#')) return { kind: 'reject' }
  if (WINDOWS_DRIVE.test(dest) || dest.startsWith('/') || dest.startsWith('./') || dest.startsWith('../')) {
    const parsed = parseFilePathAndLine(dest)
    return parsed ? { kind: 'file', ...parsed } : { kind: 'reject' }
  }
  const colonIdx = dest.indexOf(':')
  const slashIdx = dest.indexOf('/')
  if (colonIdx !== -1 && (slashIdx === -1 || colonIdx < slashIdx)) {
    const before = dest.slice(0, colonIdx)
    const after = dest.slice(colonIdx + 1)
    if (/^\d+(?::\d+)?$/.test(after) && before.includes('.')) {
      const parsed = parseFilePathAndLine(dest)
      return parsed ? { kind: 'file', ...parsed } : { kind: 'reject' }
    }
    return { kind: 'reject' }
  }
  const parsed = parseFilePathAndLine(dest)
  return parsed ? { kind: 'file', ...parsed } : { kind: 'reject' }
}

function extractPlainText(first: INode | null): string {
  const parts: string[] = []
  const stack: (INode | null)[] = [first]
  while (stack.length > 0) {
    let cur = stack.pop() ?? null
    while (cur) {
      if (cur.kind === 'text' || cur.kind === 'code') {
        parts.push(cur.text)
      } else if (cur.kind === 'break') {
        parts.push(' ')
      } else if (cur.kind === 'file') {
        parts.push(cur.text)
      } else {
        if (cur.next) stack.push(cur.next)
        cur = cur.firstChild
        continue
      }
      cur = cur.next
    }
  }
  return parts.join('')
}

function unwrapAutolinks(first: INode | null): INode | null {
  let head = first
  const stack: { node: INode; parent: Extract<INode, { kind: 'wrap' | 'link' }> | null }[] = []
  let cur = first
  while (cur) {
    if (cur.kind === 'link' && cur.autolink) {
      const replacement: INode = {
        kind: 'text',
        text: cur.openRaw + cur.href + cur.closeRaw,
        prev: cur.prev,
        next: cur.next
      }
      if (cur.prev) cur.prev.next = replacement
      else head = replacement
      if (cur.next) cur.next.prev = replacement
      cur = replacement.next
      continue
    }
    if ((cur.kind === 'wrap' || cur.kind === 'link') && cur.firstChild) {
      stack.push({ node: cur.firstChild, parent: cur })
    }
    cur = cur.next
  }
  while (stack.length > 0) {
    const frame = stack.pop()
    if (!frame) break
    let c: INode | null = frame.node
    while (c) {
      if (c.kind === 'link' && c.autolink) {
        const replacement: INode = {
          kind: 'text',
          text: c.openRaw + c.href + c.closeRaw,
          prev: c.prev,
          next: c.next
        }
        if (c.prev) c.prev.next = replacement
        else if (frame.parent) frame.parent.firstChild = replacement
        if (c.next) c.next.prev = replacement
        c = replacement.next
        continue
      }
      if ((c.kind === 'wrap' || c.kind === 'link') && c.firstChild) {
        stack.push({ node: c.firstChild, parent: c })
      }
      c = c.next
    }
  }
  return head
}

function flattenToRawText(first: INode | null): string {
  const parts: string[] = []
  const stack: ({ tag: 'node'; node: INode } | { tag: 'str'; str: string })[] = []
  if (first) stack.push({ tag: 'node', node: first })
  while (stack.length > 0) {
    const item = stack.pop()
    if (!item) break
    if (item.tag === 'str') {
      parts.push(item.str)
      continue
    }
    let cur: INode | null = item.node
    while (cur) {
      if (cur.kind === 'text') {
        parts.push(cur.text)
      } else if (cur.kind === 'code') {
        parts.push(cur.raw)
      } else if (cur.kind === 'file') {
        parts.push(cur.raw)
      } else if (cur.kind === 'break') {
        parts.push('\n')
      } else {
        parts.push(cur.openRaw)
        if (cur.next) stack.push({ tag: 'node', node: cur.next })
        stack.push({ tag: 'str', str: cur.closeRaw })
        cur = cur.firstChild
        continue
      }
      cur = cur.next
    }
  }
  return parts.join('')
}

function pushText(out: Inline[], text: string): void {
  if (!text) return
  const last = out.length > 0 ? out[out.length - 1] : null
  if (last && last.type === 'text') last.text += text
  else out.push({ type: 'text', text })
}

function materialize(head: INode | null): Inline[] {
  const root: Inline[] = []
  type Frame = { cur: INode | null; out: Inline[]; depth: number }
  const stack: Frame[] = [{ cur: head, out: root, depth: 0 }]

  while (stack.length > 0) {
    const frame = stack[stack.length - 1]
    const node = frame.cur
    if (!node) {
      stack.pop()
      continue
    }
    frame.cur = node.next
    if (node.kind === 'text') {
      pushText(frame.out, node.text)
    } else if (node.kind === 'code') {
      frame.out.push({ type: 'code', text: node.text })
    } else if (node.kind === 'break') {
      frame.out.push({ type: 'break' })
    } else if (node.kind === 'file') {
      frame.out.push(
        node.line === undefined
          ? { type: 'file', path: node.path, text: node.text }
          : { type: 'file', path: node.path, line: node.line, text: node.text }
      )
    } else if (frame.depth >= MAX_DEPTH) {
      pushText(frame.out, node.openRaw + flattenToRawText(node.firstChild) + node.closeRaw)
    } else if (node.kind === 'wrap') {
      const children: Inline[] = []
      frame.out.push({ type: node.tag, children })
      stack.push({ cur: node.firstChild, out: children, depth: frame.depth + 1 })
    } else {
      const children: Inline[] = []
      frame.out.push({ type: 'link', href: node.href, children })
      stack.push({ cur: node.firstChild, out: children, depth: frame.depth + 1 })
    }
  }
  return root
}

export function parseInline(text: string): Inline[] {
  if (!text) return []
  if (!INLINE_SPECIAL.test(text)) return [{ type: 'text', text }]

  const hasTicks = text.includes('`')
  const ticks = hasTicks ? indexBackticks(text) : null
  const tickCursors = hasTicks ? new Map<number, number>() : null

  let head: INode | null = null
  let tail: INode | null = null
  let delimHead: Delim | null = null
  let delimTail: Delim | null = null
  let bracketTop: Bracket | null = null

  function appendNode(node: INode): void {
    node.prev = tail
    node.next = null
    if (tail) tail.next = node
    else head = node
    tail = node
  }

  function removeNode(node: INode): void {
    if (node.prev) node.prev.next = node.next
    else head = node.next
    if (node.next) node.next.prev = node.prev
    else tail = node.prev
    node.prev = null
    node.next = null
  }

  function appendText(str: string): Extract<INode, { kind: 'text' }> {
    const node: Extract<INode, { kind: 'text' }> = { kind: 'text', text: str, prev: null, next: null }
    appendNode(node)
    return node
  }

  function removeDelim(d: Delim): void {
    if (d.prev) d.prev.next = d.next
    else delimHead = d.next
    if (d.next) d.next.prev = d.prev
    else delimTail = d.prev
    d.prev = null
    d.next = null
  }

  function processEmphasis(stackBottom: Delim | null): void {
    const openersBottom = new Map<string, Delim | null>()
    let closer = stackBottom ? stackBottom.next : delimHead

    while (closer) {
      if (!closer.canClose) {
        closer = closer.next
        continue
      }
      const key = `${closer.char}:${closer.origLen % 3}:${closer.canOpen ? 1 : 0}`
      const bottom = openersBottom.has(key) ? (openersBottom.get(key) ?? null) : stackBottom
      let opener = closer.prev
      let found = false

      while (opener && opener !== bottom) {
        if (opener.char === closer.char && opener.canOpen) {
          const oddMatch =
            (opener.canClose || closer.canOpen) &&
            closer.origLen % 3 !== 0 &&
            (opener.origLen + closer.origLen) % 3 === 0
          if (!oddMatch) {
            if (closer.char === '~' && (opener.count !== 2 || closer.count !== 2)) {
              opener = opener.prev
              continue
            }
            found = true
            break
          }
        }
        opener = opener.prev
      }

      if (!found || !opener) {
        openersBottom.set(key, closer.prev)
        const nextCloser = closer.next
        if (!closer.canOpen) removeDelim(closer)
        closer = nextCloser
        continue
      }

      const use = closer.char === '~' ? 2 : opener.count >= 2 && closer.count >= 2 ? 2 : 1
      const tag: 'strong' | 'em' | 'del' = closer.char === '~' ? 'del' : use === 2 ? 'strong' : 'em'
      const rawMark = closer.char.repeat(use)

      opener.count -= use
      closer.count -= use
      opener.node.text = opener.node.text.slice(0, opener.count)
      closer.node.text = closer.node.text.slice(0, closer.count)

      const firstInner = opener.node.next === closer.node ? null : opener.node.next
      const lastInner = firstInner ? closer.node.prev : null
      if (firstInner && lastInner) {
        firstInner.prev = null
        lastInner.next = null
      }
      const wrap: Extract<INode, { kind: 'wrap' }> = {
        kind: 'wrap',
        tag,
        openRaw: rawMark,
        closeRaw: rawMark,
        firstChild: firstInner,
        prev: opener.node,
        next: closer.node
      }
      opener.node.next = wrap
      closer.node.prev = wrap

      // Remove intermediate delimiters that were enclosed inside this pair.
      let between = opener.next
      while (between && between !== closer) {
        const nextBetween = between.next
        removeDelim(between)
        between = nextBetween
      }

      if (opener.count === 0) {
        removeNode(opener.node)
        removeDelim(opener)
      }
      if (closer.count === 0) {
        const nextCloser = closer.next
        removeNode(closer.node)
        removeDelim(closer)
        closer = nextCloser
      }
    }

    let d = delimTail
    while (d && d !== stackBottom) {
      const prev = d.prev
      removeDelim(d)
      d = prev
    }
  }

  let i = 0
  const n = text.length
  while (i < n) {
    const c = text.charCodeAt(i)

    if (c === 10 || c === 13) {
      if (tail && tail.kind === 'text') tail.text = tail.text.replace(/[ \t]+$/, '')
      appendNode({ kind: 'break', prev: null, next: null })
      i += c === 13 && i + 1 < n && text.charCodeAt(i + 1) === 10 ? 2 : 1
      while (i < n && (text.charCodeAt(i) === 32 || text.charCodeAt(i) === 9)) i++
      continue
    }

    if (c === 92) {
      if (i + 1 < n) {
        const nextC = text.charCodeAt(i + 1)
        if (nextC === 10 || nextC === 13) {
          appendNode({ kind: 'break', prev: null, next: null })
          i += nextC === 13 && i + 2 < n && text.charCodeAt(i + 2) === 10 ? 3 : 2
          while (i < n && (text.charCodeAt(i) === 32 || text.charCodeAt(i) === 9)) i++
          continue
        }
        if (ASCII_PUNCT.test(text[i + 1])) {
          appendText(text[i + 1])
          i += 2
          continue
        }
      }
      appendText('\\')
      i++
      continue
    }

    if (c === 96 && ticks && tickCursors) {
      const start = i
      while (i < n && text.charCodeAt(i) === 96) i++
      const len = i - start
      const closePos = findMatchingBacktick(ticks, tickCursors, len, start)
      if (closePos !== -1) {
        let content = text.slice(i, closePos).replace(/\r\n|\r|\n/g, ' ')
        if (content.length >= 2 && content.startsWith(' ') && content.endsWith(' ') && /[^ ]/.test(content))
          content = content.slice(1, -1)
        const endPos = closePos + len
        appendNode({ kind: 'code', text: content, raw: text.slice(start, endPos), prev: null, next: null })
        i = endPos
      } else {
        appendText(text.slice(start, i))
      }
      continue
    }

    if (c === 60) {
      const auto = scanAngleAutolink(text, i)
      if (auto) {
        const child: INode = { kind: 'text', text: auto.href, prev: null, next: null }
        appendNode({
          kind: 'link',
          href: auto.href,
          autolink: true,
          openRaw: '<',
          closeRaw: '>',
          firstChild: child,
          prev: null,
          next: null
        })
        i = auto.end
        continue
      }
      appendText('<')
      i++
      continue
    }

    if ((c === 104 || c === 72) && canStartAutolink(i > 0 ? text[i - 1] : '')) {
      const endPos = scanBareUrl(text, i)
      if (endPos !== -1) {
        const href = text.slice(i, endPos)
        const child: INode = { kind: 'text', text: href, prev: null, next: null }
        appendNode({
          kind: 'link',
          href,
          autolink: true,
          openRaw: '',
          closeRaw: '',
          firstChild: child,
          prev: null,
          next: null
        })
        i = endPos
        continue
      }
    }

    if (c === 91) {
      const node = appendText('[')
      bracketTop = { node, startPos: i, active: true, delimBottom: delimTail, prev: bracketTop }
      i++
      continue
    }

    if (c === 93) {
      const opener: Bracket | null = bracketTop
      if (opener) bracketTop = opener.prev
      if (opener && opener.active && i + 1 < n && text.charCodeAt(i + 1) === 40) {
        const parsed = parseLinkDest(text, i + 1)
        if (parsed) {
          const destKind = classifyDest(parsed.dest)
          if (destKind.kind === 'reject') {
            // Keep disallowed schemes as literal text without letting inner links or emphasis survive.
            let d = delimTail
            while (d && d !== opener.delimBottom) {
              const prev = d.prev
              removeDelim(d)
              d = prev
            }
            const beforeOpener = opener.node.prev
            if (beforeOpener) beforeOpener.next = null
            else head = null
            tail = beforeOpener
            appendText(text.slice(opener.startPos, parsed.end))
            i = parsed.end
            continue
          }

          processEmphasis(opener.delimBottom)
          const rawFirstChild = opener.node.next
          const beforeOpener = opener.node.prev
          if (rawFirstChild) rawFirstChild.prev = null
          const firstChild = unwrapAutolinks(rawFirstChild)
          if (beforeOpener) beforeOpener.next = null
          else head = null
          tail = beforeOpener

          if (destKind.kind === 'link') {
            appendNode({
              kind: 'link',
              href: destKind.href,
              autolink: false,
              openRaw: '[',
              closeRaw: text.slice(i, parsed.end),
              firstChild,
              prev: null,
              next: null
            })
          } else {
            appendNode({
              kind: 'file',
              path: destKind.path,
              line: destKind.line,
              text: extractPlainText(firstChild),
              raw: text.slice(opener.startPos, parsed.end),
              prev: null,
              next: null
            })
          }

          let b = bracketTop
          while (b) {
            b.active = false
            b = b.prev
          }
          i = parsed.end
          continue
        }
      }
      appendText(']')
      i++
      continue
    }

    if (c === 42 || c === 95 || c === 126) {
      const ch = text[i] as '*' | '_' | '~'
      const start = i
      while (i < n && text.charCodeAt(i) === c) i++
      const len = i - start
      const node = appendText(text.slice(start, i))
      if (ch !== '~' || len === 2) {
        const before = start > 0 ? text[start - 1] : ''
        const after = i < n ? text[i] : ''
        const { canOpen, canClose } = delimiterFlanking(ch, before, after)
        if (canOpen || canClose) {
          const delim: Delim = {
            char: ch,
            origLen: len,
            count: len,
            canOpen,
            canClose,
            node,
            prev: delimTail,
            next: null
          }
          if (delimTail) delimTail.next = delim
          else delimHead = delim
          delimTail = delim
        }
      }
      continue
    }

    const start = i
    i++
    while (i < n) {
      const ch = text.charCodeAt(i)
      if (
        ch === 10 ||
        ch === 13 ||
        ch === 92 ||
        ch === 96 ||
        ch === 60 ||
        ch === 91 ||
        ch === 93 ||
        ch === 42 ||
        ch === 95 ||
        ch === 126
      ) {
        break
      }
      if (
        (ch === 104 || ch === 72) &&
        canStartAutolink(text[i - 1]) &&
        ALLOWED_URL_SCHEME.test(text.slice(i, i + 8))
      ) {
        break
      }
      i++
    }
    appendText(text.slice(start, i))
  }

  processEmphasis(null)
  return materialize(head)
}

const spoken = (parts: Inline[]): string =>
  parts.map((x) => ('children' in x ? spoken(x.children) : x.type === 'break' ? ' ' : x.text)).join('')
const words = (block: Block): string => {
  if (block.type === 'paragraph' || block.type === 'heading') return spoken(block.children)
  if (block.type === 'list') return block.items.flatMap((x) => x.blocks.map(words)).join(' ')
  if (block.type === 'quote') return block.blocks.map(words).join(' ')
  if (block.type === 'table') return block.head.map(spoken).join(' ')
  return block.type === 'code' ? block.text : ''
}
/** The words alone on one line, for places too small to show their form. */
export const plainLine = (text: string) =>
  parseMarkdown(text).map(words).join(' ').replace(/\s+/g, ' ').trim()
