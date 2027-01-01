export type Part =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'text'; text: string }
  | { kind: 'table'; rows: string[][] }

function splitLines(text: string): string[] {
  return text.length === 0 ? [] : text.split(/\r?\n/)
}

function countTabs(line: string): number {
  let count = 0
  for (let i = 0; i < line.length; i++) {
    if (line.charCodeAt(i) === 9) count++
  }
  return count
}

function pushTextOrHeading(parts: Part[], line: string): void {
  const match = /^(#{1,6}) +(.+)$/.exec(line)
  if (match) {
    parts.push({ kind: 'heading', level: match[1].length, text: match[2].trim() })
  } else {
    parts.push({ kind: 'text', text: line })
  }
}

/** A text document. Lines with tabs that follow each other are a table; its rows are padded to the same width. */
export function wordParts(text: string): Part[] {
  const lines = splitLines(text)
  const parts: Part[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    if (line.trim() === '') {
      i++
      continue
    }

    if (line.includes('\t')) {
      let end = i
      while (end < lines.length && lines[end].trim() !== '' && lines[end].includes('\t')) end++
      const runLen = end - i
      if (runLen >= 2 || countTabs(line) >= 2) {
        const rows: string[][] = []
        let width = 0
        for (let j = i; j < end; j++) {
          const cells = lines[j].split('\t').map((cell) => cell.trim())
          if (cells.length > width) width = cells.length
          rows.push(cells)
        }
        for (const row of rows) {
          while (row.length < width) row.push('')
        }
        parts.push({ kind: 'table', rows })
        i = end
        continue
      }
    }

    pushTextOrHeading(parts, line)
    i++
  }

  return parts
}

/** The sheets of a workbook, each with its name and cells. Rows keep their own length. */
export function sheetParts(text: string): { name: string; rows: string[][] }[] {
  const lines = splitLines(text)
  const sheets: { name: string; rows: string[][] }[] = []
  let current: { name: string; rows: string[][] } | undefined

  for (const line of lines) {
    if (line.trim() === '') continue
    if (line.startsWith('## ') || line === '##') {
      current = { name: line.length > 3 ? line.slice(3).trim() : '', rows: [] }
      sheets.push(current)
      continue
    }
    if (!current) {
      current = { name: '', rows: [] }
      sheets.push(current)
    }
    current.rows.push(line.split('\t'))
  }

  return sheets
}

/** The slides: a number, the first line as its title, and the other lines. Empty slides are kept. */
export function slideParts(text: string): { number: number; title: string; lines: string[] }[] {
  const lines = splitLines(text)
  const slides: { number: number; title: string; lines: string[] }[] = []
  let current: { number: number; title: string; lines: string[] } | undefined
  let hasTitle = false

  for (const line of lines) {
    if (line.trim() === '') continue
    const header = /^## (\d+)$/.exec(line)
    if (header) {
      current = { number: Number(header[1]), title: '', lines: [] }
      slides.push(current)
      hasTitle = false
      continue
    }
    if (!current) continue
    if (!hasTitle) {
      current.title = line
      hasTitle = true
    } else {
      current.lines.push(line)
    }
  }

  return slides
}
