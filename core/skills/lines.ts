/** One stretch where two texts differ: lines [from, to) of the first became lines [at, till) of the second. */
export type Hunk = { from: number; to: number; at: number; till: number }
/** Beyond this many differing lines the whole middle counts as changed, which is true and quick. */
const most = 1500

/** Lines with their ends, so that joining them gives back the text. */
export const linesOf = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? []

const endsOf = (text: string) => text.match(/\r\n|\n|\r/g) ?? []
/** The text the way an editor shows it, with one kind of line end. */
export const plainEnds = (text: string) => text.replace(/\r\n?/g, '\n')
/**
 * Gives a text from an editor the line ends it had before, so that one changed letter stays one changed line.
 * Lines that were not touched keep their own, and new ones get the one of the line above.
 */
export function keepEnds(before: string, typed: string) {
  const ends = endsOf(before)
  const first = ends[0]
  if (!first || ends.every((x) => x === '\n')) return typed
  const text = plainEnds(typed)
  if (ends.every((x) => x === first)) return text.replaceAll('\n', first)
  const old = linesOf(plainEnds(before))
  const now = linesOf(text)
  const out: string[] = []
  const put = (line: string, end: string) => out.push(line.endsWith('\n') ? line.slice(0, -1) + end : line)
  let at = 0
  let last = first
  for (const x of [...compareLines(old, now), { from: old.length, to: old.length, at: 0, till: 0 }]) {
    for (; at < x.from; at++) {
      last = ends[at] ?? last
      put(old[at], last)
    }
    for (let i = x.at; i < x.till; i++) {
      last = (x.from + i - x.at < x.to ? ends[x.from + i - x.at] : undefined) ?? last
      put(now[i], last)
    }
    at = x.to
  }
  return out.join('')
}

/** The shortest way from one list of lines to the other (Myers). */
export function compareLines(a: string[], b: string[]): Hunk[] {
  let head = 0
  while (head < a.length && head < b.length && a[head] === b[head]) head++
  let tail = 0
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  )
    tail++
  const n = a.length - head - tail
  const m = b.length - head - tail
  if (!n && !m) return []
  const whole = [{ from: head, to: head + n, at: head, till: head + m }]
  if (!n || !m) return whole
  const limit = Math.min(n + m, most)
  const width = 2 * limit + 2
  const best = new Int32Array(width).fill(-1)
  best[limit + 1] = 0
  const trace: Int32Array[] = []
  for (let d = 0; d <= limit; d++) {
    trace.push(best.slice())
    for (let k = -d; k <= d; k += 2) {
      const down = k === -d || (k !== d && best[limit + k - 1] < best[limit + k + 1])
      let x = down ? best[limit + k + 1] : best[limit + k - 1] + 1
      let y = x - k
      while (x < n && y < m && a[head + x] === b[head + y]) {
        x++
        y++
      }
      best[limit + k] = x
      if (x >= n && y >= m) return walk(trace, d, limit, n, m, head)
    }
  }
  return whole
}
function walk(trace: Int32Array[], d: number, limit: number, n: number, m: number, head: number) {
  const steps: Hunk[] = []
  let x = n
  let y = m
  for (; d > 0; d--) {
    const best = trace[d]
    const k = x - y
    const down = k === -d || (k !== d && best[limit + k - 1] < best[limit + k + 1])
    const before = down ? k + 1 : k - 1
    const px = best[limit + before]
    const py = px - before
    const sx = down ? px : px + 1
    const sy = down ? py + 1 : py
    steps.push({ from: head + px, to: head + sx, at: head + py, till: head + sy })
    x = px
    y = py
  }
  const out: Hunk[] = []
  for (const s of steps.reverse()) {
    const last = out.at(-1)
    if (last && last.to === s.from && last.till === s.at) {
      last.to = s.to
      last.till = s.till
    } else out.push(s)
  }
  return out
}

