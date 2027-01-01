const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const {
  readTable,
  writeTable,
  setCell,
  addRow,
  removeRow,
  addColumn,
  removeColumn,
  columnName,
  tableLimits,
  readBlock,
  setBlock,
  sortRows,
  totals,
  writeBlock
} = require('../dist/core/text/csv.js') as typeof import('../core/text/csv')

test('delimiter detection respects .tsv, quotes, consistency, and comma tie-breaking', () => {
  const tsv = readTable('a,b\tc,d\n1,2\t3,4\n', 'sheet.tsv')
  assert.ok(tsv)
  assert.equal(tsv.delimiter, '\t')
  assert.deepEqual(
    tsv.rows.map((r) => r.cells.map((c) => c.value)),
    [
      ['a,b', 'c,d'],
      ['1,2', '3,4']
    ]
  )

  const tsvUpper = readTable('a;b\tc\n', 'DATA.TSV')
  assert.ok(tsvUpper)
  assert.equal(tsvUpper.delimiter, '\t')

  const semi = readTable('item;price\napple;1,50\npear;2,25\n', 'prices.csv')
  assert.ok(semi)
  assert.equal(semi.delimiter, ';')
  assert.equal(semi.rows[1].cells[1].value, '1,50')

  const tab = readTable('k\tv\nalpha\t1\nbeta\t2\n', 'data.csv')
  assert.ok(tab)
  assert.equal(tab.delimiter, '\t')

  const quotedCommas = readTable('"a,b,c";d\n"1,2,3";4\n', 'data.csv')
  assert.ok(quotedCommas)
  assert.equal(quotedCommas.delimiter, ';')

  // Ties always go to comma.
  assert.equal(readTable('a,b;c\n1,2;3\n', 'tie.csv')?.delimiter, ',')
  assert.equal(readTable('a;b\tc\n1;2\t3\n', 'tie2.csv')?.delimiter, ',')
  assert.equal(readTable('single\ncolumn\n', 'one.csv')?.delimiter, ',')
  assert.equal(readTable('', 'empty.csv')?.delimiter, ',')
})

test('preserves untouched bytes: BOM, unnecessary quotes, spaces, mixed newlines, missing last newline', () => {
  const input = '\uFEFF"kept", plain ,a"b\r\n"multi\nline",second\rthird, "spaced" \nlast'
  const table = readTable(input, 'hand.csv')
  assert.ok(table)
  assert.equal(table.bom, true)
  assert.equal(writeTable(table), input)
  assert.equal(table.rows[0].cells[0].value, 'kept')
  assert.equal(table.rows[0].cells[0].raw, '"kept"')
  assert.equal(table.rows[0].cells[1].value, ' plain ')
  assert.equal(table.rows[0].cells[2].value, 'a"b')
  assert.equal(table.rows[1].cells[0].value, 'multi\nline')
  assert.equal(table.rows[0].end, '\r\n')
  assert.equal(table.rows[1].end, '\r')
  assert.equal(table.rows[2].end, '\n')
  assert.equal(table.rows[3].end, '')
})

test('setCell quotes only when needed, shares untouched rows, pads short rows, and is identity on same value', () => {
  const input = '"alpha", beta ,gamma\r\nshort\r\none,two,three'
  const table = readTable(input, 'edit.csv')
  assert.ok(table)

  // Same value returns the exact same table object and keeps original raw quoting.
  assert.equal(setCell(table, 0, 0, 'alpha'), table)
  assert.equal(setCell(table, 1, 2, ''), table)
  assert.equal(setCell(table, -1, 0, 'x'), table)
  assert.equal(setCell(table, 9, 0, 'x'), table)

  // Editing row 1 beyond its length pads with empty cells and shares rows 0 and 2.
  const padded = setCell(table, 1, 3, 'a, "b"')
  assert.notEqual(padded, table)
  assert.equal(padded.rows[0], table.rows[0])
  assert.equal(padded.rows[2], table.rows[2])
  assert.equal(padded.width, 4)
  assert.equal(writeTable(padded), '"alpha", beta ,gamma\r\nshort,,,"a, ""b"""\r\none,two,three')

  // Quoting rules for edited cells.
  const plain = setCell(table, 0, 0, 'plain')
  assert.equal(plain.rows[0].cells[0].raw, 'plain')
  assert.equal(setCell(table, 0, 0, ' lead').rows[0].cells[0].raw, '" lead"')
  assert.equal(setCell(table, 0, 0, 'trail ').rows[0].cells[0].raw, '"trail "')
  assert.equal(setCell(table, 0, 0, 'in\nline').rows[0].cells[0].raw, '"in\nline"')
  assert.equal(setCell(table, 0, 0, 'in\rline').rows[0].cells[0].raw, '"in\rline"')
  assert.equal(setCell(table, 0, 0, 'say "hi"').rows[0].cells[0].raw, '"say ""hi"""')
  assert.equal(setCell(table, 0, 0, 'a;b').rows[0].cells[0].raw, 'a;b')
})

