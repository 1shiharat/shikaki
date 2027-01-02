const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict')

const { MIN_VIEW_SIZE, clampBounds, isAbortError, pickEviction } =
  require('../dist/main/browser/bounds.js') as typeof import('../main/browser/bounds')
const { crosses, mayLoad, plainAgent, powersOf, profileFor } =
  require('../dist/main/browser/profile.js') as typeof import('../main/browser/profile')
const { validate } = require('../dist/shared/ipc.js')

test('clampBounds clamps to content area and rounds edges without gap or overlap', () => {
  assert.deepEqual(clampBounds({ x: 100, y: 50, width: 400, height: 300 }, { width: 1000, height: 800 }), {
    x: 100,
    y: 50,
    width: 400,
    height: 300
  })

  // Adjacent fractional rects share the same rounded boundary.
  const left = clampBounds({ x: 10.4, y: 20.6, width: 100.3, height: 80.2 }, { width: 500, height: 500 })
  const right = clampBounds({ x: 110.7, y: 20.6, width: 100.3, height: 80.2 }, { width: 500, height: 500 })
  assert.deepEqual(left, { x: 10, y: 21, width: 101, height: 80 })
  assert.deepEqual(right, { x: 111, y: 21, width: 100, height: 80 })
  assert.equal(left!.x + left!.width, right!.x)

  // Partially off-screen rects are clamped to [0, content].
  assert.deepEqual(clampBounds({ x: -25, y: -10, width: 100, height: 80 }, { width: 400, height: 300 }), {
    x: 0,
    y: 0,
    width: 75,
    height: 70
  })
  assert.deepEqual(clampBounds({ x: 350, y: 250, width: 120, height: 100 }, { width: 400, height: 300 }), {
    x: 350,
    y: 250,
    width: 50,
    height: 50
  })
})

test('clampBounds applies zoom factor before clamping', () => {
  assert.deepEqual(clampBounds({ x: 10, y: 20, width: 20, height: 20 }, { width: 800, height: 600 }, 1.5), {
    x: 15,
    y: 30,
    width: 30,
    height: 30
  })
  // Zoomed out below MIN_VIEW_SIZE hides the view.
  assert.equal(clampBounds({ x: 0, y: 0, width: 40, height: 40 }, { width: 800, height: 600 }, 0.5), null)
  // Zoomed in beyond content size clamps to content edges.
  assert.deepEqual(clampBounds({ x: 200, y: 100, width: 400, height: 300 }, { width: 600, height: 400 }, 2), {
    x: 400,
    y: 200,
    width: 200,
    height: 200
  })
})

