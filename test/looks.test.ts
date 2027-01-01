const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { buildSync } = require('esbuild') as typeof import('esbuild')
type Edit = import('../core/looks/edits').Edit
function load(file: string): unknown {
  const { outputFiles } = buildSync({ entryPoints: [file], format: 'cjs', bundle: true, write: false })
  const m = { exports: {} }
  new Function('module', 'exports', outputFiles[0].text)(m, m.exports)
  return m.exports
}
const { snap } = load('core/canvas/snap.ts') as typeof import('../core/canvas/snap')
const { linesOf } = load('core/looks/edits.ts') as typeof import('../core/looks/edits')
const { masked, plainPlace, requestFor } = load(
  'core/looks/request.ts'
) as typeof import('../core/looks/request')
const { amount, hexOf, solid, typedAmount, typedColor } = load(
  'core/looks/values.ts'
) as typeof import('../core/looks/values')
const { applied, empty, marked } = load(
  'renderer/looks/source.ts'
) as typeof import('../renderer/looks/source')

const change = (mark: number, more: Partial<Edit>): Edit => ({
  id: mark,
  name: 'x',
  words: '',
  mark,
  at: { x: 0, y: 0, width: 1, height: 1 },
  styles: [],
  texts: [],
  ...more
})
const style = (key: Edit['styles'][number]['key'], to: string, strong = false) => ({
  key,
  from: '',
  to,
  strong
})
const numberOf = (source: string, tag: RegExp) => {
  const found = new RegExp(tag.source.replace('MARK', 'data-shikaki-mark="(\\d+)"')).exec(marked(source))
  assert(found, marked(source))
  return Number(found[1])
}
const page = `<!DOCTYPE html>
<!-- keep   me -->
<html lang=ja>
<head><title>a &amp; b</title><style>p { color : red }</style></head>
<body   class='x'>
  <h1  id=top>Hello &copy; 2024
     World</h1>
  <ul><li>one<li style=color:red>two</ul>
  <table><tr><td>cell</table>
  <p style="margin: 1px; background: url(data:image/png;base64,AA=)">a &lt; b<br>c</p>
  <img src=a.png srcset="b.png 2x" alt="">
  <script>document.write("<p>no</p>")</script>
</body>
</html>
`
test('a file is changed only where something was changed', () => {
  const h1 = numberOf(page, /<h1 MARK/)
  const one = applied(page, [change(h1, { styles: [style('font-size', '40px')] })])
  assert.equal(one.missed, 0)
  assert.equal(one.body, page.replace('<h1  id=top>', '<h1 style="font-size: 40px"  id=top>'))
  assert.equal(applied(page, []).body, page)
  const text = 'Hello © 2024\n     World'
  const words = applied(page, [change(h1, { texts: [{ part: 0, from: text, to: 'Hello © 2025 World' }] })])
  assert.equal(words.body, page.replace('2024', '2025'), 'the entity and the line break stay')
  const other = applied(page, [change(h1, { texts: [{ part: 0, from: text, to: 'A <b> & "c"' }] })])
  assert.equal(other.body, page.replace('Hello &copy; 2024\n     World', 'A &lt;b> &amp; "c"'))
})
test('what the style of an element says already stays', () => {
  const p = numberOf(page, /<p MARK/)
  const { body } = applied(page, [
    change(p, { styles: [style('margin-top', '9px'), style('color', '#112233')] })
  ])
  assert.equal(
    body,
    page.replace(
      'margin: 1px; background: url(data:image/png;base64,AA=)',
      'margin: 1px; background: url(data:image/png;base64,AA=); margin-top: 9px; color: #112233'
    )
  )
  const li = numberOf(page, /<li MARK style/)
  assert.equal(
    applied(page, [change(li, { styles: [style('color', 'blue', true)] })]).body,
    page.replace('<li style=color:red>', '<li style="color: blue !important">')
  )
  const strong = '<p style="padding: 1px !important">x</p>'
  assert.equal(
    applied(strong, [change(0, { styles: [style('padding-top', '4px')] })]).body,
    '<p style="padding: 1px !important; padding-top: 4px !important">x</p>'
  )
  const single = `<p style='font-family:"A;B"; color:red'>x</p>`
  assert.equal(
    applied(single, [change(0, { styles: [style('color', 'blue')] })]).body,
    `<p style='font-family:"A;B"; color: blue'>x</p>`
  )
})
test('texts beside other tags, tags that were never closed and things that go', () => {
  const p = numberOf(page, /<p MARK/)
  const second = applied(page, [change(p, { texts: [{ part: 1, from: 'c', to: 'd' }] })])
  assert.equal(second.body, page.replace('<br>c</p>', '<br>d</p>'))
  const li = numberOf(page, /<li MARK>/)
  assert.equal(applied(page, [change(li, { gone: true })]).body, page.replace('<li>one', ''))
  const h1 = numberOf(page, /<h1 MARK/)
  assert.equal(
    applied(page, [change(h1, { gone: true })]).body,
    page.replace('  <h1  id=top>Hello &copy; 2024\n     World</h1>\n', '')
  )
  const td = numberOf(page, /<td MARK/)
  assert.equal(
    applied(page, [change(td, { texts: [{ part: 0, from: 'cell', to: 'x' }] })]).body,
    page.replace('cell', 'x')
  )
})
test('a picture is exchanged together with its other sizes', () => {
  const img = numberOf(page, /<img MARK/)
  const { body } = applied(page, [change(img, { picture: { from: 'a.png', to: 'img/ね こ"&.png' } })])
  assert.match(body, /<img src="img\/%E3%81%AD%20%E3%81%93%22&amp;\.png" alt="">/)
})
test('nothing is written where the file does not say what the page shows', () => {
  const h1 = numberOf(page, /<h1 MARK/)
  const wrong = applied(page, [
    change(h1, { texts: [{ part: 0, from: 'made by a script', to: 'x' }] }),
    change(9999, { styles: [style('color', 'red')] }),
    change(h1, { styles: [style('color', 'red" onclick="x')] }),
    { ...change(0, { gone: true }), mark: undefined }
  ])
  assert.deepEqual(wrong, { body: page, missed: 4 })
  // The browser copies the number of a tag that became two elements, so that neither can be changed.
  assert.match(marked('<b><p>a</b>b</p>'), /<p data-shikaki-mark="1">/)
  assert.equal(empty('<div id="root"></div>'), false)
  assert.equal(empty('<!doctype html><body><script>1</script>'), true)
})
test('space that counts is written as it is', () => {
  const pre = '<pre>  a &amp; b\n  c</pre>'
  assert.equal(
    applied(pre, [
      change(0, { texts: [{ part: 0, from: '  a & b\n  c', to: '  a & b\n    c', whole: true }] })
    ]).body,
    '<pre>  a &amp; b\n    c</pre>'
  )
})
test('a request says what was and what should be, once for elements that share it', () => {
  const words = { head: 'Head', size: 'at', text: 'Text', picture: 'Picture', place: 'Move', gone: 'Remove' }
  const both = [
    style('padding-top', '8px'),
    style('padding-right', '8px'),
    style('padding-bottom', '8px'),
    style('padding-left', '8px')
  ].map((x) => ({ ...x, from: '4px' }))
  const edits = [
    { ...change(1, { styles: both }), name: 'a.one', words: 'One' },
    { ...change(2, { styles: both }), name: 'a.two', words: 'Two' },
    {
      ...change(3, {
        texts: [{ part: 0, from: ' Old\n text', to: 'New' }],
        styles: [style('translate', '-4px 8px')]
      }),
      name: 'h1'
    },
    { ...change(4, { gone: true }), name: 'hr' }
  ]
  assert.deepEqual(linesOf(edits[0]), [{ name: 'padding', from: '4px', to: '8px' }])
  assert.equal(
    requestFor(
      edits,
      { url: 'http://localhost:3000/a?token=1#x', width: 1280, height: 800 },
      ' bigger ',
      words
    ),
    `Head

http://localhost:3000/a (at 1280 × 800)

\`a.one\` “One”
\`a.two\` “Two”
- padding: 4px → 8px

\`h1\`
- Text: “Old text” → “New”
- Move: x -4px, y +8px

\`hr\`
- Remove

bigger`
  )
  assert.equal(plainPlace('https://example.com/c?d#e'), 'https://example.com/c')
  assert.equal(masked('password: hunter2 ok'), 'password: •••• ok')
})
test('numbers and colors are read the way people write them', () => {
  assert.equal(hexOf('rgb(255, 0, 10)'), '#ff000a')
  assert.equal(hexOf('rgba(0, 0, 0, 0)'), 'transparent')
  assert.equal(hexOf('rgb(0 0 0 / 50%)'), '#00000080')
  assert.equal(hexOf('oklch(1 0 0)'), 'oklch(1 0 0)')
  assert.equal(solid('#abc'), '#aabbcc')
  assert.equal(typedColor('fa0'), '#fa0')
  assert.equal(typedColor('red'), 'red')
  assert.equal(amount('12.5px'), 12.5)
  assert.equal(amount('normal'), undefined)
  assert.equal(typedAmount('+4', 12, 'px'), '16px')
  assert.equal(typedAmount('*1.5', 12, 'px'), '18px')
  assert.equal(typedAmount('1,5em', 12, 'px'), '1.5em')
  assert.equal(typedAmount('Auto', 12, 'px'), 'auto')
  assert.equal(typedAmount('x', 12, 'px'), undefined)
})
test('a box stops where it lines up with another one', () => {
  const met = snap({ x: 103, y: 50, width: 40, height: 20 }, [{ x: 100, y: 0, width: 200, height: 20 }], 5)
  assert.equal(met.dx, -3)
  assert.equal(met.dy, 0)
  assert.deepEqual(met.guides, [{ axis: 'x', at: 100, from: 0, to: 70 }])
  assert.equal(snap({ x: 0, y: 0, width: 1, height: 1 }, [], 5).guides.length, 0)
})
