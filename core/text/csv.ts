export type Cell = { value: string; raw: string }
export type Row = { cells: Cell[]; end: string }
export type Table = { bom: boolean; delimiter: ',' | '\t' | ';'; rows: Row[]; width: number }
export const tableLimits = { rows: 20000, columns: 300 }

type Delimiter = ',' | '\t' | ';'
const delimiters: Delimiter[] = [',', ';', '\t']

function detectDelimiter(body: string, file: string): Delimiter {
  if (/\.tsv$/i.test(file)) return '\t'
  const sampleLines = 20
  const counts: Record<Delimiter, number[]> = { ',': [], ';': [], '\t': [] }
  let lineCounts: Record<Delimiter, number> = { ',': 0, ';': 0, '\t': 0 }
  let hasContent = false
  let inQuote = false
  let atFieldStart = true
  let sampled = 0

  const flushLine = () => {
    if (!hasContent) return
    for (const d of delimiters) counts[d].push(lineCounts[d])
    lineCounts = { ',': 0, ';': 0, '\t': 0 }
    hasContent = false
    sampled++
  }

  for (let i = 0; i < body.length && sampled < sampleLines; i++) {
    const ch = body[i]
    if (inQuote) {
      if (ch === '"') {
        if (body[i + 1] === '"') i++
        else inQuote = false
      }
      continue
    }
    if (ch === '"' && atFieldStart) {
      inQuote = true
      hasContent = true
      atFieldStart = false
    } else if (ch === ',' || ch === ';' || ch === '\t') {
      lineCounts[ch]++
      hasContent = true
      atFieldStart = true
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && body[i + 1] === '\n') i++
      flushLine()
      atFieldStart = true
    } else {
      hasContent = true
      atFieldStart = false
    }
  }
  if (sampled < sampleLines) flushLine()

  const lineTotal = counts[','].length
  if (lineTotal === 0) return ','

  const score = (d: Delimiter): [number, number, number] => {
    const list = counts[d]
    let present = 0
    let total = 0
    let consistent = list[0] > 0
    for (const c of list) {
      if (c > 0) present++
      total += c
      if (c !== list[0]) consistent = false
    }
    if (total === 0) return [0, 0, 0]
    return [present, lineTotal > 1 && consistent ? 1 : 0, total]
  }

  const compare = (a: [number, number, number], b: [number, number, number]) =>
    a[0] - b[0] || a[1] - b[1] || a[2] - b[2]

  let best: Delimiter = ','
  let bestScore = score(',')
  let tied = false
  for (const d of [';', '\t'] as const) {
    const s = score(d)
    const cmp = compare(s, bestScore)
    if (cmp > 0) {
      best = d
      bestScore = s
      tied = false
    } else if (cmp === 0) {
      tied = true
    }
  }
  return bestScore[2] === 0 || tied ? ',' : best
}