test('clampBounds returns null for tiny areas, off-screen rects and non-finite inputs', () => {
  assert.deepEqual(
    clampBounds({ x: 0, y: 0, width: MIN_VIEW_SIZE, height: MIN_VIEW_SIZE }, { width: 100, height: 100 }),
    { x: 0, y: 0, width: 24, height: 24 }
  )
  assert.equal(clampBounds({ x: 0, y: 0, width: 23, height: 100 }, { width: 400, height: 400 }), null)
  assert.equal(clampBounds({ x: 0, y: 0, width: 100, height: 23 }, { width: 400, height: 400 }), null)
  // Clipped edge leaving fewer than 24px visible returns null.
  assert.equal(clampBounds({ x: 380, y: 50, width: 100, height: 100 }, { width: 400, height: 400 }), null)
  assert.equal(clampBounds({ x: -80, y: 50, width: 100, height: 100 }, { width: 400, height: 400 }), null)
  // Completely off-screen returns null.
  assert.equal(clampBounds({ x: -200, y: 0, width: 100, height: 100 }, { width: 400, height: 400 }), null)
  assert.equal(clampBounds({ x: 500, y: 0, width: 100, height: 100 }, { width: 400, height: 400 }), null)
  assert.equal(clampBounds({ x: 0, y: 500, width: 100, height: 100 }, { width: 400, height: 400 }), null)
  // Tiny content area returns null.
  assert.equal(clampBounds({ x: 0, y: 0, width: 100, height: 100 }, { width: 20, height: 200 }), null)
  // NaN, Infinity, zero/negative dimensions or zoom return null.
  for (const bad of [
    [{ x: Number.NaN, y: 0, width: 100, height: 100 }, { width: 400, height: 400 }, 1],
    [{ x: 0, y: Number.POSITIVE_INFINITY, width: 100, height: 100 }, { width: 400, height: 400 }, 1],
    [{ x: 0, y: 0, width: Number.NEGATIVE_INFINITY, height: 100 }, { width: 400, height: 400 }, 1],
    [{ x: 0, y: 0, width: 100, height: Number.NaN }, { width: 400, height: 400 }, 1],
    [{ x: 0, y: 0, width: -50, height: 100 }, { width: 400, height: 400 }, 1],
    [{ x: 0, y: 0, width: 100, height: 0 }, { width: 400, height: 400 }, 1],
    [{ x: 0, y: 0, width: 100, height: 100 }, { width: Number.NaN, height: 400 }, 1],
    [{ x: 0, y: 0, width: 100, height: 100 }, { width: 400, height: 400 }, Number.NaN],
    [{ x: 0, y: 0, width: 100, height: 100 }, { width: 400, height: 400 }, 0],
    [{ x: 0, y: 0, width: 100, height: 100 }, { width: 400, height: 400 }, -1]
  ] as const) {
    assert.equal(clampBounds(bad[0], bad[1], bad[2]), null)
  }
})

test('pages load the web, and nothing that lies on this computer', () => {
  for (const ok of [
    'https://example.org/',
    'http://127.0.0.1:5173/',
    'wss://example.org/live',
    'data:image/png;base64,AAAA',
    'blob:https://example.org/1',
    'about:blank',
    'chrome-extension://reader/index.html'
  ])
    assert.equal(mayLoad(ok), true, ok)
  for (const bad of ['file:///etc/passwd', 'javascript:alert(1)', 'ftp://example.org/', 'smb://host/', ''])
    assert.equal(mayLoad(bad), false, bad)
})

test('a site cannot reach this computer or its network, but people can still go there', () => {
  const site = ['https://example.org/page']
  for (const url of [
    'http://localhost:3000/api',
    'http://127.0.0.1:9/',
    'http://192.168.1.1/',
    'http://[::1]:8080/',
    'http://printer.local/',
    'ws://127.0.0.1:9229/'
  ]) {
    for (const kind of ['xhr', 'image', 'script', 'subFrame', 'webSocket', 'other'])
      assert.equal(crosses(url, kind, site), true, kind + ' ' + url)
    // A sign-in that returns to an app under development arrives as a whole page.
    assert.equal(crosses(url, 'mainFrame', site), false, url)
    assert.equal(crosses(url, 'xhr', ['http://localhost:3000/']), false, url)
    // A frame of a site stays a frame of that site, whatever is in between.
    assert.equal(crosses(url, 'xhr', ['http://localhost:3000/', ...site]), true, url)
    // Nobody to ask, such as a worker, counts as a stranger.
    assert.equal(crosses(url, 'xhr', [undefined, '']), true, url)
  }
  assert.equal(crosses('https://cdn.example.org/a.js', 'script', site), false)
  assert.equal(crosses('data:text/plain,1', 'xhr', site), false)
})

test('sign-ins of the person, of an agent and of each conversation stay apart', () => {
  assert.equal(profileFor('https://example.org/', 4, false), 'persist:web')
  assert.equal(profileFor('https://example.org/', 4, true), 'persist:agent')
  assert.equal(profileFor('http://localhost:3000/', 4, false), 'persist:local-4')
  assert.equal(profileFor('http://localhost:3000/', 5, true), 'persist:local-5')
})

test('requests of pages are put into words, and unknown ones are never granted', () => {
  assert.deepEqual(powersOf('media', ['audio', 'video']), ['camera', 'microphone'])
  assert.deepEqual(powersOf('media', ['audio']), ['microphone'])
  assert.deepEqual(powersOf('geolocation'), ['location'])
  assert.deepEqual(powersOf('clipboard-read'), ['clipboard'])
  for (const unknown of ['hid', 'serial', 'usb', 'openExternal', 'fileSystem', '__proto__', 'constructor'])
    assert.equal(powersOf(unknown), undefined, unknown)
})

