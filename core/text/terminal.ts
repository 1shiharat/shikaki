/** Characters that take two columns, so that a program that moves back finds the right place. */
const wide =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1faff}]/u
const parts =
  /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\|$)|\x1b[PX^_][\s\S]*?(?:\x1b\\|$)|\x1b\[([0-?]*)[ -/]*([@-~]|$)|\x1b[ -/]*[0-~]?|[\x00-\x1f\x7f]|[^\x00-\x1f\x7f\x1b]+/g
const farthest = 2000

/** Windows goes to a row by its number where other systems end a line. Without this, two lines read as one. */
export const apart = (raw: string) => raw.replace(/\x1b\[\d*(?:;\d*)?[Hf]/g, '\n')

/**
 * The lines a terminal shows after this was written to it, without colors. What a program drew on a screen
 * of its own, such as an editor, is not part of them.
 */
export function shownText(raw: string, { most = 500, height = 24 } = {}) {
  let lines: string[][] = [[]]
  let row = 0
  let col = 0
  let away = false
  /** The first line that is still on the screen. Programs count from there. */
  const top = () => Math.max(0, lines.length - height)
  const go = (to: number) => {
    row = Math.max(0, to)
    while (lines.length <= row) lines.push([])
  }
  const put = (text: string) => {
    for (const x of text) {
      const line = lines[row]
      while (line.length < col) line.push(' ')
      line[col++] = x
      if (wide.test(x)) line[col++] = ''
    }
  }
  for (const [all, given = '', act] of raw.matchAll(parts)) {
    if (act === 'h' || act === 'l') {
      if (/^\?(?:47|1047|1049)$/.test(given)) away = act === 'h'
      continue
    }
    if (away) continue
    const first = parseInt(given) || 0
    const n = Math.min(farthest, Math.max(1, first))
    if (act === 'A') go(Math.max(top(), row - n))
    else if (act === 'B') go(Math.min(lines.length - 1, row + n))
    else if (act === 'C') col = Math.min(farthest, col + n)
    else if (act === 'D') col = Math.max(0, col - n)
    else if (act === 'E') go(row + n)
    else if (act === 'F') go(Math.max(top(), row - n))
    else if (act === 'G') col = n - 1
    else if (act === 'H' || act === 'f') {
      go(top() + Math.min(height, n) - 1)
      col = Math.min(farthest, Math.max(1, Number(given.split(';')[1]) || 1) - 1)
    } else if (act === 'K') {
      if (first === 0) lines[row].length = Math.min(lines[row].length, col)
      else if (first === 1) lines[row].fill(' ', 0, col + 1)
      else lines[row] = []
    } else if (act === 'J') {
      if (first === 0) {
        lines[row].length = Math.min(lines[row].length, col)
        lines.length = row + 1
      } else if (first === 2) for (let i = top(); i < lines.length; i++) lines[i] = []
      else if (first === 3) {
        const gone = top()
        lines = lines.slice(gone)
        go(row - gone)
      }
    } else if (all === '\r') col = 0
    else if (all === '\b') col = Math.max(0, col - 1)
    else if (all === '\t') col = (Math.floor(col / 8) + 1) * 8
    else if (all === '\n') go(row + 1)
    else if (all >= ' ' && all[0] !== '\x7f') put(all)
    // A program that never ends must not make this grow without end.
    if (lines.length > most * 4) {
      const gone = lines.length - most * 2
      lines = lines.slice(gone)
      row = Math.max(0, row - gone)
    }
  }
  return lines
    .map((x) => x.join('').trimEnd())
    .join('\n')
    .replace(/^\n+/, '')
    .trimEnd()
    .split('\n')
    .slice(-most)
    .join('\n')
}

const call = /\x1b\]([^\x07\x1b]*)(?:\x07|\x1b\\)|\x07/g
/**
 * Hears a program in a terminal call for the person: with the bell, or with words of its own (OSC 9 and 777).
 * The bell also ends other sequences, and one of them may arrive in pieces.
 */
export function caller() {
  let rest = ''
  return (chunk: string): { words: string } | undefined => {
    const all = rest + chunk
    const open = all.lastIndexOf('\x1b')
    const tail = open < 0 ? '' : all.slice(open)
    const cut = /^\x1b(?:\][^\x07\x1b]*)?$/.test(tail) && tail.length < 4000
    // The end of a sequence can be cut between its two characters as well.
    const from = cut && tail === '\x1b' ? Math.max(0, all.lastIndexOf('\x1b]', open - 1)) : open
    const whole = cut && !/[\x07]/.test(all.slice(from)) ? all.slice(0, from) : all
    rest = all.slice(whole.length)
    let heard: { words: string } | undefined
    for (const [, body] of whole.matchAll(call)) {
      if (body === undefined) heard ??= { words: '' }
      else {
        const [kind, ...more] = body.split(';')
        // 9;4 tells how far something is, and 777 has a title before its words.
        if (kind === '9' && more.length && more[0] !== '4') heard = { words: more.join(';') }
        if (kind === '777' && more[0] === 'notify')
          heard = { words: more.slice(1).filter(Boolean).join(': ') }
      }
    }
    return (
      heard && {
        words: heard.words
          .replace(/[\x00-\x1f\x7f]+/g, ' ')
          .trim()
          .slice(0, 180)
      }
    )
  }
}
/** What a terminal showed, in a block that nothing in it can end. */
export function fenced(text: string) {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((x) => x[0].length))
  const fence = '`'.repeat(longest + 1)
  return `${fence}text\n${text}\n${fence}`
}
export const longestOutput = 8000

/** Reads the title a program gives its window. It may arrive in pieces. */
export function titles() {
  let rest = ''
  return (chunk: string): string | undefined => {
    const all = rest + chunk
    let title: string | undefined
    for (const [, words] of all.matchAll(/\x1b\][02];([^\x07\x1b]*)(?:\x07|\x1b\\)/g)) title = words
    const open = all.lastIndexOf('\x1b')
    const tail = open < 0 ? '' : all.slice(open)
    // The end of a sequence can be cut between its two characters as well.
    rest = tail === '\x1b' ? all.slice(Math.max(0, all.lastIndexOf('\x1b]', open - 1))) : tail
    if (rest.length > 4000 || !/^\x1b(?:$|\][^\x07]*$)/.test(rest)) rest = ''
    return title
  }
}
