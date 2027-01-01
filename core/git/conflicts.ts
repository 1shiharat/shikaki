export type Piece =
  | { kind: 'same'; text: string }
  | {
      kind: 'conflict'
      ours: string
      base?: string
      theirs: string
      oursName: string
      theirsName: string
      raw?: string
      newline?: '\n' | '\r\n'
    }

export type Answer = 'ours' | 'theirs' | 'both' | { text: string }

function splitLines(text: string): { line: string; body: string; eol: string }[] {
  const out: { line: string; body: string; eol: string }[] = []
  let i = 0
  while (i < text.length) {
    const lf = text.indexOf('\n', i)
    if (lf === -1) {
      const line = text.slice(i)
      out.push({ line, body: line, eol: '' })
      break
    }
    const crlf = lf > i && text[lf - 1] === '\r'
    const line = text.slice(i, lf + 1)
    const body = crlf ? text.slice(i, lf - 1) : text.slice(i, lf)
    out.push({ line, body, eol: crlf ? '\r\n' : '\n' })
    i = lf + 1
  }
  return out
}

function fileNewline(lines: { eol: string }[]): '\n' | '\r\n' {
  let crlf = 0
  let lf = 0
  for (const { eol } of lines) {
    if (eol === '\r\n') crlf++
    else if (eol === '\n') lf++
  }
  return crlf > lf ? '\r\n' : '\n'
}

/** undefined when the markers do not fit together. The file is then only edited as text. */
export function readConflicts(text: string): Piece[] | undefined {
  const lines = splitLines(text)
  const nl = fileNewline(lines)
  const pieces: Piece[] = []
  let same = ''
  let state: 'none' | 'ours' | 'base' | 'theirs' = 'none'
  let ours = ''
  let base: string | undefined
  let theirs = ''
  let oursName = ''
  let raw = ''

  const flushSame = () => {
    if (!same) return
    pieces.push({ kind: 'same', text: same })
    same = ''
  }

  for (const { line, body } of lines) {
    const isOurs = body.startsWith('<<<<<<< ')
    const isBaseWithLabel = body.startsWith('||||||| ')
    const isBaseBare = body === '|||||||'
    const isSep = body === '======='
    const isTheirs = body.startsWith('>>>>>>> ')

    if (state === 'none') {
      if (isOurs) {
        flushSame()
        state = 'ours'
        oursName = body.slice(8)
        ours = ''
        base = undefined
        theirs = ''
        raw = line
      } else if (isBaseWithLabel || isBaseBare || isTheirs) {
        return undefined
      } else {
        same += line
      }
      continue
    }

    if (isOurs) return undefined
    if (isBaseWithLabel || isBaseBare) {
      if (state !== 'ours') return undefined
      state = 'base'
      base = ''
      raw += line
      continue
    }
    if (isSep) {
      if (state !== 'ours' && state !== 'base') return undefined
      state = 'theirs'
      raw += line
      continue
    }
    if (isTheirs) {
      if (state !== 'theirs') return undefined
      raw += line
      const piece: Piece = {
        kind: 'conflict',
        ours,
        ...(base !== undefined ? { base } : {}),
        theirs,
        oursName,
        theirsName: body.slice(8),
        raw,
        newline: nl
      }
      pieces.push(piece)
      state = 'none'
      continue
    }

    raw += line
    if (state === 'ours') ours += line
    else if (state === 'base') base = (base ?? '') + line
    else theirs += line
  }

  if (state !== 'none') return undefined
  flushSame()
  return pieces
}

function fallbackRaw(piece: Extract<Piece, { kind: 'conflict' }>): string {
  const nl = piece.newline ?? '\n'
  const ensure = (s: string) => (!s || s.endsWith('\n') ? s : s + nl)
  const parts = [`<<<<<<< ${piece.oursName}${nl}`, ensure(piece.ours)]
  if (piece.base !== undefined) parts.push(`|||||||${nl}`, ensure(piece.base))
  parts.push(`=======${nl}`, ensure(piece.theirs), `>>>>>>> ${piece.theirsName}${nl}`)
  return parts.join('')
}

/** Conflicts without an answer keep their markers exactly as they were. */
export function joinConflicts(pieces: Piece[], answers: ReadonlyMap<number, Answer>): string {
  let detected: '\n' | '\r\n' | undefined
  for (const piece of pieces) {
    if (piece.kind === 'conflict' && piece.newline) {
      detected = piece.newline
      break
    }
    if (piece.kind === 'same' && piece.text.includes('\r\n')) {
      detected = '\r\n'
      break
    }
  }
  const nl = detected ?? '\n'

  return pieces
    .map((piece, index) => {
      if (piece.kind === 'same') return piece.text
      const answer = answers.get(index)
      if (answer === undefined) return piece.raw ?? fallbackRaw(piece)
      if (typeof answer === 'object') return answer.text
      if (answer === 'ours') return piece.ours
      if (answer === 'theirs') return piece.theirs
      if (!piece.ours) return piece.theirs
      if (!piece.theirs) return piece.ours
      const sep = piece.ours.endsWith('\n') ? '' : (piece.newline ?? nl)
      return piece.ours + sep + piece.theirs
    })
    .join('')
}

const markerLine = /^(?:<{7} |\|{7}(?: |\r?$)|>{7} )/m
export const openConflicts: (text: string) => boolean = (text) => markerLine.test(text)
