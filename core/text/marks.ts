export type Mark =
  | 'bold'
  | 'italic'
  | 'strike'
  | 'code'
  | 'link'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'plain'
  | 'bullets'
  | 'numbers'
  | 'checks'
  | 'quote'
  | 'block'
  | 'table'
  | 'rule'

/** One replacement in the text, and what is selected after it (positions in the new text). */
export type Edit = { from: number; to: number; insert: string; select: [number, number] }

type InlineMark = 'bold' | 'italic' | 'strike' | 'code'
type LineMark = 'h1' | 'h2' | 'h3' | 'plain' | 'bullets' | 'numbers' | 'checks' | 'quote'

type Span = {
  mark: InlineMark
  openStart: number
  openEnd: number
  closeStart: number
  closeEnd: number
  runOpenStart: number
  runOpenEnd: number
  runCloseStart: number
  runCloseEnd: number
}

type LinkSpan = {
  start: number
  textStart: number
  textEnd: number
  end: number
}

type FencedBlock = {
  blockStart: number
  openLineEnd: number
  contentStart: number
  closeLineStart: number
  blockEnd: number
  closed: boolean
}

type LineRange = { start: number; end: number }

type Patch = { at: number; delLen: number; insLen: number }

type ParsedLine = {
  indentEnd: number
  quotesEnd: number
  firstQuoteLen: number
  afterQuoteIndentEnd: number
  headingLevel: number
  headingEnd: number
  listKind: 'bullets' | 'numbers' | 'checks' | undefined
  listEnd: number
  contentStart: number
  isEmpty: boolean
}

const usualNames = ['Column 1', 'Column 2', 'Column 3']
const wordBefore = /[\p{L}\p{N}_]+$/u
const wordAfter = /^[\p{L}\p{N}_]+/u
const withoutSpaces = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u
const webAddress = /^https?:\/\/\S+$/i

function lineStartAt(body: string, pos: number): number {
  return pos === 0 ? 0 : body.lastIndexOf('\n', pos - 1) + 1
}

function lineEndAt(body: string, pos: number): number {
  const nl = body.indexOf('\n', pos)
  return nl === -1 ? body.length : nl
}

function touchedLines(body: string, from: number, to: number): LineRange[] {
  const firstStart = lineStartAt(body, from)
  const lastPos = to > from && body[to - 1] === '\n' ? to - 1 : to
  const lastEnd = lineEndAt(body, lastPos)
  const lines: LineRange[] = []
  let s = firstStart
  while (s <= lastEnd) {
    const e = lineEndAt(body, s)
    lines.push({ start: s, end: e })
    if (e >= lastEnd) break
    s = e + 1
  }
  return lines
}

function minimalEdit(body: string, from: number, to: number, insert: string, select: [number, number]): Edit {
  let f = from
  let t = to
  let insStart = 0
  let insEnd = insert.length
  while (f < t && insStart < insEnd && body[f] === insert[insStart]) {
    f++
    insStart++
  }
  while (t > f && insEnd > insStart && body[t - 1] === insert[insEnd - 1]) {
    t--
    insEnd--
  }
  return { from: f, to: t, insert: insert.slice(insStart, insEnd), select }
}

function mapPos(pos: number, patches: Patch[]): number {
  let out = pos
  for (const p of patches) {
    if (pos < p.at) break
    if (pos >= p.at + p.delLen) {
      out += p.insLen - p.delLen
    } else {
      out += p.at + p.insLen - pos
      break
    }
  }
  return out
}

