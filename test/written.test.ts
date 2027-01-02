const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { buildSync } = require('esbuild') as typeof import('esbuild')
const { parseFragment } = require('parse5') as typeof import('parse5')
type Edit = import('../core/looks/edits').Edit
type Style = Edit['styles'][number]
const { outputFiles } = buildSync({
  entryPoints: ['renderer/looks/source.ts'],
  format: 'cjs',
  bundle: true,
  write: false
})
const m = { exports: {} }
new Function('module', 'exports', outputFiles[0].text)(m, m.exports)
const { applied } = m.exports as typeof import('../renderer/looks/source')

const page = 'shikaki-paper://paper-1/site/index.html'
/** What was worked out for it before and now, with its pictures by their numbers. */
const style = (key: Style['key'], css: string, was = '', strong = false): Style => ({
  key,
  from: '',
  to: 'never this',
  css,
  was,
  strong
})
const write = (source: string, styles: Style[], images: [number, string][] = []) =>
  applied(
    source,
    [
      {
        id: 1,
        name: 'p',
        words: '',
        mark: 0,
        at: { x: 0, y: 0, width: 1, height: 1 },
        styles,
        texts: []
      }
    ],
    { images: new Map(images), page }
  )
const styleOf = (source: string) => {
  const [el] = parseFragment(source).childNodes as import('parse5').DefaultTreeAdapterTypes.Element[]
  return el.attrs.find((x) => x.name === 'style')?.value
}

