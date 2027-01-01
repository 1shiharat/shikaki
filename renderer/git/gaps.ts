import type { Line } from '../../shared/review'

/** Lines that did not change, between two changes or after the last one. */
export type Gap = { key: string; file: string; from: number; to: number }
/** Finds the gaps of a patch by the line numbers its parts begin with. */
export function gapsOf(lines: Line[]) {
  const before = new Map<number, Gap>(),
    after = new Map<number, Gap>()
  let next = 1,
    whole = false,
    last = -1,
    trailing = 0
  const end = () => {
    // Git shows three lines after a change. Fewer mean that the file ends there.
    if (last >= 0 && !whole && trailing >= 3) {
      const file = lines[last].file
      after.set(last, { key: file + ':end', file, from: next, to: Infinity })
    }
    last = -1
  }
  lines.forEach((line, i) => {
    if (line.raw.startsWith('diff ')) {
      end()
      next = 1
      whole = false
    } else if (last < 0 && /^(new|deleted) file mode|^Binary /.test(line.raw)) whole = true
    const head = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line.raw)
    if (head) {
      // Without lines on the new side the number is that of the line before.
      const start = Number(head[2]) + (head[3] === '0' ? 1 : 0)
      if (start > next && !whole)
        before.set(i, { key: line.file + ':' + start, file: line.file, from: next, to: start - 1 })
      next = start
      last = i
      trailing = 0
    } else if (line.right != null) {
      next = line.right + 1
      last = i
      trailing = line.left != null ? trailing + 1 : 0
    } else if (line.left != null) {
      last = i
      trailing = 0
    }
  })
  end()
  return { before, after }
}