export function parseLine(line: string): ParsedLine {
  const len = line.length
  let i = 0
  while (i < len && (line[i] === ' ' || line[i] === '\t')) i++
  const indentEnd = i
  if (indentEnd === len) {
    return {
      indentEnd,
      quotesEnd: indentEnd,
      firstQuoteLen: 0,
      afterQuoteIndentEnd: indentEnd,
      headingLevel: 0,
      headingEnd: indentEnd,
      listKind: undefined,
      listEnd: indentEnd,
      contentStart: indentEnd,
      isEmpty: true
    }
  }

  let firstQuoteLen = 0
  let qPos = indentEnd
  while (qPos < len && line[qPos] === '>') {
    const step = line[qPos + 1] === ' ' ? 2 : 1
    if (firstQuoteLen === 0) firstQuoteLen = step
    qPos += step
    while (qPos < len && (line[qPos] === ' ' || line[qPos] === '\t') && line[qPos + 1] === '>') qPos++
  }
  const quotesEnd = qPos

  let afterQuoteIndentEnd = quotesEnd
  while (
    afterQuoteIndentEnd < len &&
    (line[afterQuoteIndentEnd] === ' ' || line[afterQuoteIndentEnd] === '\t')
  )
    afterQuoteIndentEnd++

  let cursor = afterQuoteIndentEnd
  let headingLevel = 0
  let headingEnd = cursor
  let listKind: 'bullets' | 'numbers' | 'checks' | undefined
  let listEnd = cursor

  const rest = line.slice(cursor)
  const headMatch = /^(#{1,6}) /.exec(rest)
  if (headMatch) {
    headingLevel = headMatch[1].length
    headingEnd = cursor + headMatch[0].length
    cursor = headingEnd
  } else {
    const checkMatch = /^[-*+] \[[ xX]\] /.exec(rest)
    if (checkMatch) {
      listKind = 'checks'
      listEnd = cursor + checkMatch[0].length
      cursor = listEnd
    } else {
      const bulletMatch = /^[-*+] /.exec(rest)
      if (bulletMatch) {
        listKind = 'bullets'
        listEnd = cursor + bulletMatch[0].length
        cursor = listEnd
      } else {
        const numMatch = /^\d+[.)] /.exec(rest)
        if (numMatch) {
          listKind = 'numbers'
          listEnd = cursor + numMatch[0].length
          cursor = listEnd
        }
      }
    }
  }

  let contentStart = cursor
  // Skip a heading that follows a list marker so inline formatting stays inside the text.
  if (listKind) {
    const nestedHead = /^(#{1,6}) /.exec(line.slice(contentStart))
    if (nestedHead) contentStart += nestedHead[0].length
  }

  return {
    indentEnd,
    quotesEnd,
    firstQuoteLen,
    afterQuoteIndentEnd,
    headingLevel,
    headingEnd,
    listKind,
    listEnd,
    contentStart,
    isEmpty: false
  }
}

export function parseLineInline(
  line: string,
  lineStart: number
): { spans: Span[]; links: LinkSpan[]; codeRanges: [number, number][] } {
  const len = line.length
  const spans: Span[] = []
  const links: LinkSpan[] = []
  const codeRanges: [number, number][] = []
  const inCode = new Uint8Array(len)

  // 1. Code spans have highest precedence.
  let i = 0
  while (i < len) {
    if (line.charCodeAt(i) === 96) {
      let runEnd = i
      while (runEnd < len && line.charCodeAt(runEnd) === 96) runEnd++
      const n = runEnd - i
      let j = runEnd
      let matched = -1
      while (j < len) {
        if (line.charCodeAt(j) === 96) {
          let closeEnd = j
          while (closeEnd < len && line.charCodeAt(closeEnd) === 96) closeEnd++
          if (closeEnd - j === n) {
            matched = j
            break
          }
          j = closeEnd
        } else {
          j++
        }
      }
      if (matched !== -1 && matched > runEnd) {
        const closeEnd = matched + n
        let contentStart = runEnd
        let contentEnd = matched
        const inner = line.slice(contentStart, contentEnd)
        if (
          inner.length >= 2 &&
          inner[0] === ' ' &&
          inner[inner.length - 1] === ' ' &&
          inner.trim().length > 0
        ) {
          contentStart++
          contentEnd--
        }
        spans.push({
          mark: 'code',
          openStart: lineStart + i,
          openEnd: lineStart + contentStart,
          closeStart: lineStart + contentEnd,
          closeEnd: lineStart + closeEnd,
          runOpenStart: lineStart + i,
          runOpenEnd: lineStart + contentStart,
          runCloseStart: lineStart + contentEnd,
          runCloseEnd: lineStart + closeEnd
        })
        codeRanges.push([lineStart + i, lineStart + closeEnd])
        for (let k = i; k < closeEnd; k++) inCode[k] = 1
        i = closeEnd
        continue
      }
      i = runEnd
      continue
    }
    i++
  }

  // 2. Links: [text](address) outside code spans.
  i = 0
  while (i < len) {
    if (!inCode[i] && line[i] === '[' && (i === 0 || line[i - 1] !== '!')) {
      let j = i + 1
      while (j < len) {
        if (inCode[j]) {
          j++
          continue
        }
        if (line[j] === '\\' && j + 1 < len) {
          j += 2
          continue
        }
        if (line[j] === '[' || line[j] === ']') break
        j++
      }
      if (j < len && line[j] === ']' && line[j + 1] === '(') {
        let k = j + 2
        let depth = 0
        let foundClose = -1
        while (k < len) {
          if (line[k] === '\\' && k + 1 < len) {
            k += 2
            continue
          }
          if (line[k] === '(') depth++
          else if (line[k] === ')') {
            if (depth === 0) {
              foundClose = k
              break
            }
            depth--
          }
          k++
        }
        if (foundClose !== -1) {
          links.push({
            start: lineStart + i,
            textStart: lineStart + i + 1,
            textEnd: lineStart + j,
            end: lineStart + foundClose + 1
          })
          i = foundClose + 1
          continue
        }
      }
    }
    i++
  }

  // 3. Strikethrough spans: ~~text~~ outside code spans.
  let openStrike = -1
  i = 0
  while (i < len - 1) {
    if (!inCode[i] && !inCode[i + 1] && line[i] === '~' && line[i + 1] === '~') {
      if (openStrike !== -1) {
        if (i > openStrike + 2) {
          spans.push({
            mark: 'strike',
            openStart: lineStart + openStrike,
            openEnd: lineStart + openStrike + 2,
            closeStart: lineStart + i,
            closeEnd: lineStart + i + 2,
            runOpenStart: lineStart + openStrike,
            runOpenEnd: lineStart + openStrike + 2,
            runCloseStart: lineStart + i,
            runCloseEnd: lineStart + i + 2
          })
        }
        openStrike = -1
        i += 2
        continue
      }
      openStrike = i
      i += 2
      continue
    }
    i++
  }

  // 4. Bold and italic delimiter runs (*) outside code spans.
  type StarRun = {
    start: number
    end: number
    origStart: number
    origEnd: number
    count: number
    origCount: number
    canOpen: boolean
    canClose: boolean
  }
  const runs: StarRun[] = []
  i = 0
  while (i < len) {
    if (!inCode[i] && line[i] === '*') {
      let end = i
      while (end < len && !inCode[end] && line[end] === '*') end++
      const before = i > 0 ? line[i - 1] : ''
      const after = end < len ? line[end] : ''
      const beforeSpace = !before || /\s/.test(before)
      const afterSpace = !after || /\s/.test(after)
      runs.push({
        start: i,
        end,
        origStart: i,
        origEnd: end,
        count: end - i,
        origCount: end - i,
        canOpen: !afterSpace,
        canClose: !beforeSpace
      })
      i = end
      continue
    }
    i++
  }

  for (let closerIdx = 0; closerIdx < runs.length; closerIdx++) {
    const closer = runs[closerIdx]
    while (closer.count > 0 && closer.canClose) {
      let openerIdx = -1
      for (let k = closerIdx - 1; k >= 0; k--) {
        const opener = runs[k]
        if (opener.count === 0 || !opener.canOpen) continue
        if (
          (opener.canClose || closer.canOpen) &&
          (opener.origCount + closer.origCount) % 3 === 0 &&
          (opener.origCount % 3 !== 0 || closer.origCount % 3 !== 0)
        )
          continue
        openerIdx = k
        break
      }
      if (openerIdx === -1) break
      const opener = runs[openerIdx]
      const use = opener.count >= 2 && closer.count >= 2 ? 2 : 1
      spans.push({
        mark: use === 2 ? 'bold' : 'italic',
        openStart: lineStart + opener.end - use,
        openEnd: lineStart + opener.end,
        closeStart: lineStart + closer.start,
        closeEnd: lineStart + closer.start + use,
        runOpenStart: lineStart + opener.origStart,
        runOpenEnd: lineStart + opener.origEnd,
        runCloseStart: lineStart + closer.origStart,
        runCloseEnd: lineStart + closer.origEnd
      })
      opener.end -= use
      opener.count -= use
      closer.start += use
      closer.count -= use
      for (let m = openerIdx + 1; m < closerIdx; m++) runs[m].count = 0
    }
  }

  return { spans, links, codeRanges }
}

function emptyPairAt(
  body: string,
  pos: number,
  mark: InlineMark,
  spans: Span[],
  codeRanges: [number, number][]
): { start: number; end: number; openLen: number } | undefined {
  for (const [cs, ce] of codeRanges) {
    if (pos > cs && pos < ce) return undefined
  }
  for (const s of spans) {
    if ((pos > s.runOpenStart && pos < s.runOpenEnd) || (pos > s.runCloseStart && pos < s.runCloseEnd))
      return undefined
  }

  if (mark === 'code') {
    if (body[pos - 1] === '`' && body[pos] === '`' && body[pos - 2] !== '`' && body[pos + 1] !== '`')
      return { start: pos - 1, end: pos + 1, openLen: 1 }
    return undefined
  }
  if (mark === 'strike') {
    if (body.slice(pos - 2, pos) === '~~' && body.slice(pos, pos + 2) === '~~')
      return { start: pos - 2, end: pos + 2, openLen: 2 }
    return undefined
  }

  let leftStars = 0
  while (pos - 1 - leftStars >= 0 && body[pos - 1 - leftStars] === '*') leftStars++
  let rightStars = 0
  while (pos + rightStars < body.length && body[pos + rightStars] === '*') rightStars++
  if (leftStars === 0 || rightStars === 0) return undefined

  if (mark === 'bold' && leftStars >= 2 && rightStars >= 2)
    return { start: pos - 2, end: pos + 2, openLen: 2 }
  if (mark === 'italic' && leftStars % 2 === 1 && rightStars % 2 === 1)
    return { start: pos - 1, end: pos + 1, openLen: 1 }
  return undefined
}

function matchSpan(spans: Span[], mark: InlineMark, from: number, to: number): Span | undefined {
  let best: Span | undefined
  for (const s of spans) {
    if (s.mark !== mark) continue
    const matches =
      from === to
        ? s.openEnd <= from && from <= s.closeStart
        : s.runOpenStart <= from && to <= s.runCloseEnd && from < s.runCloseStart && to > s.runOpenEnd
    if (!matches) continue
    if (!best || s.closeEnd - s.openStart < best.closeEnd - best.openStart) best = s
  }
  return best
}

function matchLink(links: LinkSpan[], from: number, to: number): LinkSpan | undefined {
  for (const link of links) {
    const matches = from === to ? link.start < from && from < link.end : link.start <= from && to <= link.end
    if (matches) return link
  }
  return undefined
}

function trimEdgeSpaces(body: string, from: number, to: number): [number, number] {
  let s = from
  let e = to
  while (s < e && (body[s] === ' ' || body[s] === '\t')) s++
  while (e > s && (body[e - 1] === ' ' || body[e - 1] === '\t')) e--
  return [s, e]
}

function codeWrap(text: string): { open: string; close: string } {
  let maxRun = 0
  let run = 0
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 96) {
      run++
      if (run > maxRun) maxRun = run
    } else {
      run = 0
    }
  }
  const fence = '`'.repeat(maxRun + 1)
  const pad = text.length > 0 && (text[0] === '`' || text[text.length - 1] === '`') ? ' ' : ''
  return { open: fence + pad, close: pad + fence }
}

