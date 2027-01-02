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
const { amount, hexOf, parts } = load('core/looks/values.ts') as typeof import('../core/looks/values')
const color = load('core/looks/color.ts') as typeof import('../core/looks/color')
const { worthOf } = load('core/looks/units.ts') as typeof import('../core/looks/units')
const { finest, held, typedNumber, within, shared } = load(
  'core/looks/number.ts'
) as typeof import('../core/looks/number')
const paints = load('core/looks/paints.ts') as typeof import('../core/looks/paints')
const size = load('core/looks/size.ts') as typeof import('../core/looks/size')
const flow = load('core/looks/flow.ts') as typeof import('../core/looks/flow')
const stand = load('core/looks/stand.ts') as typeof import('../core/looks/stand')
type Picked = import('../core/looks/edits').Picked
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
test('names in quotes and broken lines find their way into a file', () => {
  const one = '<p style="margin: 1px">a b</p>'
  const family = style('font-family', '"Yu Gothic", serif')
  assert.equal(
    applied(one, [change(0, { styles: [family], texts: [{ part: 0, from: 'a b', to: 'a\nb <i>' }] })]).body,
    `<p style="margin: 1px; font-family: 'Yu Gothic', serif">a<br>b &lt;i></p>`
  )
  assert.equal(
    applied(`<p style='margin: 1px'>a</p>`, [change(0, { styles: [family] })]).body,
    `<p style='margin: 1px; font-family: "Yu Gothic", serif'>a</p>`
  )
  const both = style('font-family', `"a' onclick='x"`)
  // Both kinds of quotes in a name are signs of the attribute, and never end it.
  assert.equal(
    applied(one, [change(0, { styles: [both] })]).body,
    `<p style="margin: 1px; font-family: &quot;a' onclick='x&quot;">a b</p>`
  )
  assert.equal(
    applied(one, [change(0, { styles: [style('background-image', 'url("pictures/b.png")')] })]).body,
    `<p style="margin: 1px; background-image: url('pictures/b.png')">a b</p>`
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
  const { body, missed } = applied(page, [
    change(h1, { texts: [{ part: 0, from: 'made by a script', to: 'x' }] }),
    change(9999, { styles: [style('color', 'red')] }),
    change(h1, { styles: [style('color', 'red" onclick="x')] }),
    { ...change(0, { gone: true }), mark: undefined }
  ])
  assert.deepEqual({ body, missed }, { body: page, missed: 4 })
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
  const words = {
    head: 'Head',
    size: 'at',
    text: 'Text',
    picture: 'Picture',
    place: 'Move',
    scale: 'Times {n} at {at}',
    gone: 'Remove'
  }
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
  assert.deepEqual(
    linesOf(edits[0]).map(({ name, from, to }) => ({ name, from, to })),
    [{ name: 'padding', from: '4px', to: '8px' }]
  )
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
const inPixels = { '%': 4, rem: 16, em: 20, px: 1 } as { [unit: string]: number }
test('numbers are read the way people write them', () => {
  const read = (text: string, now?: number, units = ['px'], plain = 'px') =>
    typedNumber(text, {
      now: now === undefined ? undefined : { n: now, unit: plain },
      units,
      plain,
      worth: (x) => inPixels[x]
    })
  const all = ['px', '%', 'rem', 'em']
  assert.deepEqual(read('24'), { n: 24, unit: 'px' })
  assert.deepEqual(read('24px'), { n: 24, unit: 'px' })
  assert.deepEqual(read('１２＋４'), { n: 16, unit: 'px' })
  assert.equal(read('(8 + 2) * 3')?.n, 30)
  assert.equal(read('10 - 2 * 3')?.n, 4)
  assert.equal(read('-4')?.n, -4)
  assert.equal(read('1,5')?.n, 1.5)
  assert.equal(read('+4', 12)?.n, 16)
  assert.equal(read('*1.5', 12)?.n, 18)
  assert.deepEqual(read('50%', 1, ['%'], '%'), { n: 50, unit: '%' })
  assert.deepEqual(read('1.5×', 1, ['x', '倍'], 'x'), { n: 1.5, unit: 'x' })
  assert.deepEqual(read('2倍', 1, ['x', '倍'], 'x'), { n: 2, unit: '倍' })
  for (const bad of ['', 'x', '4/0', '4 5', '3em', '(4', '*2', '+', '2px*3px', '4/2px'])
    assert.equal(read(bad), undefined, bad)
  // Of 400 pixels: what is written in different units comes out in the one that is there.
  assert.deepEqual(read('100%-40px', 200, all), { n: 360, unit: 'px' })
  assert.deepEqual(read('100%-40px', 50, all, '%'), { n: 90, unit: '%' })
  assert.deepEqual(read('+1rem', 16, all), { n: 32, unit: 'px' })
  assert.deepEqual(read('+10%', 200, all), { n: 220, unit: 'px' })
  assert.deepEqual(read('+10', 50, all, '%'), { n: 60, unit: '%' })
  assert.deepEqual(read('+10%', 50, all, '%'), { n: 55, unit: '%' })
  assert.deepEqual(read('*50%', 200, all), { n: 100, unit: 'px' })
  assert.deepEqual(read('2rem', 200, all), { n: 2, unit: 'rem' })
  assert.deepEqual(read('2rem*2', 200, all), { n: 4, unit: 'rem' })
  assert.deepEqual(read('100%/4', 200, all), { n: 25, unit: '%' })
  // Where nobody knows how large a unit is, there is no answer. By itself it needs none.
  const lost = (text: string) =>
    typedNumber(text, {
      now: { n: 200, unit: 'px' },
      units: all,
      plain: 'px',
      worth: (x) => (x === '%' ? undefined : inPixels[x])
    })
  assert.equal(lost('100%-40px'), undefined)
  assert.deepEqual(lost('80%'), { n: 80, unit: '%' })
  assert.deepEqual(lost('+10%'), { n: 220, unit: 'px' })
})
test('whatever is worked out in units comes out as long as it would in pixels', () => {
  const units = Object.keys(inPixels)
  const any = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]
  for (let i = 0; i < 20_000; i++) {
    const now = { n: 1 + Math.floor(Math.random() * 500), unit: any(units) }
    const terms = Array.from({ length: 1 + Math.floor(Math.random() * 4) }, () => ({
      n: Math.floor(Math.random() * 900) / any([1, 10]),
      unit: any([...units, '']),
      sign: any(['+', '-'])
    }))
    const from = Math.random() < 0.5
    if (from) Object.assign(terms[0], { sign: '+', unit: terms[0].unit === '%' ? 'px' : terms[0].unit })
    else terms[0].sign = ''
    const text = terms.map((x) => x.sign + x.n + x.unit).join(any(['', ' ']))
    const found = typedNumber(text, { now, units, plain: now.unit, worth: (x) => inPixels[x] })!
    const meant = terms.reduce(
      (sum, x) => sum + (x.sign === '-' ? -1 : 1) * x.n * inPixels[x.unit || now.unit],
      from ? now.n * inPixels[now.unit] : 0
    )
    assert.ok(Math.abs(found.n * inPixels[found.unit] - meant) < 1e-6, `${JSON.stringify(now)} ${text}`)
    const used = new Set([...(from ? [now.unit] : []), ...terms.map((x) => x.unit || now.unit)])
    assert.equal(found.unit, used.size === 1 ? [...used][0] : now.unit, text)
  }
})
test('fine units keep fine numbers, and a range is meant in pixels', () => {
  assert.equal(finest('px'), 100)
  for (const x of ['rem', 'em', 'x']) assert.equal(finest(x), 10000)
  for (const n of [0.125, 0.025, 1.125])
    assert.deepEqual(held({ n, unit: 'rem' }, [0, 999], 16), { n, unit: 'rem' })
  assert.deepEqual(held({ n: 1.238, unit: 'px' }, [0, 999]), { n: 1.24, unit: 'px' })
  assert.deepEqual(held({ n: 150, unit: '%' }, [0.01, 100], 0.01), { n: 150, unit: '%' })
  assert.deepEqual(held({ n: 0.5, unit: 'rem' }, [1, 1024], 16), { n: 0.5, unit: 'rem' })
  assert.deepEqual(held({ n: 999, unit: 'rem' }, [1, 1024], 16), { n: 64, unit: 'rem' })
  assert.equal(within(400, [0, 360]), 360)
  assert.equal(within(-0.001, [-5, 5]), 0)
  assert.equal(shared([4, 4]), 4)
  assert.equal(shared([4, 5]), undefined)
  assert.equal(amount('12.5px'), 12.5)
  assert.equal(amount('normal'), undefined)
  assert.deepEqual(parts('rgb(1, 2, 3), "a, b" c', ','), ['rgb(1, 2, 3)', '"a, b" c'])
})
test('colors are read, mixed and written', () => {
  assert.equal(hexOf('rgb(255, 0, 10)'), '#ff000a')
  assert.equal(hexOf('rgba(0, 0, 0, 0)'), 'transparent')
  assert.equal(hexOf('rgb(0 0 0 / 50%)'), '#00000080')
  assert.equal(hexOf('color(srgb 1 0 0 / 0.5)'), '#ff000080')
  assert.equal(hexOf('oklch(1 0 0)'), 'oklch(1 0 0)')
  assert.equal(color.typedColor('ｆａ０'), '#fa0')
  assert.equal(color.typedColor('red'), 'red')
  const green = color.readColor('#2f6f5b')!
  const shade = color.shadeOf(green)
  assert.equal(color.writeColor(color.colorOf(shade)), '#2f6f5b')
  for (const form of ['RGB', 'HSL', 'HSB'] as const) {
    const back = color.fromParts(color.partsOf(green, shade, form), form, 1)
    for (const x of ['r', 'g', 'b'] as const) assert.ok(Math.abs(back[x] - green[x]) < 3, form + x)
  }
  // Grey keeps the hue the hand had chosen.
  assert.equal(color.shadeOf({ r: 90, g: 90, b: 90, a: 1 }, { h: 210, s: 1, v: 1 }).h, 210)
  assert.equal(color.cssColor({ r: 1, g: 2, b: 3, a: 0.14 }), 'rgba(1, 2, 3, 0.14)')
  assert.equal(color.cssColor({ r: 255, g: 255, b: 255, a: 1 }), '#ffffff')
})
test('any color comes back from every form it is written in', () => {
  const whole = (most: number) => Math.floor(Math.random() * (most + 1))
  for (let i = 0; i < 20_000; i++) {
    const one = { r: whole(255), g: whole(255), b: whole(255), a: whole(100) / 100 }
    assert.deepEqual(color.readColor(color.cssColor(one)), one)
    const digits = color.readColor(color.writeColor(one))!
    assert.ok(Math.abs(digits.a - one.a) <= 0.002 && digits.r === one.r && digits.b === one.b)
    const shade = color.shadeOf(one)
    const back = color.colorOf(shade, one.a)
    for (const x of ['r', 'g', 'b'] as const) assert.ok(Math.abs(back[x] - one[x]) < 1e-6)
    // Each form has whole numbers only, so that a little is lost, and never more than that.
    for (const form of ['RGB', 'HSL', 'HSB'] as const) {
      const near = color.fromParts(color.partsOf(one, shade, form), form, one.a)
      for (const x of ['r', 'g', 'b'] as const)
        assert.ok(Math.abs(near[x] - one[x]) < 5, `${form} ${color.cssColor(one)}`)
    }
  }
})
test('gradients, layers and effects are taken apart and put together', () => {
  const image = 'linear-gradient(135deg, rgb(47, 111, 91), rgb(1, 2, 3) 30%, rgb(154, 200, 168))'
  const gradient = paints.readGradient(image)!
  assert.deepEqual(
    [gradient.kind, gradient.angle, gradient.stops.map((x) => x.at)],
    ['linear', 135, [0, 30, 100]]
  )
  assert.equal(
    paints.writeGradient({ ...gradient, kind: 'radial' }),
    'radial-gradient(rgb(47, 111, 91) 0%, rgb(1, 2, 3) 30%, rgb(154, 200, 168) 100%)'
  )
  assert.equal(paints.readGradient('linear-gradient(red 10px, blue)'), undefined)
  const values = { 'background-image': `url(#0), ${image}`, 'background-size': 'cover, auto' }
  const layers = paints.readLayers(values)
  assert.deepEqual(
    layers.map((x) => x.size),
    ['cover', 'auto']
  )
  const hidden = layers.map((x, i) => ({ ...x, off: i === 1 }))
  const shown = paints.writeLayers(hidden)
  assert.equal(shown['background-image'], 'url(#0)')
  assert.equal(paints.readLayers(shown, JSON.stringify(hidden)).length, 2, 'the hidden one is remembered')
  assert.equal(
    paints.readLayers(values, JSON.stringify(hidden))[1].off,
    undefined,
    'but not for something else'
  )
  const two = 'rgba(0, 0, 0, 0.14) 0px 6px 16px -2px, rgb(1, 2, 3) 1px 1px 0px 0px inset'
  const shadows = paints.readShadows(two)!
  assert.deepEqual(shadows[1], { x: 1, y: 1, blur: 0, spread: 0, color: 'rgb(1, 2, 3)', inner: true })
  assert.equal(paints.writeShadows(shadows), two)
  assert.equal(paints.writeShadows([]), 'none')
  assert.deepEqual(paints.readBlur('brightness(0.5) blur(4px)'), { blur: 4, rest: ['brightness(0.5)'] })
  assert.equal(paints.writeBlur(8, ['brightness(0.5)']), 'blur(8px) brightness(0.5)')
})
const picked = (values: Picked['values'], more: Partial<Picked> = {}): Picked => ({
  id: 1,
  name: 'x',
  words: '',
  up: true,
  down: true,
  text: true,
  replaced: false,
  values: {
    display: 'block',
    width: 'auto',
    height: 'auto',
    'flex-grow': '0',
    'flex-basis': 'auto',
    ...values
  },
  was: {},
  kept: {},
  box: { width: 200, height: 40 },
  less: { width: 0, height: 0 },
  loose: false,
  parent: {
    display: 'block',
    direction: 'row',
    align: 'normal',
    justify: 'normal',
    font: 16,
    width: 600,
    height: 300
  },
  block: { width: 600, height: 0 },
  inner: { width: 200, height: 40 },
  flow: 'row',
  children: 2,
  ...more
})
const around = (display: string, direction = 'row', align = 'normal') => ({
  parent: { display, direction, align, justify: 'normal', font: 16, width: 600, height: 300 }
})
test('a size is fixed, hugs or fills in the way its room understands', () => {
  const { sizingOf, resized, lengthOf, bounded } = size
  assert.equal(sizingOf(picked({}), 'width'), 'fill')
  assert.equal(sizingOf(picked({}), 'height'), 'hug')
  assert.equal(sizingOf(picked({ width: '320px' }), 'width'), 'fixed')
  assert.equal(sizingOf(picked({ width: 'fit-content' }), 'width'), 'hug')
  assert.equal(sizingOf(picked({ 'flex-grow': '1' }, around('flex')), 'width'), 'fill')
  assert.equal(sizingOf(picked({}, around('flex')), 'height'), 'fill', 'a row stretches what stands in it')
  assert.equal(sizingOf(picked({}, around('flex', 'row', 'center')), 'height'), 'hug')
  assert.equal(sizingOf(picked({}, { replaced: true }), 'width'), 'hug')
  assert.equal(sizingOf(picked({}, { loose: true }), 'width'), 'hug')
  assert.deepEqual(resized(picked({}), 'width', 'hug'), { width: 'fit-content' })
  assert.deepEqual(resized(picked({}), 'height', 'fill'), { height: '100%' })
  assert.deepEqual(resized(picked({}, around('flex')), 'width', 'fill'), {
    width: 'auto',
    'flex-grow': '1',
    'flex-basis': '0%'
  })
  assert.deepEqual(resized(picked({}, around('flex')), 'height', 'fill'), {
    height: 'auto',
    'align-self': 'stretch'
  })
  assert.deepEqual(resized(picked({}, around('grid')), 'width', 'fill'), {
    width: 'auto',
    'justify-self': 'stretch'
  })
  // In a row that hands out what is left a width counts only without that.
  assert.deepEqual(lengthOf(picked({ 'flex-grow': '1' }, around('flex')), 'width', 300, 'px'), {
    width: '300px',
    'flex-grow': '0',
    'flex-basis': 'auto'
  })
  const padded = picked({}, { less: { width: 24, height: 0 } })
  assert.deepEqual(lengthOf(padded, 'width', 200, 'px'), { width: '176px' })
  assert.deepEqual(lengthOf(padded, 'width', 50, '%'), { width: '50%' })
  // Another unit is only another way to say it: edges and padding stay outside of it.
  assert.deepEqual(size.measuredIn(padded, 'width', '%', 4), { width: '44%' })
  assert.deepEqual(size.measuredIn(padded, 'width', 'rem', 16), { width: '11rem' })
  assert.deepEqual(size.measuredIn(padded, 'width', 'px', 1), { width: '176px' })
  assert.equal(size.measuredIn(padded, 'height', '%', undefined), undefined)
  assert.equal(bounded(picked({ width: '900px', 'max-width': '200px' }), 'width'), 'limit')
  assert.equal(bounded(picked({ width: '900px', 'max-width': 'none' }), 'width'), 'room')
  assert.equal(bounded(picked({ width: '200px' }), 'width'), undefined)
})
test('a length is as large in every unit as it was in pixels', () => {
  const view = { width: 1280, height: 800, rem: 18 }
  const some = (most: number) => Math.round(Math.random() * most * 100) / 100
  for (let i = 0; i < 5000; i++) {
    const x = picked(
      { 'font-size': 8 + some(40) + 'px' },
      {
        box: { width: 100 + some(900), height: 100 + some(400) },
        less: { width: some(60), height: some(60) },
        block: { width: 200 + some(900), height: 200 + some(500) }
      }
    )
    for (const axis of ['width', 'height'] as const)
      for (const unit of ['px', '%', 'vw', 'vh', 'rem', 'em']) {
        const worth = worthOf(x, axis, unit, view)!
        const written = size.measuredIn(x, axis, unit, worth)![axis]!
        assert.ok(
          Math.abs(parseFloat(written) * worth + x.less[axis] - x.box[axis]) < 0.02,
          `${unit} ${written}`
        )
      }
  }
  const one = picked(
    { 'font-size': '20px' },
    { block: { width: 400, height: 0 }, inner: { width: 300, height: 90 } }
  )
  assert.equal(worthOf(one, 'width', '%', view), 4)
  assert.equal(worthOf(one, 'max-height', '%', view), undefined, 'a share of nothing certain')
  assert.equal(worthOf(one, 'padding-top', '%', view), 4, 'padding is a share of the width on every side')
  assert.equal(worthOf(one, 'column-gap', '%', view), 3)
  assert.equal(worthOf(one, 'line-height', 'x', view), 20)
  assert.equal(worthOf(one, 'letter-spacing', 'em', view), 20)
  assert.equal(worthOf(one, 'font-size', 'em', view), 16, 'of what it stands in')
  assert.equal(worthOf(one, 'border-top-left-radius', '%', view), 2)
})
test('things keep their places when they are put below each other', () => {
  const row = picked({
    display: 'flex',
    'flex-direction': 'row',
    'justify-content': 'flex-end',
    'align-items': 'center',
    'row-gap': 'normal',
    'column-gap': '20px'
  })
  assert.deepEqual(flow.spotIn(row), { x: 'end', y: 'center' })
  const next = flow.directed(row, 'column')
  assert.deepEqual(next, {
    'flex-direction': 'column',
    'row-gap': '20px',
    'column-gap': 'normal',
    'justify-content': 'center',
    'align-items': 'flex-end'
  })
  assert.deepEqual(flow.spotIn(picked({ ...row.values, ...next })), { x: 'end', y: 'center' })
  assert.deepEqual(flow.arranged(picked({}, { flow: 'column' })), {
    display: 'flex',
    'flex-direction': 'column'
  })
  const turned = picked({ ...row.values, 'flex-direction': 'row-reverse' })
  assert.deepEqual(flow.spotIn(turned), { x: 'start', y: 'center' })
})
test('the panel stays over its page, on either side and in little room', () => {
  const page = { width: 1200, height: 820 }
  const at = { width: 280, height: 600 }
  assert.deepEqual(stand.panelAt(page, { ...at, side: 'right' }), { ...at, x: 910, y: 10 })
  assert.deepEqual(stand.panelAt(page, { ...at, side: 'left' }), { ...at, x: 10, y: 10 })
  assert.equal(stand.panelAt(page, { ...at, side: 'right', moved: { x: 500, y: -90 } }).x, 920)
  const narrow = { width: 480, height: 820 }
  assert.equal(stand.shapeOf(narrow).sheet, true)
  assert.equal(stand.panelAt(narrow, { ...at, height: 400, side: 'right' }).width, 464)
  assert.equal(stand.popAt(page, { x: 910, y: 10, ...at }, { width: 240, height: 360 }, 500).x, 662)
  assert.equal(stand.popAt(page, { x: 10, y: 10, ...at }, { width: 240, height: 360 }, 700).y, 452)
  assert.deepEqual(stand.shaded({ x: 4, y: 4, width: 100, height: 100 }, page), {
    x: 0,
    y: 0,
    width: 116,
    height: 116
  })
})
test('a request names what grew, what is a picture and where a line was broken', () => {
  const words = {
    head: 'Head',
    size: 'at',
    text: 'Text',
    picture: 'Picture',
    place: 'Move',
    scale: 'Times {n} at {at}',
    gone: 'Remove'
  }
  const sides = (['top', 'right', 'bottom', 'left'] as const).map((x) => ({
    ...style(`border-${x}-width`, '2px'),
    from: '0px'
  }))
  const text = requestFor(
    [
      change(1, {
        styles: [
          style('scale', '1.5'),
          style('transform-origin', '0% 0%'),
          ...sides,
          { ...style('background-image', 'url("https://a.example/b.png?token=abc")'), from: 'none' }
        ],
        texts: [{ part: 0, from: 'One two', to: 'One\ntwo' }]
      })
    ],
    { url: 'https://example.com/', width: 100, height: 100 },
    '',
    words
  )
  for (const line of [
    '- Times 1.5 at 0% 0%',
    '- border-width: 0px → 2px',
    '- background-image: none → url("https://a.example/b.png")',
    '- Text: “One two” → “One ⏎ two”'
  ])
    assert.ok(text.includes(line), line + '\n' + text)
  assert.ok(!text.includes('transform-origin'))
  assert.deepEqual(linesOf(change(1, { styles: [style('transform-origin', '0% 0%')] })), [])
})
test('a box stops where it lines up with another one', () => {
  const met = snap({ x: 103, y: 50, width: 40, height: 20 }, [{ x: 100, y: 0, width: 200, height: 20 }], 5)
  assert.equal(met.dx, -3)
  assert.equal(met.dy, 0)
  assert.deepEqual(met.guides, [{ axis: 'x', at: 100, from: 0, to: 70 }])
  assert.equal(snap({ x: 0, y: 0, width: 1, height: 1 }, [], 5).guides.length, 0)
})
