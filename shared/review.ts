export type Change = {
  file: string
  original?: string
  code: string
  staged: boolean
  added?: number
  removed?: number
}
export type Review = {
  files: Change[]
  branch: string
  branches: string[]
  history: string[]
  upstream: string
  ahead: number
  behind: number
  remote: boolean
}
/** One commit that changed a file, under the name the file had then. */
export type FileCommit = {
  hash: string
  short: string
  author: string
  at: number
  subject: string
  file: string
}
/** Where a line comes from. What is not committed yet is the person's own. */
export type LineOrigin = (FileCommit & { line: number; from: number }) | { line: number; own: true }
export type Line = { raw: string; index: number; left?: number; right?: number; file: string }
export function diffLines(text: string) {
  let left = 0,
    right = 0,
    file = ''
  return text.split('\n').map((raw, i): Line => {
    if (raw.startsWith('diff ')) {
      left = right = 0
      file = ''
    }
    if (!left && !right) {
      if (raw.startsWith('--- ')) file = raw.slice(4).replace(/^a\//, '')
      if (raw.startsWith('+++ ') && raw !== '+++ /dev/null') file = raw.slice(4).replace(/^b\//, '')
    }
    const row: Line = { raw, index: i + 1, file }
    const h = raw.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)/)
    if (h) {
      left = +h[1]
      right = +h[2]
    } else if (left || right) {
      if (['-', ' '].includes(raw[0])) row.left = left++
      if (['+', ' '].includes(raw[0])) row.right = right++
    }
    return row
  })
}