/** The change as a patch, in the form the views of changes read. Nothing for two equal texts. */
export function patchOf(path: string, before: string | undefined, after: string | undefined, around = 3) {
  const a = linesOf(before ?? '')
  const b = linesOf(after ?? '')
  const hunks = compareLines(a, b)
  const out = [
    `diff --git a/${path} b/${path}`,
    `--- ${before === undefined ? '/dev/null' : 'a/' + path}`,
    `+++ ${after === undefined ? '/dev/null' : 'b/' + path}`
  ]
  const line = (mark: string, text: string) => {
    out.push(mark + text.replace(/\r?\n$/, ''))
    if (!text.endsWith('\n')) out.push('\\ No newline at end of file')
  }
  for (let i = 0; i < hunks.length;) {
    let last = i
    while (last + 1 < hunks.length && hunks[last + 1].from - hunks[last].to <= around * 2) last++
    const from = Math.max(0, hunks[i].from - around)
    const to = Math.min(a.length, hunks[last].to + around)
    const at = hunks[i].at - (hunks[i].from - from)
    const till = hunks[last].till + (to - hunks[last].to)
    const range = (x: number, y: number) => `${y > x ? x + 1 : x},${y - x}`
    out.push(`@@ -${range(from, to)} +${range(at, till)} @@`)
    let here = from
    for (; i <= last; i++) {
      for (; here < hunks[i].from; here++) line(' ', a[here])
      for (; here < hunks[i].to; here++) line('-', a[here])
      for (let j = hunks[i].at; j < hunks[i].till; j++) line('+', b[j])
    }
    for (; here < to; here++) line(' ', a[here])
  }
  return hunks.length || before === undefined || after === undefined ? out.join('\n') : ''
}
export function countChanges(before: string, after: string) {
  const hunks = compareLines(linesOf(before), linesOf(after))
  return hunks.reduce(
    (sum, x) => ({ added: sum.added + x.till - x.at, removed: sum.removed + x.to - x.from }),
    {
      added: 0,
      removed: 0
    }
  )
}

export type Joined =
  { kind: 'same'; text: string } | { kind: 'clash'; base: string; ours: string; theirs: string }

/** What two sides made of the same text. Changes in different places stand beside each other. */
export function joinTexts(base: string, ours: string, theirs: string): Joined[] {
  if (ours === theirs || theirs === base) return [{ kind: 'same', text: ours }]
  if (ours === base) return [{ kind: 'same', text: theirs }]
  const o = linesOf(base)
  const a = linesOf(ours)
  const b = linesOf(theirs)
  const left = compareLines(o, a)
  const right = compareLines(o, b)
  const out: Joined[] = []
  const same = (text: string) => {
    const last = out.at(-1)
    if (last?.kind === 'same') last.text += text
    else if (text) out.push({ kind: 'same', text })
  }
  let at = 0
  let i = 0
  let j = 0
  // How far each side has moved away from the lines of the base.
  let da = 0
  let db = 0
  while (i < left.length || j < right.length) {
    const start = Math.min(left[i]?.from ?? Infinity, right[j]?.from ?? Infinity)
    same(o.slice(at, start).join(''))
    let end = start
    const fi = i
    const fj = j
    // Changes that touch belong together, whoever made them.
    for (;;) {
      if (i < left.length && (left[i].from < end || left[i].from === start || left[i].from === end)) {
        end = Math.max(end, left[i++].to)
        continue
      }
      if (j < right.length && (right[j].from < end || right[j].from === start || right[j].from === end)) {
        end = Math.max(end, right[j++].to)
        continue
      }
      break
    }
    const grown = (list: Hunk[], from: number, to: number) =>
      list.slice(from, to).reduce((sum, x) => sum + (x.till - x.at) - (x.to - x.from), 0)
    const na = grown(left, fi, i)
    const nb = grown(right, fj, j)
    const mine = a.slice(start + da, end + da + na).join('')
    const other = b.slice(start + db, end + db + nb).join('')
    da += na
    db += nb
    const was = o.slice(start, end).join('')
    if (mine === other || other === was) same(mine)
    else if (mine === was) same(other)
    else out.push({ kind: 'clash', base: was, ours: mine, theirs: other })
    at = end
  }
  same(o.slice(at).join(''))
  return out
}
/** The lines where both sides did something else, marked the way Git marks them. */
export function withMarks(pieces: Joined[], ours: string, theirs: string) {
  const whole = (text: string) => (!text || text.endsWith('\n') ? text : text + '\n')
  return pieces
    .map((x) =>
      x.kind === 'same'
        ? x.text
        : `<<<<<<< ${ours}\n${whole(x.ours)}||||||| \n${whole(x.base)}=======\n${whole(x.theirs)}>>>>>>> ${theirs}\n`
    )
    .join('')
}
