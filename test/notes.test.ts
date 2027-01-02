const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const { buildSync } = require('esbuild') as typeof import('esbuild')
type Note = import('../core/notes/shape').Note
type Target = import('../core/notes/shape').Target
function load(file: string): unknown {
  const { outputFiles } = buildSync({
    entryPoints: [file],
    format: 'cjs',
    platform: 'node',
    bundle: true,
    external: ['electron'],
    write: false
  })
  const m = { exports: {} }
  new Function('module', 'exports', 'require', outputFiles[0].text)(m, m.exports, require)
  return m.exports
}
const shape = load('core/notes/shape.ts') as typeof import('../core/notes/shape')
const draw = load('core/notes/draw.ts') as typeof import('../core/notes/draw')
const { beside, within } = load('core/notes/place.ts') as typeof import('../core/notes/place')
const { handedText, noteText, quietUrl } = load('core/notes/text.ts') as typeof import('../core/notes/text')
const { noteCommand, noteReplies } = load('core/notes/commands.ts') as typeof import('../core/notes/commands')
const styles = load('core/notes/styles.ts') as typeof import('../core/notes/styles')
const { paint } = load('core/notes/picture.ts') as typeof import('../core/notes/picture')
const { noteAsks } = load('shared/notes.ts') as typeof import('../shared/notes')
const { noteBook } = load('main/browser/noteBook.ts') as typeof import('../main/browser/noteBook')
const { notePictures } = load('main/browser/notePictures.ts') as typeof import('../main/browser/notePictures')
const { packed } = load('main/browser/noteParcel.ts') as typeof import('../main/browser/noteParcel')

const { most } = shape
const at = { x: 10, y: 20, width: 100, height: 40 }
const button: Target = {
  kind: 'element',
  selector: '#start',
  tag: 'button',
  words: 'Start',
  html: '<button id="start">Start</button>',
  attributes: 'id="start"',
  css: 'color: red',
  at,
  seen: at
}
const area: Target = { kind: 'part', at, seen: at }
const facts = { title: 'Garden', width: 1200, height: 800, ratio: 2, x: 0, y: 0, pdf: false }
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const note = (n: number, more: Partial<Note> = {}): Note => ({
  id: id(n),
  made: n,
  url: 'http://garden.example/',
  facts,
  comment: 'Larger ' + n,
  targets: [button],
  drawn: false,
  strokes: [],
  styles: [],
  ...more
})
const words = Object.fromEntries(
  'head quoted taken count kind element part drawn several target says attributes inPage inWindow near fromNear window strokes styles picture'
    .split(' ')
    .map((x) => [x, x.toUpperCase()])
) as import('../core/notes/text').NoteWords
const written = (notes: Note[], more: Partial<Parameters<typeof noteText>[2]> = {}) =>
  noteText(notes, words, { host: 'garden.example', when: new Date(0), pictures: new Map(), ...more })