function delimiterFor(mark: InlineMark, text: string): { open: string; close: string } {
  if (mark === 'bold') return { open: '**', close: '**' }
  if (mark === 'italic') return { open: '*', close: '*' }
  if (mark === 'strike') return { open: '~~', close: '~~' }
  return codeWrap(text)
}

function computeUnwrapSlices(
  span: Span,
  selFrom: number,
  selTo: number
): { delOpenStart: number; delOpenEnd: number; delCloseStart: number; delCloseEnd: number } {
  if (span.mark !== 'bold' && span.mark !== 'italic') {
    return {
      delOpenStart: span.openStart,
      delOpenEnd: span.openEnd,
      delCloseStart: span.closeStart,
      delCloseEnd: span.closeEnd
    }
  }
  const k = span.mark === 'bold' ? 2 : 1
  let delOpenStart = span.runOpenStart
  let delCloseEnd = span.runCloseEnd
  if (selFrom < selTo) {
    if (selFrom > span.runOpenStart && selFrom < span.runOpenEnd) {
      const beforeOpen = selFrom - span.runOpenStart
      const afterOpen = span.runOpenEnd - selFrom
      if (afterOpen === k || (beforeOpen !== k && afterOpen >= k)) {
        delOpenStart = span.runOpenEnd - k
      }
    }
    if (selTo > span.runCloseStart && selTo < span.runCloseEnd) {
      const beforeClose = selTo - span.runCloseStart
      const afterClose = span.runCloseEnd - selTo
      if (beforeClose === k || (afterClose !== k && beforeClose >= k)) {
        delCloseEnd = span.runCloseStart + k
      }
    }
  }
  return {
    delOpenStart,
    delOpenEnd: delOpenStart + k,
    delCloseStart: delCloseEnd - k,
    delCloseEnd
  }
}