function formatCell(value: string, delimiter: Delimiter): string {
  const needsQuotes =
    value.includes(delimiter) ||
    value.includes('"') ||
    value.includes('\n') ||
    value.includes('\r') ||
    (value.length > 0 && (value[0] === ' ' || value[value.length - 1] === ' '))
  return needsQuotes ? '"' + value.replace(/"/g, '""') + '"' : value
}

function emptyCell(): Cell {
  return { value: '', raw: '' }
}

function mostCommonEnd(rows: Row[]): string {
  let lf = 0
  let crlf = 0
  let cr = 0
  for (const row of rows) {
    if (row.end === '\n') lf++
    else if (row.end === '\r\n') crlf++
    else if (row.end === '\r') cr++
  }
  if (crlf > lf && crlf >= cr) return '\r\n'
  if (cr > lf && cr > crlf) return '\r'
  return '\n'
}

/** undefined when the text is not a table that can be written back safely: too large, or a quote that never closes. */
export function readTable(text: string, file: string): Table | undefined {
  const bom = text.startsWith('\uFEFF')
  const body = bom ? text.slice(1) : text
  const delimiter = detectDelimiter(body, file)
  const rows: Row[] = []
  let width = 0
  let i = 0
  const len = body.length

  while (i < len) {
    if (rows.length >= tableLimits.rows) return undefined
    const cells: Cell[] = []
    let end = ''

    while (true) {
      if (cells.length >= tableLimits.columns) return undefined
      const start = i
      if (body[i] === '"') {
        i++
        let value = ''
        let closed = false
        while (i < len) {
          const ch = body[i]
          if (ch === '"') {
            if (body[i + 1] === '"') {
              value += '"'
              i += 2
            } else {
              i++
              closed = true
              break
            }
          } else {
            value += ch
            i++
          }
        }
        if (!closed) return undefined
        const raw = body.slice(start, i)
        if (i < len && body[i] !== delimiter && body[i] !== '\r' && body[i] !== '\n') return undefined
        cells.push({ value, raw })
      } else {
        while (i < len && body[i] !== delimiter && body[i] !== '\r' && body[i] !== '\n') i++
        const raw = body.slice(start, i)
        cells.push({ value: raw, raw })
      }

      if (i < len && body[i] === delimiter) {
        i++
        continue
      }
      if (i < len && body[i] === '\r') {
        if (body[i + 1] === '\n') {
          end = '\r\n'
          i += 2
        } else {
          end = '\r'
          i++
        }
      } else if (i < len && body[i] === '\n') {
        end = '\n'
        i++
      }
      break
    }

    if (cells.length > width) width = cells.length
    rows.push({ cells, end })
  }

  return { bom, delimiter, rows, width }
}

export function writeTable(table: Table): string {
  const parts: string[] = table.bom ? ['\uFEFF'] : []
  for (const row of table.rows) {
    parts.push(row.cells.map((cell) => cell.raw).join(table.delimiter), row.end)
  }
  return parts.join('')
}

export function setCell(table: Table, row: number, column: number, value: string): Table {
  if (
    !Number.isInteger(row) ||
    !Number.isInteger(column) ||
    row < 0 ||
    row >= table.rows.length ||
    column < 0
  )
    return table
  const current = table.rows[row]
  if (column < current.cells.length) {
    if (current.cells[column].value === value) return table
  } else if (value === '') {
    return table
  }
  const cells = current.cells.slice()
  while (cells.length < column) cells.push(emptyCell())
  cells[column] = { value, raw: formatCell(value, table.delimiter) }
  const rows = table.rows.slice()
  rows[row] = { cells, end: current.end }
  return {
    bom: table.bom,
    delimiter: table.delimiter,
    rows,
    width: Math.max(table.width, cells.length)
  }
}

export function addRow(table: Table, at: number): Table {
  const index = Math.max(0, Math.min(Math.trunc(at), table.rows.length))
  const nl = mostCommonEnd(table.rows)
  const hadLastNewline = table.rows.length > 0 && table.rows[table.rows.length - 1].end !== ''
  const cellCount = Math.max(1, table.width)
  const cells = Array.from({ length: cellCount }, emptyCell)
  const rows = table.rows.slice()

  if (index === rows.length) {
    if (rows.length > 0 && !hadLastNewline) {
      const prev = rows[rows.length - 1]
      rows[rows.length - 1] = { cells: prev.cells, end: nl }
    }
    rows.push({ cells, end: hadLastNewline ? nl : '' })
  } else {
    rows.splice(index, 0, { cells, end: nl })
  }

  return {
    bom: table.bom,
    delimiter: table.delimiter,
    rows,
    width: Math.max(table.width, cellCount)
  }
}

export function removeRow(table: Table, at: number): Table {
  if (!Number.isInteger(at) || at < 0 || at >= table.rows.length) return table
  const hadLastNewline = table.rows[table.rows.length - 1].end !== ''
  const rows = table.rows.slice(0, at).concat(table.rows.slice(at + 1))
  if (rows.length > 0 && !hadLastNewline && rows[rows.length - 1].end !== '') {
    const last = rows[rows.length - 1]
    rows[rows.length - 1] = { cells: last.cells, end: '' }
  }
  let width = 0
  for (const row of rows) if (row.cells.length > width) width = row.cells.length
  return {
    bom: table.bom,
    delimiter: table.delimiter,
    rows,
    width
  }
}

export function addColumn(table: Table, at: number): Table {
  if (table.rows.length === 0) return table
  const index = Math.max(0, Math.min(Math.trunc(at), table.width))
  const rows = table.rows.map((row) => {
    if (index > row.cells.length) return row
    const cells = row.cells.slice()
    cells.splice(index, 0, emptyCell())
    return { cells, end: row.end }
  })
  let width = 0
  for (const row of rows) if (row.cells.length > width) width = row.cells.length
  return {
    bom: table.bom,
    delimiter: table.delimiter,
    rows,
    width
  }
}

export function removeColumn(table: Table, at: number): Table {
  if (!Number.isInteger(at) || at < 0 || at >= table.width) return table
  const rows = table.rows.map((row) => {
    if (at >= row.cells.length) return row
    const cells = row.cells.slice(0, at).concat(row.cells.slice(at + 1))
    return { cells, end: row.end }
  })
  let width = 0
  for (const row of rows) if (row.cells.length > width) width = row.cells.length
  return {
    bom: table.bom,
    delimiter: table.delimiter,
    rows,
    width
  }
}

export function columnName(index: number): string {
  if (!Number.isInteger(index) || index < 0) return ''
  let n = index
  let name = ''
  while (n >= 0) {
    name = String.fromCharCode(65 + (n % 26)) + name
    n = Math.floor(n / 26) - 1
  }
  return name
}

const inOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const amount = (value: string) => {
  const text = value.trim().replace(/,(?=\d{3}(?:\D|$))/g, '')
  return /^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$/i.test(text) ? Number(text) : undefined
}
/** What the numbers among some values come to. */
export function totals(values: string[]) {
  const numbers = values.flatMap((x) => amount(x) ?? [])
  return { count: numbers.length, sum: Number(numbers.reduce((a, b) => a + b, 0).toPrecision(12)) }
}
/** Puts the rows from the given one on in order of a column. Numbers come first, and nothing at the very end. */
export function sortRows(table: Table, column: number, down: boolean, from = 1): Table {
  const rest = table.rows.slice(from)
  const keys = new Map(
    rest.map((row) => {
      const value = row.cells[column]?.value.trim() ?? ''
      return [row, { value, number: amount(value) }]
    })
  )
  const sorted = rest.slice().sort((x, y) => {
    const a = keys.get(x)!
    const b = keys.get(y)!
    if (!a.value || !b.value) return Number(!a.value) - Number(!b.value)
    const turn = down ? -1 : 1
    if (a.number !== undefined && b.number !== undefined) return (a.number - b.number) * turn
    if (a.number !== undefined || b.number !== undefined) return a.number !== undefined ? -turn : turn
    return inOrder.compare(a.value, b.value) * turn
  })
  if (sorted.every((row, i) => row === rest[i])) return table
  // The ends of the lines stay where they are, so that the last one keeps having none.
  const usual = mostCommonEnd(table.rows)
  const rows = sorted.map((row, i) => ({
    cells: row.cells,
    end: i === rest.length - 1 ? rest[i].end : rest[i].end || usual
  }))
  return { ...table, rows: [...table.rows.slice(0, from), ...rows] }
}
/** Writes a block of values with its first one at the given cell, and makes room where there is none. */
export function setBlock(table: Table, row: number, column: number, values: string[][]): Table | undefined {
  const wide = Math.max(0, ...values.map((x) => x.length))
  if (row + values.length > tableLimits.rows || column + wide > tableLimits.columns) return
  const usual = mostCommonEnd(table.rows)
  const rows = table.rows.slice()
  const last = rows.at(-1)?.end ?? ''
  if (rows.length && !last && row + values.length > rows.length)
    rows[rows.length - 1] = { ...rows[rows.length - 1], end: usual }
  while (rows.length < row + values.length)
    rows.push({ cells: Array.from({ length: Math.max(1, table.width) }, emptyCell), end: usual })
  if (rows.length > table.rows.length) rows[rows.length - 1].end = last
  let width = table.width
  values.forEach((line, i) => {
    const cells = rows[row + i].cells.slice()
    line.forEach((value, j) => {
      const at = column + j
      if (cells[at]?.value === value || (!cells[at] && !value)) return
      while (cells.length < at) cells.push(emptyCell())
      cells[at] = { value, raw: formatCell(value, table.delimiter) }
    })
    rows[row + i] = { cells, end: rows[row + i].end }
    width = Math.max(width, cells.length)
  })
  return { ...table, rows, width }
}
/** Values that were copied out of another table, or of this one. */
export function readBlock(text: string): string[][] {
  const rows = readTable(text.replace(/\r\n?/g, '\n').replace(/\n$/, ''), 'x.tsv')?.rows
  return rows?.length ? rows.map((x) => x.cells.map((y) => y.value)) : [[text]]
}
export const writeBlock = (values: string[][]) =>
  values
    .map((row) => row.map((x) => (/["\t\n\r]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x)).join('\t'))
    .join('\n')