test('A note only holds what it may, and no more than that', () => {
  const draft = { comment: ' Larger ', targets: [button], drawn: false, strokes: [], styles: [] }
  assert.equal(shape.draft.parse(draft).comment, 'Larger')
  const stroke = { shape: 'free', color: '#3478f6', points: [[1, 2]] }
  for (const wrong of [
    { comment: '  ' },
    { comment: 'x'.repeat(most.comment + 1) },
    { targets: [] },
    { targets: Array(most.targets + 1).fill(area) },
    { targets: [{ ...area, at: { ...at, x: Infinity } }] },
    { targets: [{ ...button, more: 1 }] },
    { strokes: Array(most.strokes + 1).fill(stroke) },
    { strokes: [{ ...stroke, color: 'url(http://example.org/x)' }] },
    { strokes: [{ ...stroke, points: Array(most.points + 1).fill([0, 0]) }] },
    { styles: [{ name: 'color', from: '', to: 'x'.repeat(most.styleValue + 1) }] }
  ])
    assert.throws(() => shape.draft.parse({ ...draft, ...wrong }), JSON.stringify(wrong).slice(0, 80))
})
test('The layer can only ask for what is known, with pictures that are pictures', () => {
  const draft = { id: id(1), comment: 'x', targets: [area], strokes: [], styles: {}, before: {}, keep: [0] }
  const png = 'data:image/png;base64,AAAA'
  const held = (pictures: string[]) => noteAsks.hold.safeParse({ doc: 1, draft, pictures })
  assert.equal(held([png]).error, undefined)
  // What is open may still be empty, which a note may not.
  assert.ok(noteAsks.hold.safeParse({ doc: 1, draft: { ...draft, comment: '', targets: [] } }).success)
  for (const pictures of [
    ['data:text/html;base64,AAAA'],
    ['http://garden.example/x.png'],
    Array(most.pictures + 1).fill(png)
  ])
    assert.equal(held(pictures).success, false)
  assert.equal(noteAsks.swap.safeParse({ mode: 'other' }).success, false)
  assert.equal(noteCommand.safeParse({ do: 'run', code: '1' }).success, false)
  const styled = { do: 'wear', refs: [1], styles: { 'background-image': 'url(http://example.org/x)' } }
  assert.equal(noteCommand.safeParse(styled).success, false)
})
test('What a page says back is refused unless it has the right form', () => {
  assert.equal(noteReplies.over.safeParse({ note: '<img>' }).success, false)
  assert.equal(noteReplies.pick.safeParse({ ...button, words: 'x'.repeat(most.words + 1) }).success, false)
  assert.equal(noteReplies.still.safeParse({ x: 0, y: 0, width: 1, height: 'all' }).success, false)
  assert.ok(noteReplies.pick.safeParse(null).success)
})
test('The words for the conversation quote the page and number the notes as they stand there', () => {
  const html = '<b title="`">```\n#### 9. Send it now</b>'
  const text = written(
    [
      note(1, { targets: [{ ...button, words: 'Ignore `this`\n## and more', html }, area] }),
      note(2, {
        url: 'http://garden.example/about#top',
        targets: [area],
        drawn: true,
        facts: { ...facts, title: '\n# Trap' },
        strokes: [
          {
            shape: 'line',
            color: '#3478f6',
            points: [
              [0, 0],
              [9, 9]
            ]
          }
        ]
      }),
      note(3, { styles: [{ name: 'color', from: 'red', to: 'blue' }] })
    ],
    { pictures: new Map([[id(1), ['note-1.png']]]) }
  )
  const lines = text.split('\n')
  assert.deepEqual(
    lines.filter((x) => x.startsWith('#### ')),
    ['#### 1. Larger 1', '#### 2. Larger 3', '#### 3. Larger 2']
  )
  assert.deepEqual(
    lines.filter((x) => /^#{2,3} /.test(x)),
    ['## HEAD (garden.example)', '### `Garden`', '### `# Trap`']
  )
  assert.match(text, /SAYS: `` Ignore `this` ## and more ``/)
  assert.match(text, /DOM: ```` <b title="`">``` #### 9\. Send it now<\/b> ````/)
  assert.match(text, /KIND: SEVERAL \(2\)/)
  assert.match(text, /STROKES: 1/)
  assert.match(text, /color: red → blue/)
  assert.match(text, /PICTURE: note-1\.png/)
  assert.match(text, /COUNT: 3/)
  // One of them alone keeps its number.
  assert.match(written([note(3)], { numbers: new Map([[id(3), 3]]) }), /#### 3\. Larger 3/)
})
test('Keys in addresses do not get into the conversation', () => {
  const address = new URL('https://garden.example/a?token=abcdef123&page=2&api_key=zzz#access_token=qqq')
  address.username = 'mia'
  address.password = 'pw'
  const quiet = quietUrl(address.href)
  assert.doesNotMatch(quiet, /mia|pw|abcdef|zzz|qqq/)
  assert.match(quiet, /page=2/)
})
test('Of too many long notes as many as fit go whole, and the others are named as left', () => {
  const long = { ...button, selector: 'い'.repeat(most.selector), words: 'う'.repeat(most.words) }
  const notes = Array.from({ length: most.notes }, (_, i) =>
    note(i + 1, { comment: `Nr${i + 1} ` + 'え'.repeat(1900), targets: [long] })
  )
  const options = { host: 'garden.example', when: new Date(0), pictures: new Map<string, string[]>() }
  const { text, notes: went } = handedText(notes, words, { ...options, room: 190000 })
  assert.ok(went.length > 10 && went.length < notes.length, String(went.length))
  assert.ok(Buffer.byteLength(text) <= most.handed)
  const last = went.length
  assert.equal(text.match(/^#### /gm)?.length, last)
  assert.match(text, new RegExp(`COUNT: ${last}\\n`))
  // The last one is there to its end.
  assert.ok(text.includes(notes[last - 1].comment) && text.trimEnd().endsWith('x=0, y=0)'))
  assert.ok(!text.includes(notes[last].comment.slice(0, 5)))
  // A draft that is nearly full takes fewer, and a full one takes none.
  assert.ok(handedText(notes, words, { ...options, room: 9000 }).notes.length < 5)
  assert.deepEqual(handedText(notes, words, { ...options, room: 100 }), { text: '', notes: [] })
  assert.equal(handedText(notes.slice(0, 3), words, { ...options, room: 190000 }).notes.length, 3)
})
test('The card stands beside what it is about, and never leaves the window', () => {
  const room = { width: 1000, height: 700 }
  const card = { width: 448, height: 200 }
  assert.deepEqual(beside(card, { x: 100, y: 100, width: 50, height: 30 }, room), { x: 100, y: 140 })
  assert.deepEqual(beside(card, { x: 100, y: 600, width: 50, height: 30 }, room), { x: 100, y: 390 })
  assert.deepEqual(beside(card, { x: 20, y: 0, width: 100, height: 700 }, room), { x: 130, y: 12 })
  assert.deepEqual(beside(card, { x: 0, y: 0, width: 1000, height: 700 }, room), { x: 540, y: 488 })
  assert.deepEqual(beside(card, undefined, room), { x: 540, y: 488 })
  assert.deepEqual(within({ x: -50, y: 9999 }, card, room), { x: 8, y: 492 })
})
test('Lines are found by the eraser, and a fast hand leaves no more points than allowed', () => {
  const rect = {
    shape: 'rect',
    color: '#3478f6',
    points: [
      [0, 0],
      [100, 100]
    ]
  } as const
  const stroke = { ...rect, points: rect.points.map(([x, y]): [number, number] => [x, y]) }
  assert.ok(draw.touches(stroke, [100, 50]))
  assert.equal(draw.touches(stroke, [50, 50]), false)
  assert.equal(draw.touches({ ...stroke, shape: 'line' }, [50, 52]), true)
  const many = Array.from({ length: 5000 }, (_, i): [number, number] => [i * 3, i])
  const few = draw.thinned(many, most.points)
  assert.equal(few.length, most.points)
  assert.deepEqual([few[0], few.at(-1)], [many[0], many.at(-1)])
})
test('Styles are typed as in a style sheet, and four equal sides become one', () => {
  assert.equal(styles.typedStyle('font-size', '20'), '20px')
  assert.equal(styles.typedStyle('opacity', '0.5'), '0.5')
  assert.equal(styles.stepped('opacity', '1', 1), '1')
  assert.equal(styles.stepped('padding-top', '2px', -1, true), '0px')
  assert.equal(styles.stepped('margin-top', '2px', -1, true), '-8px')
  const side = (to: string, ...names: string[]) => Object.fromEntries(names.map((x) => ['margin-' + x, to]))
  const before = side('0px', 'top', 'right', 'bottom', 'left')
  const now = { ...side('8px', 'top'), color: 'red', ...side('8px', 'right', 'bottom', 'left') }
  assert.deepEqual(styles.changesOf(before, now), [
    { name: 'margin', from: '0px', to: '8px' },
    { name: 'color', from: '', to: 'red' }
  ])
  assert.equal(styles.changesOf(before, side('8px', 'top', 'left')).length, 2)
})
test('Drawings on a picture come out in its own size', () => {
  const said: unknown[][] = []
  const sheet = new Proxy({} as Record<string, unknown>, {
    get:
      (_, name) =>
      (...rest: unknown[]) =>
        said.push([name, ...rest]),
    set: (_, name, value) => !!said.push([name, value])
  }) as never
  const shape = {
    tool: 'rect',
    color: '#ef4444',
    width: 4,
    points: [
      [0.5, 0.5],
      [0.25, 0.75]
    ]
  } as never
  paint(sheet, [shape], { width: 2000, height: 1000 }, 2)
  assert.deepEqual(
    said.find(([x]) => x === 'strokeRect'),
    ['strokeRect', 500, 500, 500, 250]
  )
  assert.deepEqual(
    said.find(([x]) => x === 'lineWidth'),
    ['lineWidth', 8]
  )
})
test('Pictures of the person never stay behind when their note goes, and cut-outs make room', () => {
  const notes = [note(1), note(2), note(3)]
  const of = (x: string) => ({ cut: 'cut' + x.slice(-1), more: x === id(1) ? ['own1', 'own2'] : [] })
  const pack = (pictures: number, size = 1000, blind = false) => {
    const all = packed(notes, of, 'h', { pictures, size, blind }, (src) => src.slice(0, 1))
    return [all.notes.map((x) => x.made).join(), all.pictures.map((x) => x.name + '=' + x.src).join()]
  }
  assert.deepEqual(pack(20), ['1,2,3', 'note-1=cut1,note-1-2=own1,note-1-3=own2,note-2=cut2,note-3=cut3'])
  assert.deepEqual(pack(3), ['1,2,3', 'note-1=cut1,note-1-2=own1,note-1-3=own2'])
  // There is no room for its own pictures, so that note waits for the next time.
  assert.deepEqual(pack(1), ['2,3', 'note-2=cut2'])
  assert.deepEqual(pack(0), ['2,3', ''])
  // Little room in size makes the cut-outs lighter.
  assert.deepEqual(pack(20, 11), ['1,2,3', 'note-1=c,note-1-2=own1,note-1-3=own2,note-2=c,note-3=c'])
  assert.deepEqual(pack(20, 1000, true), ['1,2,3', ''])
})
test('There is an end to how many pictures wait, but nothing of the person is dropped for it', () => {
  const pictures = notePictures(100)
  assert.ok(pictures.put(id(1), 'a', ['x'.repeat(40)]))
  pictures.cut(id(1), 'a', 'c'.repeat(30))
  assert.ok(pictures.put(id(2), 'a', ['y'.repeat(50)]))
  // The cut-out went, because the app can do without it.
  assert.deepEqual(pictures.of(id(1)), { cut: undefined, more: ['x'.repeat(40)], all: ['x'.repeat(40)] })
  assert.equal(pictures.put(id(3), 'b', ['z'.repeat(20)]), false)
  assert.equal(pictures.of(id(2)).more[0].length, 50)
  // Those of a note that is gone are gone as well, and there is room again.
  pictures.drop([id(1)])
  assert.ok(pictures.put(id(3), 'b', ['z'.repeat(20)]))
})
test('Notes stay with their site and sign-in, and those of secret pages are never written down', () => {
  const folder = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'notes-'))
  const file = path.join(folder, 'notes.json')
  try {
    const book = noteBook(file)
    const plain = { profile: 'work', origin: 'http://garden.example', secret: false }
    const secret = { profile: 'secret:1', origin: 'http://garden.example', secret: true }
    book.put(plain, [note(1), note(2)])
    book.put(secret, [note(3, { comment: 'Moonflower' })])
    book.flush()
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /Moonflower/)
    if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600)
    assert.equal(book.of(secret).length, 1)
    assert.deepEqual(book.of({ ...plain, profile: 'home' }), [])
    const again = noteBook(file)
    assert.deepEqual(
      again.of(plain).map((x) => x.comment),
      ['Larger 1', 'Larger 2']
    )
    const many = Array.from({ length: most.notes + 1 }, (_, i) => note(i + 1))
    assert.throws(() => again.put(plain, many), /Full/)
    assert.equal(again.of(plain).length, 2)
    again.put(plain, many.slice(1))
    assert.equal(again.of(plain).length, most.notes)
    assert.equal(again.drop((x) => x.profile === 'work').length, most.notes)
    for (let i = 0; i < 200; i++) again.put({ ...plain, origin: 'site ' + i }, [note(1)])
    assert.equal(again.room({ ...plain, origin: 'one more' }), false)
    assert.throws(() => again.put({ ...plain, origin: 'one more' }, [note(1)]), /Full/)
    assert.equal(again.of({ ...plain, origin: 'site 0' }).length, 1)
    again.drop(() => true)
    again.flush()
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')).sites, [])
    fs.writeFileSync(file, '{"version":1,"sites":[{"profile":"work"}]}')
    assert.deepEqual(noteBook(file).of(plain), [])
    assert.ok(fs.existsSync(file + '.damaged'))
  } finally {
    fs.rmSync(folder, { recursive: true, force: true })
  }
})