function unwrapSpanEdit(body: string, span: Span, selFrom: number, selTo: number): Edit {
  const { delOpenStart, delOpenEnd, delCloseStart, delCloseEnd } = computeUnwrapSlices(span, selFrom, selTo)
  const insert = body.slice(delOpenEnd, delCloseStart)
  const patches: Patch[] = [
    { at: delOpenStart, delLen: delOpenEnd - delOpenStart, insLen: 0 },
    { at: delCloseStart, delLen: delCloseEnd - delCloseStart, insLen: 0 }
  ]
  const newFrom = mapPos(selFrom, patches)
  const newTo = mapPos(selTo, patches)
  return minimalEdit(body, delOpenStart, delCloseEnd, insert, [newFrom, newTo])
}

function wordAtCursor(
  body: string,
  lineStart: number,
  line: string,
  pos: number
): [number, number] | undefined {
  const offset = pos - lineStart
  const left = wordBefore.exec(line.slice(0, offset))?.[0] ?? ''
  const right = wordAfter.exec(line.slice(offset))?.[0] ?? ''
  const word = left + right
  if (!word || withoutSpaces.test(word)) return undefined
  return [pos - left.length, pos + right.length]
}

function applySingleLineInline(body: string, from: number, to: number, mark: InlineMark): Edit {
  const lineStart = lineStartAt(body, from)
  const lineEnd = lineEndAt(body, from)
  const end = Math.min(to, lineEnd)
  const line = body.slice(lineStart, lineEnd)
  const { spans, codeRanges } = parseLineInline(line, lineStart)

  if (from === end) {
    const emptyPair = emptyPairAt(body, from, mark, spans, codeRanges)
    if (emptyPair) {
      return {
        from: emptyPair.start,
        to: emptyPair.end,
        insert: '',
        select: [emptyPair.start, emptyPair.start]
      }
    }
    const existing = matchSpan(spans, mark, from, from)
    if (existing) return unwrapSpanEdit(body, existing, from, from)

    const word = wordAtCursor(body, lineStart, line, from)
    if (word) {
      const [ws, we] = word
      const wordSpan = matchSpan(spans, mark, ws, we)
      if (wordSpan) return unwrapSpanEdit(body, wordSpan, from, from)
      const wordText = body.slice(ws, we)
      const { open, close } = delimiterFor(mark, wordText)
      const cursor = from + open.length
      return {
        from: ws,
        to: we,
        insert: open + wordText + close,
        select: [cursor, cursor]
      }
    }

    const { open, close } = delimiterFor(mark, '')
    const cursor = from + open.length
    return { from, to: end, insert: open + close, select: [cursor, cursor] }
  }

  const [trimStart, trimEnd] = trimEdgeSpaces(body, from, end)
  if (trimStart === trimEnd) {
    const { open, close } = delimiterFor(mark, '')
    const cursor = from + open.length
    return { from, to: end, insert: open + close, select: [cursor, cursor] }
  }

  const existing = matchSpan(spans, mark, trimStart, trimEnd)
  if (existing) return unwrapSpanEdit(body, existing, trimStart, trimEnd)

  const selected = body.slice(trimStart, trimEnd)
  const { open, close } = delimiterFor(mark, selected)
  return {
    from: trimStart,
    to: trimEnd,
    insert: open + selected + close,
    select: [trimStart + open.length, trimStart + open.length + selected.length]
  }
}