test('addRow and removeRow preserve the dominant newline and trailing newline presence', () => {
  // File with CRLF dominant and no trailing newline.
  const noTail = readTable('a,b\r\nc,d\r\ne,f\ng,h', 'crlf.csv')
  assert.ok(noTail)
  const appended = addRow(noTail, 4)
  assert.equal(appended.rows[0], noTail.rows[0])
  assert.equal(appended.rows[1], noTail.rows[1])
  assert.equal(appended.rows[2], noTail.rows[2])
  assert.equal(writeTable(appended), 'a,b\r\nc,d\r\ne,f\ng,h\r\n,')

  const inserted = addRow(noTail, 1)
  assert.equal(inserted.rows[0], noTail.rows[0])
  assert.equal(inserted.rows[2], noTail.rows[1])
  assert.equal(inserted.rows[4], noTail.rows[3])
  assert.equal(writeTable(inserted), 'a,b\r\n,\r\nc,d\r\ne,f\ng,h')

  // Removing the last row keeps the file without a last newline.
  const droppedLast = removeRow(noTail, 3)
  assert.equal(droppedLast.rows[0], noTail.rows[0])
  assert.equal(writeTable(droppedLast), 'a,b\r\nc,d\r\ne,f')

  // File with a trailing newline keeps it on addRow and removeRow.
  const withTail = readTable('a,b\nc,d\n', 'lf.csv')
  assert.ok(withTail)
  const appendedTail = addRow(withTail, 2)
  assert.equal(appendedTail.rows[0], withTail.rows[0])
  assert.equal(appendedTail.rows[1], withTail.rows[1])
  assert.equal(writeTable(appendedTail), 'a,b\nc,d\n,\n')
  assert.equal(writeTable(removeRow(withTail, 1)), 'a,b\n')
})

test('addColumn and removeColumn handle ragged rows and share untouched rows', () => {
  const table = readTable('a,b,c\n1\nx,y\n', 'ragged.csv')
  assert.ok(table)

  const added = addColumn(table, 2)
  assert.equal(added.rows[1], table.rows[1])
  assert.equal(added.width, 4)
  assert.equal(writeTable(added), 'a,b,,c\n1\nx,y,\n')

  const removed = removeColumn(added, 2)
  assert.equal(removed.rows[1], added.rows[1])
  assert.equal(removed.width, 3)
  assert.equal(writeTable(removed), 'a,b,c\n1\nx,y\n')

  const addedStart = addColumn(table, 0)
  assert.equal(writeTable(addedStart), ',a,b,c\n,1\n,x,y\n')
  assert.equal(writeTable(removeColumn(addedStart, 0)), 'a,b,c\n1\nx,y\n')
})

test('columnName maps 0-based indices to spreadsheet letters', () => {
  assert.equal(columnName(0), 'A')
  assert.equal(columnName(1), 'B')
  assert.equal(columnName(25), 'Z')
  assert.equal(columnName(26), 'AA')
  assert.equal(columnName(27), 'AB')
  assert.equal(columnName(51), 'AZ')
  assert.equal(columnName(52), 'BA')
  assert.equal(columnName(701), 'ZZ')
  assert.equal(columnName(702), 'AAA')
})

test('readTable rejects unclosed quotes, trailing garbage after quotes, and oversized inputs', () => {
  assert.equal(readTable('"unclosed', 'a.csv'), undefined)
  assert.equal(readTable('a,"b""c\n1,2', 'a.csv'), undefined)
  assert.equal(readTable('"""', 'a.csv'), undefined)
  assert.equal(readTable('"abc"def,g\n', 'a.csv'), undefined)
  assert.equal(readTable('"abc" ,g\n', 'a.csv'), undefined)

  // Limits: exact limit succeeds, limit + 1 fails.
  const maxCols = Array.from({ length: tableLimits.columns }, () => 'x').join(',')
  assert.ok(readTable(maxCols, 'cols.csv'))
  assert.equal(readTable(maxCols + ',x', 'cols.csv'), undefined)

  const maxRows = 'x\n'.repeat(tableLimits.rows)
  assert.ok(readTable(maxRows, 'rows.csv'))
  assert.equal(readTable(maxRows + 'x\n', 'rows.csv'), undefined)
})

