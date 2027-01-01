const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { zip } = require('./sampleZip.ts') as { zip: (files: Record<string, string>) => Buffer }
const { readData } = require('../dist/main/knowledge/load') as typeof import('../main/knowledge/load')
const { pdf } = require('./samplePdf.ts') as { pdf: (hex: string) => Buffer }
const { fetchPage } = require('../dist/main/knowledge/web') as typeof import('../main/knowledge/web')

test('text is read in the encodings people still have', async () => {
  // "日本語の資料です" in each of them.
  for (const [name, hex] of [
    ['utf-8', 'e697a5e69cace8aa9ee381aee8b387e69699e381a7e38199'],
    ['shift_jis', '93fa967b8cea82cc8e9197bf82c582b7'],
    ['euc-jp', 'c6fccbdcb8eca4cebbf1cec1a4c7a4b9'],
    ['utf-16', 'fffee5652c679e8a6e30c78c996567305930']
  ])
    assert.equal((await readData('a.txt', Buffer.from(hex, 'hex'))).text, '日本語の資料です', name)
  assert.equal((await readData('a.txt', Buffer.from('  \n'))).state, 'empty')
  await assert.rejects(readData('a.bin', Buffer.from([1, 0, 2, 0, 3])), /Unsupported/)
  await assert.rejects(readData('a.zip', zip({ 'a.txt': 'x' })), /Unsupported/)
})
test('a page keeps its order and loses what is only for the browser', async () => {
  const page = `<!doctype html><html><head><title>Guide &amp; rules</title><style>x{}</style></head><body><nav>Menu</nav>
    <h2>Hours</h2><p>Round&nbsp;to <b>half</b> hours.</p><ul><li>one<li>two</ul><script>alert(1)</script>
    <table><tr><td>a</td><td>b</td></tr></table><pre>if (a) {
  b()
}</pre></body></html>`
  const { text, title } = await readData('page', Buffer.from(page))
  assert.equal(title, 'Guide & rules')
  assert.equal(text, '## Hours\n\nRound to half hours.\n\n- one\n- two\n\na\tb\n\nif (a) {\n  b()\n}')
})
test('documents of office programs are read', async () => {
  const p = (text: string, style = '') =>
    `<w:p>${style && `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>`}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`
  const cell = (text: string) => `<w:tc>${p(text)}</w:tc>`
  const word = zip({
    'word/document.xml': `<w:document><w:body>${p('Rules', 'Heading1')}${p('Fast &amp; plain')}<w:tbl><w:tr>${cell('a')}${cell('b')}</w:tr></w:tbl><w:p><w:del><w:r><w:delText>gone</w:delText></w:r></w:del></w:p></w:body></w:document>`
  })
  assert.equal((await readData('a.docx', word)).text, '# Rules\nFast & plain\na\tb')
  const talk = zip({
    'ppt/slides/slide10.xml': '<p:sld><a:p><a:r><a:t>Last</a:t></a:r></a:p></p:sld>',
    'ppt/slides/slide2.xml': '<p:sld><a:p><a:r><a:t>First</a:t></a:r></a:p></p:sld>'
  })
  assert.equal((await readData('a.pptx', talk)).text, '## 2\nFirst\n\n## 10\nLast')
  const table = zip({
    'xl/workbook.xml': '<workbook><sheets><sheet name="時間" sheetId="1" r:id="r1"/></sheets></workbook>',
    'xl/_rels/workbook.xml.rels':
      '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
    // The reading of a name stands beside it.
    'xl/sharedStrings.xml':
      '<sst><si><t>作業</t><rPh sb="0" eb="2"><t>サギョウ</t></rPh></si><si><r><t>half</t></r><r><t> hour</t></r></si></sst>',
    'xl/styles.xml':
      '<styleSheet><numFmts><numFmt numFmtId="170" formatCode="yyyy/m/d"/></numFmts><cellXfs><xf numFmtId="0"/><xf numFmtId="170"/></cellXfs></styleSheet>',
    'xl/worksheets/sheet1.xml':
      '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="2"><c r="A2" s="1"><v>46023</v></c><c r="B2"><v>1.5</v></c><c r="C2" t="inlineStr"><is><t>ok</t></is></c></row></sheetData></worksheet>'
  })
  assert.equal((await readData('a.xlsx', table)).text, '## 時間\n作業\t\thalf hour\n2026-01-01\t1.5\tok')
})
test('a PDF is read, also when only a table says which characters it shows', async () => {
  const { text, state } = await readData('a.pdf', pdf('93fa967b8cea82cc8e9197bf'))
  assert.equal(text, '日本語の資料')
  assert.equal(state, 'ready')
  assert.equal((await readData('b.pdf', pdf(''))).state, 'empty')
  await assert.rejects(readData('c.pdf', Buffer.from('%PDF-1.4 nothing')), /Unreadable/)
})
test('damaged or hostile documents end by themselves', async () => {
  const good = zip({ 'word/document.xml': '<w:p/>' })
  await assert.rejects(readData('a.docx', good.subarray(0, 40)), /Unreadable/)
  const bomb = zip({ 'word/document.xml': 'a'.repeat(70 * 1024 * 1024) })
  assert.ok(bomb.length < 200000)
  await assert.rejects(readData('a.docx', bomb), /Unreadable/)
})
test('a page is only loaded from the public web', async () => {
  const seen: string[] = []
  const load = (answers: Record<string, Response>) =>
    (async (url: URL) => {
      seen.push(url.href)
      return answers[url.href]
    }) as unknown as typeof fetch
  const to = (location: string) => new Response(null, { status: 302, headers: { location } })
  const good = await fetchPage(
    'https://example.org/a',
    load({
      'https://example.org/a': to('/guide%20one'),
      'https://example.org/guide%20one': new Response('hello', { headers: { 'content-type': 'text/plain' } })
    })
  )
  assert.deepEqual([good.name, good.type, good.data.toString()], ['guide one', 'text/plain', 'hello'])
  for (const target of [
    'http://example.org/',
    ...['127.0.0.1', '10.0.0.1', 'router', 'a.local', '[::1]'].map((host) => `https://${host}/`),
    'file:///etc/hosts'
  ]) {
    seen.length = 0
    await assert.rejects(
      fetchPage('https://example.org/a', load({ 'https://example.org/a': to(target) })),
      /HTTPS/
    )
    assert.deepEqual(seen, ['https://example.org/a'])
  }
  await assert.rejects(fetchPage(`https://${'10.0.0.1'}/`, load({})), /HTTPS/)
  await assert.rejects(
    fetchPage(
      'https://example.org/a',
      load({ 'https://example.org/a': new Response('no', { status: 404 }) })
    ),
    /HTTP 404/
  )
  const big = new Response(new Uint8Array(6 * 1024 * 1024))
  await assert.rejects(
    fetchPage('https://example.org/a', load({ 'https://example.org/a': big })),
    /Too large/
  )
})