function multiLineTargets(
  body: string,
  lines: LineRange[],
  from: number,
  to: number
): { start: number; end: number; lineStart: number; line: string }[] {
  const targets: { start: number; end: number; lineStart: number; line: string }[] = []
  for (let idx = 0; idx < lines.length; idx++) {
    const { start: lineStart, end: lineEnd } = lines[idx]
    const line = body.slice(lineStart, lineEnd)
    const parsed = parseLine(line)
    if (parsed.isEmpty) continue
    const contentStart = lineStart + parsed.contentStart
    let segStart = idx === 0 ? Math.max(from, contentStart) : contentStart
    let segEnd = idx === lines.length - 1 ? Math.min(to, lineEnd) : lineEnd
    if (segEnd <= segStart) continue
    ;[segStart, segEnd] = trimEdgeSpaces(body, segStart, segEnd)
    if (segStart < segEnd) targets.push({ start: segStart, end: segEnd, lineStart, line })
  }
  return targets
}

function applyMultiLineInline(body: string, from: number, to: number, mark: InlineMark): Edit {
  const lines = touchedLines(body, from, to)
  const targets = multiLineTargets(body, lines, from, to)
  if (targets.length === 0) return { from, to: from, insert: '', select: [from, to] }

  const analyzed = targets.map((t) => {
    const { spans } = parseLineInline(t.line, t.lineStart)
    const span = matchSpan(spans, mark, t.start, t.end)
    return { ...t, span }
  })

  const removeAll = analyzed.every((a) => a.span !== undefined)
  const editStart = removeAll
    ? Math.min(...analyzed.map((a) => computeUnwrapSlices(a.span!, a.start, a.end).delOpenStart))
    : analyzed[0].start
  const editEnd = removeAll
    ? Math.max(...analyzed.map((a) => computeUnwrapSlices(a.span!, a.start, a.end).delCloseEnd))
    : analyzed[analyzed.length - 1].end

  const patches: Patch[] = []
  let out = ''
  let cursor = editStart
  let lastWrapEnd = -1
  let lastWrapCloseLen = 0

  for (const item of analyzed) {
    if (removeAll) {
      const { delOpenStart, delOpenEnd, delCloseStart, delCloseEnd } = computeUnwrapSlices(
        item.span!,
        item.start,
        item.end
      )
      out += body.slice(cursor, delOpenStart)
      out += body.slice(delOpenEnd, delCloseStart)
      cursor = delCloseEnd
      patches.push(
        { at: delOpenStart, delLen: delOpenEnd - delOpenStart, insLen: 0 },
        { at: delCloseStart, delLen: delCloseEnd - delCloseStart, insLen: 0 }
      )
    } else if (!item.span) {
      const segText = body.slice(item.start, item.end)
      const { open, close } = delimiterFor(mark, segText)
      out += body.slice(cursor, item.start)
      out += open + segText + close
      cursor = item.end
      patches.push(
        { at: item.start, delLen: 0, insLen: open.length },
        { at: item.end, delLen: 0, insLen: close.length }
      )
      lastWrapEnd = item.end
      lastWrapCloseLen = close.length
    }
  }
  out += body.slice(cursor, editEnd)

  const newFrom = mapPos(from, patches)
  let newTo = mapPos(to, patches)
  if (!removeAll && to === lastWrapEnd) newTo -= lastWrapCloseLen

  return minimalEdit(body, editStart, editEnd, out, [newFrom, Math.max(newFrom, newTo)])
}