test('round-trips handmade edge cases and 2500 seeded pseudo-random strings byte for byte', () => {
  const handmade = [
    '',
    '\uFEFF',
    '\n',
    '\r\n',
    '\r',
    ',',
    ',,',
    'a,',
    ',a',
    '""',
    '""""',
    '"a""b","c\r\nd"',
    '\uFEFF"日本語","a;b"\r\n1;2;3\r4\t5\t6',
    'a,b\n\n\nc,d',
    ' "x",y"z,"w"',
    'a;b\r\nc;d\r\n'
  ]
  for (const sample of handmade) {
    const parsed = readTable(sample, 'handmade.csv')
    assert.ok(parsed, `expected readable: ${JSON.stringify(sample)}`)
    assert.equal(writeTable(parsed), sample, `mismatch on ${JSON.stringify(sample)}`)
  }

  let state = 0x51a7c0de
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 0x100000000
  }
  const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)]
  const alphabet = ['a', 'b', ' ', ',', ';', '\t', '"', '\n', '\r', '\r\n', '日', '本', '0', '']

  let readableCount = 0
  let unreadableCount = 0
  for (let i = 0; i < 2500; i++) {
    let text = next() < 0.2 ? '\uFEFF' : ''
    const file = next() < 0.2 ? 'f.tsv' : 'f.csv'
    if (i < 1500) {
      // Structured random CSV with mixed quoting, spaces, ragged rows, and mixed newlines.
      const delim = file.endsWith('.tsv') ? '\t' : pick([',', ';', '\t'] as const)
      const rowCount = Math.floor(next() * 8)
      for (let r = 0; r < rowCount; r++) {
        const colCount = 1 + Math.floor(next() * 6)
        const cells: string[] = []
        for (let c = 0; c < colCount; c++) {
          const quoted = next() < 0.35
          let body = ''
          const len = Math.floor(next() * 6)
          for (let k = 0; k < len; k++) {
            const ch = pick(alphabet)
            if (!quoted && (ch === delim || ch === '\n' || ch === '\r' || ch === '\r\n')) continue
            if (!quoted && body.length === 0 && ch === '"') continue
            body += quoted && ch === '"' ? '""' : ch
          }
          cells.push(quoted ? `"${body}"` : body)
        }
        const isLast = r === rowCount - 1
        const end = isLast ? pick(['', '\n', '\r\n', '\r']) : pick(['\n', '\r\n', '\r'])
        text += cells.join(delim) + end
      }
    } else {
      // Fully arbitrary characters from the alphabet including broken quotes.
      const len = Math.floor(next() * 40)
      for (let k = 0; k < len; k++) text += pick(alphabet)
    }

    const parsed = readTable(text, file)
    if (parsed) {
      readableCount++
      const written = writeTable(parsed)
      assert.equal(written, text, `round-trip failed for seed index ${i}: ${JSON.stringify(text)}`)
    } else {
      unreadableCount++
    }
  }
  assert.ok(readableCount >= 1500, `expected many readable cases, got ${readableCount}`)
  assert.ok(unreadableCount > 0, 'expected some unreadable random cases')
})

test('rows are put in order below the first one, numbers before words and nothing at the end', () => {
  const table = readTable('name,n\nb,10\na,9\nc,\nd,x\ne,"1,200"', 'a.csv')!
  assert.equal(writeTable(sortRows(table, 1, false)), 'name,n\na,9\nb,10\ne,"1,200"\nd,x\nc,')
  assert.equal(writeTable(sortRows(table, 1, true)), 'name,n\nd,x\ne,"1,200"\nb,10\na,9\nc,')
  assert.equal(sortRows(readTable('a\n1\n2\n', 'a.csv')!, 0, false).rows.length, 3)
})
test('a block of values is written, and the table grows for it', () => {
  const table = readTable('a,b\r\n1,2', 'a.csv')!
  const next = setBlock(table, 1, 1, [
    ['x', 'y,z'],
    ['', '3']
  ])!
  assert.equal(writeTable(next), 'a,b\r\n1,x,"y,z"\r\n,,3')
  assert.equal(next.width, 3)
  assert.equal(writeTable(table), 'a,b\r\n1,2')
  assert.equal(writeTable(setBlock(readTable('', 'a.csv')!, 0, 0, [['first']])!), 'first')
  assert.equal(setBlock(table, 0, 299, [['1', '2']]), undefined)
})
test('values go to other tables and come back', () => {
  const values = [
    ['a', 'two\nlines'],
    ['say "so"', '']
  ]
  assert.deepEqual(readBlock(writeBlock(values)), values)
  assert.deepEqual(readBlock('one\ttwo\r\n'), [['one', 'two']])
  assert.deepEqual(readBlock('"never closed'), [['"never closed']])
  assert.deepEqual(totals(['1', '2.5', 'x', '1,000', '', '0.1', '0.2']), { count: 5, sum: 1003.8 })
})
