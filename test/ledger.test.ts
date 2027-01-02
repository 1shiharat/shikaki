const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { buildSync } = require('esbuild') as typeof import('esbuild')
const load = (entry: string) => {
  const { outputFiles } = buildSync({ entryPoints: [entry], format: 'cjs', bundle: true, write: false })
  const m = { exports: {} }
  new Function('module', 'exports', outputFiles[0].text)(m, m.exports)
  return m.exports
}
const { ledger } = load('core/looks/marks.ts') as typeof import('../core/looks/marks')
const paints = load('core/looks/paints.ts') as typeof import('../core/looks/paints')
const color = load('core/looks/color.ts') as typeof import('../core/looks/color')

const any = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]
/** The way a browser says a color that was written in another one. */
const answered = (image: string) =>
  image.replace(/#[0-9a-f]{6}|rgba\([^)]*\)/g, (x) => {
    const { r, g, b, a } = color.readColor(x)!
    return a < 1 ? `rgba(${r}, ${g}, ${b}, ${a})` : `rgb(${r}, ${g}, ${b})`
  })

test('a point of a gradient stays the one it was, wherever it goes', () => {
  for (let round = 0; round < 400; round++) {
    const book = ledger()
    /** What is true: every point with a name nobody else knows. */
    type Point = { mark: number; it: { color: string; at: number } }
    const point = (): Point['it'] => ({
      color: color.cssColor({
        r: any([0, 255]),
        g: any([0, 128]),
        b: any([0, 9]),
        a: any([1, 1, 0.5, 0.25])
      }),
      at: any([0, 10, 33.3, 40, 65, 100])
    })
    const write = (stops: Point['it'][]) =>
      answered(paints.writeGradient({ kind: 'linear', angle: 90, round: '', repeat: false, stops }))
    const sorted = (list: Point[]) => list.toSorted((a, b) => a.it.at - b.it.at)
    const see = (image: string) => {
      const { stops } = paints.readGradient(image)!
      const marks = book.see(stops.map(paints.sayStop))
      return stops.map((it, i) => ({ mark: marks[i], it }))
    }
    const first = write([point(), point()].toSorted((a, b) => a.at - b.at))
    let now: Point[] = see(first)
    const past: { image: string; marks: number[] }[] = [{ image: first, marks: now.map((x) => x.mark) }]
    for (let i = 0; i < 40; i++) {
      const one = any(now)
      const kind = Math.random()
      if (kind < 0.15) now = [...now, { mark: book.fresh(), it: point() }]
      else if (kind < 0.25 && now.length > 2) now = now.filter((x) => x !== one)
      else if (kind < 0.9)
        now = now.map((x) =>
          x === one
            ? { ...x, it: { ...x.it, ...(kind < 0.7 ? { at: point().at } : { color: point().color }) } }
            : x
        )
      now = sorted(now)
      book.put(
        now.map((x) => paints.sayStop(x.it)),
        now.map((x) => x.mark)
      )
      const image = write(now.map((x) => x.it))
      const seen = see(image)
      assert.deepEqual(
        seen.map((x) => x.mark),
        now.map((x) => x.mark),
        image
      )
      // An answer to something earlier can still come in between.
      if (Math.random() < 0.3) see(any(past).image)
      past.push({ image, marks: now.map((x) => x.mark) })
      now = see(image)
    }
  }
})
test('taken back, each thing is itself again, and a list that was changed elsewhere keeps what it can', () => {
  const book = ledger()
  const [a, b] = book.see(['a', 'b'])
  const c = book.fresh()
  book.put(['b', 'c', 'a'], [b, c, a])
  assert.deepEqual(book.see(['a', 'b']), [a, b])
  assert.deepEqual(book.see(['b', 'c', 'a']), [b, c, a])
  assert.deepEqual(book.see(['b', 'x', 'a']), [b, c, a], 'one that only changed is the same')
  const more = book.see(['b', 'x', 'y', 'a'])
  assert.deepEqual([more[0], more[1], more[3]], [b, c, a])
  assert.equal(new Set(more).size, 4)
})
test('what is hidden stays, however a browser says the rest', () => {
  for (let i = 0; i < 2000; i++) {
    const list = Array.from({ length: 1 + Math.floor(Math.random() * 4) }, () => ({
      ...paints.usualShadow,
      x: any([-3, 0, 2.5]),
      color: any(['#ff0000', 'rgba(0, 0, 0, 0.25)', '#123456']),
      inner: any([true, false]),
      ...(Math.random() < 0.4 && { off: true })
    }))
    const back = paints.readShadows(answered(paints.writeShadows(list)), JSON.stringify(list))!
    assert.deepEqual(back.map(paints.sayShadow), list.map(paints.sayShadow))
    assert.deepEqual(
      back.map((x) => !!x.off),
      list.map((x) => !!x.off)
    )
    const layers = list.map((x) => ({
      image: paints.writeGradient({
        kind: any(['linear', 'radial', 'conic'] as const),
        angle: 180,
        round: '',
        repeat: false,
        stops: [
          { color: x.color, at: 0 },
          { color: '#ffffff', at: 100 }
        ]
      }),
      size: 'auto',
      position: '0% 0%',
      repeat: 'repeat',
      ...(x.off && { off: true })
    }))
    const shown = paints.writeLayers(layers)
    const again = paints.readLayers(
      { ...shown, 'background-image': answered(shown['background-image']) },
      JSON.stringify(layers)
    )
    assert.equal(again.length, layers.length)
  }
})