test('a picture that is part of the file is never cut short', () => {
  const data = `data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' width='8'/>`
  const long = 'data:image/png;base64,' + 'QUJD'.repeat(60000)
  const fade = 'linear-gradient(180deg, #ff0000 0%, #0000ff 100%)'
  const add = [style('background-image', `${fade}, url(#4)`, 'url(#4)')]
  // The address is still there the way it was written, with its quotes.
  const own = `<p style="color: red; background-image:url('${long}')">x</p>`
  assert.equal(
    write(own, add, [[4, long]]).body,
    `<p style="color: red; background-image: ${fade}, url('${long}')">x</p>`
  )
  // Only a rule of the page names it, and its signs are at odds with the attribute.
  const { body, missed } = write('<p>x</p>', add, [[4, data]])
  assert.equal(missed, 0)
  assert.equal(styleOf(body), `background-image: ${fade}, url("${data}")`)
  // Without its address nothing is written.
  assert.deepEqual(write('<p>x</p>', add), { ...write('<p>x</p>', []), missed: 1 })
})
test('what was not touched in a list stays letter by letter', () => {
  const images = 'url( ./a.png?v=2#x ), linear-gradient(red , blue)'
  const was = 'url(#0), linear-gradient(rgb(255, 0, 0), rgb(0, 0, 255))'
  const own = `<p style="background-image:${images}">x</p>`
  assert.equal(
    write(
      own,
      [style('background-image', `conic-gradient(#112233, #445566), ${was}`, was)],
      [[0, 'a.png?v=2#x']]
    ).body,
    `<p style="background-image: conic-gradient(#112233, #445566), ${images}">x</p>`
  )
  // From the short form too, as far as a picture goes.
  assert.equal(
    write(
      '<p style="background: url(./a.png?v=2#x) no-repeat">x</p>',
      [style('background-image', 'linear-gradient(#112233, #445566), url(#0)', 'url(#0)')],
      [[0, 'a.png?v=2#x']]
    ).body,
    '<p style="background: url(./a.png?v=2#x) no-repeat; background-image: linear-gradient(#112233, #445566), url(./a.png?v=2#x)">x</p>'
  )
  assert.equal(
    write('<p style="box-shadow: 0 0 var(--far) red, 0 1px 2px blue">x</p>', [
      style(
        'box-shadow',
        'rgb(255, 0, 0) 0px 0px 9px 0px, #00ff00 0px 1px 2px 0px',
        'rgb(255, 0, 0) 0px 0px 9px 0px, rgb(0, 0, 255) 0px 1px 2px 0px'
      )
    ]).body,
    '<p style="box-shadow: 0 0 var(--far) red, #00ff00 0px 1px 2px 0px">x</p>'
  )
  // A length that follows the letters is another one once these change, and so is a value of its own.
  const both = [
    style('font-size', '30px', '10px'),
    style('line-height', '15px', '15px'),
    style('box-shadow', 'rgb(0, 0, 0) 0px 0px 10px 0px, #00ff00 0px 1px', 'rgb(0, 0, 0) 0px 0px 10px 0px')
  ]
  assert.equal(
    write('<p style="line-height: 1.5; box-shadow: 0 0 1em black">x</p>', both).body,
    '<p style="line-height: 15px; box-shadow: rgb(0, 0, 0) 0px 0px 10px 0px, #00ff00 0px 1px; font-size: 30px">x</p>'
  )
  assert.equal(
    write('<p style="/* keep; me */ color : red ;  margin:1px ;">x</p>', [style('color', '#112233')]).body,
    '<p style="/* keep; me */ color: #112233 ;  margin:1px ;">x</p>'
  )
})
test('a short form that insists gives its weight to the side that is changed', () => {
  const cases: [string, Style['key'], string, boolean][] = [
    ['border-radius:8px', 'border-top-left-radius', '30px', true],
    ['border-width:8px', 'border-left-width', '3px', true],
    ['border-color:red', 'border-top-color', '#112233', true],
    ['border-style:solid', 'border-top-style', 'dashed', true],
    ['border:1px solid red', 'border-top-width', '3px', true],
    ['border-left:1px solid red', 'border-left-width', '3px', true],
    ['gap:8px', 'row-gap', '3px', true],
    ['grid-gap:8px', 'column-gap', '3px', true],
    ['padding:8px', 'padding-top', '3px', true],
    ['overflow-x:hidden', 'overflow', 'visible', true],
    ['font:12px serif', 'line-height', '30px', true],
    ['flex:1', 'flex-grow', '0', true],
    ['flex-flow:row wrap', 'flex-direction', 'column', true],
    ['place-items:center', 'align-items', 'flex-start', true],
    ['background:red', 'background-color', '#112233', true],
    ['text-decoration:underline', 'text-decoration-line', 'none', true],
    ['padding-inline:8px', 'padding-left', '3px', true],
    ['all:unset', 'color', '#112233', true],
    // These have nothing to do with each other.
    ['border:1px solid red', 'border-top-left-radius', '30px', false],
    ['border-left:1px solid red', 'border-right-width', '3px', false],
    ['flex:1', 'flex-direction', 'column', false],
    ['font:12px serif', 'letter-spacing', '1px', false]
  ]
  for (const [short, key, to, insists] of cases)
    assert.equal(
      write(`<p style="${short} !important">x</p>`, [style(key, to)]).body,
      `<p style="${short} !important; ${key}: ${to}${insists ? ' !important' : ''}">x</p>`,
      short + ' and ' + key
    )
  // What comes later in the same style would win over a change in the middle.
  assert.equal(
    write('<p style="padding-top: 1px; padding: 2px">x</p>', [style('padding-top', '9px')]).body,
    '<p style="padding: 2px; padding-top: 9px">x</p>'
  )
})
test('a value is written as a value of an attribute, and brings nothing else along', () => {
  const source = '<p style="color: red">x</p>'
  for (const name of [`"A&#39&#59 color: blue; x: &#39"`, `"A&quot; onclick=&quot;x"`, `"a' onclick='x"`]) {
    const { body, missed } = write(source, [style('font-family', name + ', serif')])
    assert.equal(missed, 0)
    const swapped = name.includes("'") ? name : name.replaceAll('"', "'")
    assert.equal(styleOf(body), `color: red; font-family: ${swapped}, serif`)
    assert.equal((parseFragment(body).childNodes[0] as { attrs?: unknown[] }).attrs?.length, 1)
  }
  const url = write(source, [style('background-image', 'url(#1)', 'none')], [[1, 'a.png?x=1&copy=2&copy']])
  assert.equal(styleOf(url.body), `color: red; background-image: url('a.png?x=1&copy=2&copy')`)
  // What could end its declaration outside of a name in quotes is not written at all.
  for (const bad of ['red; margin: 0', 'red" onclick="x', 'red}', 'red/*', 'a\nb'])
    assert.equal(write(source, [style('color', bad)]).missed, 1, bad)
  // Nor is anything written behind what never ends.
  assert.equal(write('<p style="color: red; /* open">x</p>', [style('margin-top', '1px')]).missed, 1)
})
test('whatever stands in a style, it stays as it is next to what is changed', () => {
  let seed = 7
  const any = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const of = <T>(list: T[]) => list[any(list.length)]
  const others = [
    'color:red',
    ' --x : { a; b } ',
    "font-family:'A;B', serif",
    'background:url(a;b.png)',
    'margin:1px!important',
    '/* a; b */top:0',
    'content:&quot;a;b&quot;',
    'width:calc((1px + 2px)*3)',
    'border-radius:8px !important'
  ]
  for (let i = 0; i < 4000; i++) {
    const list = Array.from({ length: any(5) }, () => of(others))
    const old = list.join(of([';', '; ', ' ;\n'])) + of(['', ';', ' ; '])
    const key = of(['padding-top', 'opacity', 'border-top-left-radius'] as const)
    const to = of(['3px', '0.5', 'calc(1px + 2px)'])
    const { body, missed } = write(`<p style="${old}">x</p>`, [style(key, to)])
    assert.equal(missed, 0, old)
    for (const x of list) assert.ok(body.includes(x.trim()), old + '\n' + body)
    const insists = key === 'border-top-left-radius' && list.some((x) => x.startsWith('border-radius'))
    assert.match(
      body,
      new RegExp(`${key}: ${to.replace(/[()+.]/g, '\\$&')}${insists ? ' !important' : ''}\\s*;?\\s*">`)
    )
  }
})