function applyLink(body: string, from: number, to: number): Edit {
  const lineStart = lineStartAt(body, from)
  const lineEnd = lineEndAt(body, from)
  const effectiveEnd = to === lineEnd + 1 && body[lineEnd] === '\n' ? lineEnd : to
  if (effectiveEnd <= lineEnd) {
    const line = body.slice(lineStart, lineEnd)
    const { links } = parseLineInline(line, lineStart)
    const [checkFrom, checkTo] =
      from === effectiveEnd ? [from, effectiveEnd] : trimEdgeSpaces(body, from, effectiveEnd)
    const existing = matchLink(links, checkFrom, checkTo)
    if (existing) {
      const label = body.slice(existing.textStart, existing.textEnd)
      return {
        from: existing.start,
        to: existing.end,
        insert: label,
        select: [existing.start, existing.start + label.length]
      }
    }
  }

  if (from === effectiveEnd) {
    return { from, to: effectiveEnd, insert: '[](url)', select: [from + 1, from + 1] }
  }

  const [trimStart, trimEnd] = trimEdgeSpaces(body, from, effectiveEnd)
  if (trimStart === trimEnd) {
    return { from, to: effectiveEnd, insert: '[](url)', select: [from + 1, from + 1] }
  }
  const selected = body.slice(trimStart, trimEnd)
  if (webAddress.test(selected)) {
    return {
      from: trimStart,
      to: trimEnd,
      insert: `[](${selected})`,
      select: [trimStart + 1, trimStart + 1]
    }
  }
  const urlStart = trimStart + 1 + selected.length + 2
  return {
    from: trimStart,
    to: trimEnd,
    insert: `[${selected}](url)`,
    select: [urlStart, urlStart + 3]
  }
}

function applyLineMark(body: string, from: number, to: number, mark: LineMark): Edit {
  const lines = touchedLines(body, from, to)
  const parsed = lines.map((r) => ({
    range: r,
    line: body.slice(r.start, r.end),
    info: parseLine(body.slice(r.start, r.end))
  }))

  const singleEmpty = lines.length === 1 && parsed[0].info.isEmpty
  const targets = singleEmpty ? parsed : parsed.filter((p) => !p.info.isEmpty)
  if (targets.length === 0) return { from, to: from, insert: '', select: [from, to] }

  const headLevel = mark === 'h1' ? 1 : mark === 'h2' ? 2 : mark === 'h3' ? 3 : 0
  const allHave =
    mark === 'plain'
      ? false
      : headLevel > 0
        ? targets.every((t) => t.info.headingLevel === headLevel)
        : mark === 'quote'
          ? targets.every((t) => t.info.firstQuoteLen > 0)
          : targets.every((t) => t.info.listKind === mark)

  const blockStart = lines[0].start
  const blockEnd = lines[lines.length - 1].end
  const patches: Patch[] = []
  let out = ''
  let num = 1

  for (let idx = 0; idx < parsed.length; idx++) {
    if (idx > 0) out += '\n'
    const { range, line, info } = parsed[idx]
    if (!singleEmpty && info.isEmpty) {
      out += line
      continue
    }

    if (mark === 'plain') {
      let stripEnd = info.indentEnd
      // Repeatedly strip quotes, headings, checkboxes, and list markers.
      while (stripEnd < line.length) {
        const rest = line.slice(stripEnd)
        const m =
          /^[ \t]*> ?/.exec(rest) ??
          /^[ \t]*(?:#{1,6}) /.exec(rest) ??
          /^[ \t]*[-*+] \[[ xX]\] /.exec(rest) ??
          /^[ \t]*[-*+] /.exec(rest) ??
          /^[ \t]*\d+[.)] /.exec(rest)
        if (!m) break
        stripEnd += m[0].length
      }
      const delLen = stripEnd - info.indentEnd
      if (delLen > 0) patches.push({ at: range.start + info.indentEnd, delLen, insLen: 0 })
      out += line.slice(0, info.indentEnd) + line.slice(stripEnd)
      continue
    }

    if (headLevel > 0) {
      const prefixPos = info.afterQuoteIndentEnd
      // A line is a heading or an item of a list, and never one inside of the other.
      const oldLen = info.contentStart - prefixPos
      const replacement = allHave ? '' : '#'.repeat(headLevel) + ' '
      patches.push({ at: range.start + prefixPos, delLen: oldLen, insLen: replacement.length })
      out += line.slice(0, prefixPos) + replacement + line.slice(prefixPos + oldLen)
      continue
    }

    if (mark === 'quote') {
      const prefixPos = info.indentEnd
      const oldLen = allHave ? info.firstQuoteLen : 0
      const replacement = allHave ? '' : '> '
      patches.push({ at: range.start + prefixPos, delLen: oldLen, insLen: replacement.length })
      out += line.slice(0, prefixPos) + replacement + line.slice(prefixPos + oldLen)
      continue
    }

    const prefixPos = info.afterQuoteIndentEnd
    const oldLen = (allHave ? info.listEnd : info.contentStart) - prefixPos
    const replacement = allHave ? '' : mark === 'bullets' ? '- ' : mark === 'checks' ? '- [ ] ' : `${num++}. `
    patches.push({ at: range.start + prefixPos, delLen: oldLen, insLen: replacement.length })
    out += line.slice(0, prefixPos) + replacement + line.slice(prefixPos + oldLen)
  }

  let newFrom: number
  let newTo: number
  if (singleEmpty && patches.length > 0) {
    const afterMarker = patches[0].at + patches[0].insLen
    newFrom = afterMarker
    newTo = afterMarker
  } else {
    newFrom = mapPos(from, patches)
    newTo = mapPos(to, patches)
  }
  return minimalEdit(body, blockStart, blockEnd, out, [newFrom, Math.max(newFrom, newTo)])
}