test('the browser introduces itself without the name of the app', () => {
  const agent =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Shikaki/0.4.3 Chrome/152.0.0.0 Electron/44.13.3 Safari/537.36'
  assert.equal(plainAgent(agent), agent.replace(' Shikaki/0.4.3', '').replace(' Electron/44.13.3', ''))
})

test('isAbortError recognizes ERR_ABORTED without matching other load failures', () => {
  assert.equal(isAbortError({ errno: -3 }), true)
  assert.equal(isAbortError({ code: 'ERR_ABORTED' }), true)
  assert.equal(isAbortError(new Error('ERR_ABORTED (-3) loading http://127.0.0.1:3000/')), true)
  assert.equal(isAbortError({ errno: -102, code: 'ERR_CONNECTION_REFUSED' }), false)
  assert.equal(isAbortError(new Error('ERR_CONNECTION_REFUSED')), false)
  assert.equal(isAbortError(null), false)
})

test('the page that was seen longest ago makes room, unless it is in use', () => {
  const of = (id: string, lastPlaced: number, visible = false, busy = false) => ({
    id,
    lastPlaced,
    visible,
    busy
  })
  assert.equal(pickEviction([of('a', 3), of('b', 1), of('c', 2)])?.id, 'b')
  assert.equal(pickEviction([of('a', 3), of('b', 1, true), of('c', 2)])?.id, 'c')
  // One that plays or is being examined goes last, but it goes before the window runs full.
  assert.equal(pickEviction([of('a', 3), of('b', 1, false, true), of('c', 2, true)])?.id, 'a')
  assert.equal(pickEviction([of('a', 3, true), of('b', 1, false, true)])?.id, 'b')
  assert.equal(pickEviction([of('a', 3, true)]), undefined)
  assert.equal(pickEviction([]), undefined)
})

test('IPC validation accepts new preview inputs and rejects non-finite bounds', () => {
  const at = { x: 10, y: 20, width: 300, height: 200 }
  const screen = { width: 390, height: 844 }
  for (const ok of [
    { sid: 1, frames: [at] },
    { sid: 1, frames: [at, { ...at, screen }], linked: false },
    { sid: 1, frames: null }
  ])
    assert.deepEqual(validate('placeBrowser', ok), { page: 0, ...ok })
  for (const frames of [
    [],
    [at, at, at, at],
    [{ ...at, x: Number.NaN }],
    [{ ...at, width: Number.POSITIVE_INFINITY }],
    [{ ...at, screen: { width: 20, height: 844 } }],
    [{ ...at, screen: { width: 390.5, height: 844 } }]
  ])
    assert.throws(() => validate('placeBrowser', { sid: 1, frames }))
  assert.throws(() => validate('navigate', { sid: 1, action: 'capture', frame: 3 }))
  assert.equal(validate('freezeBrowser', { sid: 2 }).sid, 2)
  assert.deepEqual(validate('closeBrowser', { sid: 2, page: 7 }), { sid: 2, page: 7 })
  assert.deepEqual(validate('notePage', { sid: 2, mode: 'notes' }), { sid: 2, page: 0, mode: 'notes' })
  assert.throws(() => validate('notePage', { sid: 2, mode: 'other' }))
  assert.deepEqual(validate('navigate', { sid: 2, action: 'stop' }), { sid: 2, page: 0, action: 'stop' })
  assert.equal(validate('preview', { sid: 2, url: 'https://example.org/' }).url, 'https://example.org/')
  for (const url of ['file:///etc/hosts', 'javascript:alert(1)', 'https://' + 'a:b' + '@example.org/', 'x'])
    assert.throws(() => validate('preview', { sid: 2, url }), url)
  assert.throws(() => validate('closeBrowser', { sid: 2, page: -1 }))
})