function findFencedBlock(body: string, from: number, to: number): FencedBlock | undefined {
  const len = body.length
  let open:
    { char: number; len: number; blockStart: number; openLineEnd: number; contentStart: number } | undefined
  let lineStart = 0

  while (lineStart <= len) {
    if (!open && lineStart > to) return undefined
    const nl = body.indexOf('\n', lineStart)
    const lineEnd = nl === -1 ? len : nl

    let p = lineStart
    while (p < lineEnd && p - lineStart < 3 && body.charCodeAt(p) === 32) p++
    const ch = p < lineEnd ? body.charCodeAt(p) : 0

    if (!open) {
      if (ch === 96 || ch === 126) {
        let q = p
        while (q < lineEnd && body.charCodeAt(q) === ch) q++
        const fenceLen = q - p
        if (fenceLen >= 3) {
          let valid = true
          if (ch === 96) {
            for (let k = q; k < lineEnd; k++) {
              if (body.charCodeAt(k) === 96) {
                valid = false
                break
              }
            }
          }
          if (valid) {
            open = {
              char: ch,
              len: fenceLen,
              blockStart: lineStart,
              openLineEnd: lineEnd,
              contentStart: lineEnd < len ? lineEnd + 1 : len
            }
          }
        }
      }
    } else if (ch === open.char) {
      let q = p
      while (q < lineEnd && body.charCodeAt(q) === ch) q++
      if (q - p >= open.len) {
        let valid = true
        for (let k = q; k < lineEnd; k++) {
          const c = body.charCodeAt(k)
          if (c !== 32 && c !== 9) {
            valid = false
            break
          }
        }
        if (valid) {
          const block: FencedBlock = {
            blockStart: open.blockStart,
            openLineEnd: open.openLineEnd,
            contentStart: open.contentStart,
            closeLineStart: lineStart,
            blockEnd: lineEnd,
            closed: true
          }
          const inside = block.contentStart <= from && from < block.closeLineStart
          const exact =
            from === block.blockStart &&
            (to === block.blockEnd || (to === block.blockEnd + 1 && body[block.blockEnd] === '\n'))
          if (inside || exact) return block
          open = undefined
          if (lineEnd >= to) return undefined
        }
      }
    }

    if (nl === -1) break
    lineStart = nl + 1
  }

  if (open && open.openLineEnd < len && open.contentStart <= from) {
    return {
      blockStart: open.blockStart,
      openLineEnd: open.openLineEnd,
      contentStart: open.contentStart,
      closeLineStart: len,
      blockEnd: len,
      closed: false
    }
  }
  return undefined
}

function applyBlock(body: string, from: number, to: number): Edit {
  const existing = findFencedBlock(body, from, to)
  if (existing) {
    if (!existing.closed) {
      const shift = existing.contentStart - existing.blockStart
      const newFrom = Math.max(existing.blockStart, from - shift)
      const newTo = Math.max(newFrom, to - shift)
      return { from: existing.blockStart, to: existing.contentStart, insert: '', select: [newFrom, newTo] }
    }
    const content =
      existing.contentStart < existing.closeLineStart
        ? body.slice(existing.contentStart, existing.closeLineStart - 1)
        : ''
    const isExact = from === existing.blockStart && to >= existing.blockEnd
    if (isExact) {
      return minimalEdit(body, existing.blockStart, existing.blockEnd, content, [
        existing.blockStart,
        existing.blockStart + content.length
      ])
    }
    const shift = existing.contentStart - existing.blockStart
    const maxPos = existing.blockStart + content.length
    const newFrom = Math.max(existing.blockStart, Math.min(from - shift, maxPos))
    const newTo = Math.max(newFrom, Math.min(to - shift, maxPos))
    return minimalEdit(body, existing.blockStart, existing.blockEnd, content, [newFrom, newTo])
  }

  let wrapTo = to
  if (from < wrapTo && body[wrapTo - 1] === '\n') wrapTo--

  const lead = from > 0 && body[from - 1] !== '\n' ? '\n' : ''
  const trail = wrapTo < body.length && body[wrapTo] !== '\n' ? '\n' : ''

  if (from === to) {
    const insert = `${lead}\`\`\`\n\n\`\`\`${trail}`
    const cursor = from + lead.length + 4
    return { from, to, insert, select: [cursor, cursor] }
  }

  const selected = body.slice(from, wrapTo)
  let maxRun = 0
  let run = 0
  for (let i = 0; i < selected.length; i++) {
    if (selected.charCodeAt(i) === 96) {
      run++
      if (run > maxRun) maxRun = run
    } else {
      run = 0
    }
  }
  const fence = '`'.repeat(Math.max(3, maxRun + 1))
  const insert = `${lead}${fence}\n${selected}\n${fence}${trail}`
  const selStart = from + lead.length + fence.length + 1
  return { from, to: wrapTo, insert, select: [selStart, selStart + selected.length] }
}

function leadBlank(body: string, from: number): string {
  if (from === 0) return ''
  if (body[from - 1] === '\n') {
    if (from === 1 || body[from - 2] === '\n') return ''
    return '\n'
  }
  return '\n\n'
}

function trailBlank(body: string, to: number): string {
  if (to === body.length) return ''
  if (body[to] === '\n') {
    if (to === body.length - 1 || body[to + 1] === '\n') return ''
    return '\n'
  }
  return '\n\n'
}

function applyTable(body: string, from: number, to: number, names?: string[]): Edit {
  const cols = names && names.length > 0 ? names : usualNames
  const header = `| ${cols.join(' | ')} |`
  const sep = `| ${cols.map(() => '---').join(' | ')} |`
  const emptyRow = `| ${cols.map(() => '').join(' | ')} |`
  const table = `${header}\n${sep}\n${emptyRow}\n${emptyRow}`

  const lead = leadBlank(body, from)
  const trail = trailBlank(body, to)
  const insert = `${lead}${table}${trail}`
  const cellStart = from + lead.length + 2
  return { from, to, insert, select: [cellStart, cellStart + cols[0].length] }
}

function applyRule(body: string, from: number, to: number): Edit {
  const lead = leadBlank(body, from)
  const trail =
    to < body.length && body[to] === '\n'
      ? to + 1 < body.length && body[to + 1] === '\n'
        ? ''
        : '\n'
      : '\n\n'
  const insert = `${lead}---${trail}`
  const cursor = from + lead.length + 3 + 2
  return { from, to, insert, select: [cursor, cursor] }
}

export function applyMark(body: string, from: number, to: number, mark: Mark, names?: string[]): Edit {
  const start = Math.max(0, Math.min(from, body.length))
  const end = Math.max(start, Math.min(to, body.length))

  if (mark === 'bold' || mark === 'italic' || mark === 'strike' || mark === 'code') {
    const lines = touchedLines(body, start, end)
    if (lines.length > 1) return applyMultiLineInline(body, start, end, mark)
    return applySingleLineInline(body, start, end, mark)
  }
  if (mark === 'link') return applyLink(body, start, end)
  if (mark === 'block') return applyBlock(body, start, end)
  // These come after what is selected, and never in its place.
  if (mark === 'table') return applyTable(body, end, end, names)
  if (mark === 'rule') return applyRule(body, end, end)
  return applyLineMark(body, start, end, mark)
}

/** Which marks the selection already has, so that a button can be shown as pressed. */
export function marksAt(body: string, from: number, to: number): Mark[] {
  const start = Math.max(0, Math.min(from, body.length))
  const end = Math.max(start, Math.min(to, body.length))
  const result: Mark[] = []

  const lines = touchedLines(body, start, end)
  const inlineMarks: InlineMark[] = ['bold', 'italic', 'strike', 'code']

  if (lines.length === 1) {
    const lineStart = lines[0].start
    const lineEnd = lines[0].end
    const effectiveEnd = Math.min(end, lineEnd)
    const line = body.slice(lineStart, lineEnd)
    const { spans, links, codeRanges } = parseLineInline(line, lineStart)
    if (start === effectiveEnd) {
      for (const m of inlineMarks) {
        if (emptyPairAt(body, start, m, spans, codeRanges) || matchSpan(spans, m, start, start)) {
          result.push(m)
        }
      }
      if (matchLink(links, start, start)) result.push('link')
    } else {
      const [trimStart, trimEnd] = trimEdgeSpaces(body, start, effectiveEnd)
      if (trimStart < trimEnd) {
        for (const m of inlineMarks) {
          if (matchSpan(spans, m, trimStart, trimEnd)) result.push(m)
        }
        if (matchLink(links, trimStart, trimEnd)) result.push('link')
      } else {
        for (const m of inlineMarks) {
          if (matchSpan(spans, m, start, effectiveEnd)) result.push(m)
        }
        if (matchLink(links, start, effectiveEnd)) result.push('link')
      }
    }
  } else {
    const targets = multiLineTargets(body, lines, start, end)
    if (targets.length > 0) {
      const parsed = targets.map((t) => ({ ...t, ...parseLineInline(t.line, t.lineStart) }))
      for (const m of inlineMarks) {
        if (parsed.every((p) => matchSpan(p.spans, m, p.start, p.end) !== undefined)) result.push(m)
      }
      if (parsed.every((p) => matchLink(p.links, p.start, p.end) !== undefined)) result.push('link')
    }
  }

  const nonEmpty = lines.map((r) => parseLine(body.slice(r.start, r.end))).filter((p) => !p.isEmpty)
  if (nonEmpty.length > 0) {
    if (nonEmpty.every((p) => p.headingLevel === 1)) result.push('h1')
    else if (nonEmpty.every((p) => p.headingLevel === 2)) result.push('h2')
    else if (nonEmpty.every((p) => p.headingLevel === 3)) result.push('h3')

    if (nonEmpty.every((p) => p.listKind === 'bullets')) result.push('bullets')
    else if (nonEmpty.every((p) => p.listKind === 'numbers')) result.push('numbers')
    else if (nonEmpty.every((p) => p.listKind === 'checks')) result.push('checks')

    if (nonEmpty.every((p) => p.firstQuoteLen > 0)) result.push('quote')
  }

  if (findFencedBlock(body, start, end)) result.push('block')

  return result
}
