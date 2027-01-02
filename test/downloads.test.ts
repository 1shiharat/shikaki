const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict')

const { EventEmitter } = require('node:events') as typeof import('node:events')
const { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } =
  require('node:fs') as typeof import('node:fs')
const { tmpdir } = require('node:os') as typeof import('node:os')
const { basename, join } = require('node:path') as typeof import('node:path')

const { downloads } =
  require('../dist/main/browser/downloads.js') as typeof import('../main/browser/downloads')

class FakeDownloadItem extends EventEmitter {
  filename: string
  url: string
  totalBytes: number
  receivedBytes = 0
  savePath = ''
  paused = false
  resumable = true
  cancelled = false
  pauseCalls = 0
  resumeCalls = 0
  cancelCalls = 0

  constructor(filename: string, url = 'https://example.com/file', totalBytes = 0) {
    super()
    this.filename = filename
    this.url = url
    this.totalBytes = totalBytes
  }

  getFilename() {
    return this.filename
  }
  getURL() {
    return this.url
  }
  getTotalBytes() {
    return this.totalBytes
  }
  getReceivedBytes() {
    return this.receivedBytes
  }
  setSavePath(file: string) {
    this.savePath = file
  }
  getSavePath() {
    return this.savePath
  }
  isPaused() {
    return this.paused
  }
  canResume() {
    return this.resumable
  }
  pause() {
    this.paused = true
    this.pauseCalls++
  }
  resume() {
    this.paused = false
    this.resumeCalls++
  }
  cancel() {
    this.cancelled = true
    this.cancelCalls++
  }
}

function makeDir(t: { after: (fn: () => void) => void }): string {
  const dir = mkdtempSync(join(tmpdir(), 'shikaki-dl-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('sanitizes hostile filenames and enforces 200 UTF-8 byte cap while keeping extension', async (t) => {
  const dir = makeDir(t)
  const dlDir = join(dir, 'files')
  const store = join(dir, 'downloads.json')
  const mgr = downloads({ folder: () => dlDir, store, changed: () => undefined })

  const cases: { input: string; check: (name: string) => void }[] = [
    { input: '../../x', check: (n) => assert.equal(n, 'x') },
    {
      input: 'CON.txt',
      check: (n) => {
        assert.equal(n.endsWith('.txt'), true)
        assert.equal(/^CON(?:\.|$)/i.test(n), false)
      }
    },
    {
      input: 'a\u202Egnp.exe',
      check: (n) => {
        assert.equal(n.includes('\u202E'), false)
        assert.equal(n, 'agnp.exe')
      }
    },
    {
      input: '😀'.repeat(300) + '.png',
      check: (n) => {
        assert.equal(n.endsWith('.png'), true)
        assert.equal(Buffer.byteLength(n, 'utf8') <= 200, true)
        // Ensure no unpaired UTF-16 surrogates.
        assert.equal(Buffer.from(n, 'utf8').toString('utf8'), n)
      }
    },
    {
      input: '😀'.repeat(300),
      check: (n) => {
        assert.equal(Buffer.byteLength(n, 'utf8') <= 200, true)
        assert.equal(Buffer.from(n, 'utf8').toString('utf8'), n)
      }
    },
    {
      input: '.bashrc',
      check: (n) => {
        assert.equal(n.startsWith('.'), false)
        assert.equal(n, 'bashrc')
      }
    },
    { input: 'bad<>:"|?*name.txt.  ', check: (n) => assert.equal(n, 'badname.txt') },
    { input: '...   ', check: (n) => assert.equal(n, 'download') }
  ]

  for (const c of cases) {
    const item = new FakeDownloadItem(c.input)
    mgr.take(item as unknown as Electron.DownloadItem, false)
    assert.equal(item.savePath, join(dlDir, basename(item.savePath)))
    c.check(basename(item.savePath))
  }

  await mgr.close()
})

test('parallel same names, case variants, Unicode NFC/NFD variants and existing files never collide', async (t) => {
  const dir = makeDir(t)
  const dlDir = join(dir, 'files')
  const store = join(dir, 'downloads.json')
  const mgr = downloads({ folder: () => dlDir, store, changed: () => undefined })

  const a = new FakeDownloadItem('Report.pdf')
  const b = new FakeDownloadItem('report.pdf')
  const c = new FakeDownloadItem('REPORT.PDF')
  const d = new FakeDownloadItem('caf\u00E9.txt')
  const e = new FakeDownloadItem('cafe\u0301.txt')

  mgr.take(a as unknown as Electron.DownloadItem, false)
  mgr.take(b as unknown as Electron.DownloadItem, false)
  mgr.take(c as unknown as Electron.DownloadItem, false)
  mgr.take(d as unknown as Electron.DownloadItem, false)
  mgr.take(e as unknown as Electron.DownloadItem, false)

  assert.equal(basename(a.savePath), 'Report.pdf')
  assert.equal(basename(b.savePath), 'report (1).pdf')
  assert.equal(basename(c.savePath), 'REPORT (2).PDF')
  assert.equal(basename(d.savePath), 'caf\u00E9.txt')
  assert.equal(basename(e.savePath), 'cafe\u0301 (1).txt')

  // Existing file on disk is also never overwritten.
  const preExisting = join(dir, 'existing.txt')
  writeFileSync(preExisting, 'keep me', 'utf8')
  const mgr2 = downloads({ folder: () => dir, store: join(dir, 'd2.json'), changed: () => undefined })
  const f = new FakeDownloadItem('EXISTING.txt')
  mgr2.take(f as unknown as Electron.DownloadItem, false)
  assert.equal(basename(f.savePath), 'EXISTING (1).txt')

  await mgr.close()
  await mgr2.close()
})

test('hold, keep, pause, resume, resumable vs non-resumable interruption, cancel partial cleanup and invalid actions', async (t) => {
  const dir = makeDir(t)
  const dlDir = join(dir, 'files')
  const store = join(dir, 'downloads.json')
  const events: number[] = []
  const mgr = downloads({
    folder: () => dlDir,
    store,
    changed: (list) => events.push(list.length)
  })

  // Held download pauses synchronously and stays held until kept.
  const held = new FakeDownloadItem('auto.zip', 'https://example.com/auto.zip', 1000)
  mgr.take(held as unknown as Electron.DownloadItem, true)
  assert.equal(held.pauseCalls, 1)
  assert.equal(mgr.running(), 0)
  const heldId = mgr.list()[0].id
  assert.equal(mgr.list()[0].state, 'held')

  // Wrong actions on held state do nothing.
  const beforeInvalid = events.length
  mgr.act(heldId, 'pause')
  mgr.act(heldId, 'resume')
  mgr.act(heldId, 'forget')
  mgr.act(99999, 'cancel')
  assert.equal(events.length, beforeInvalid)

  // Keep transitions held -> running.
  mgr.act(heldId, 'keep')
  assert.equal(held.resumeCalls, 1)
  assert.equal(mgr.list()[0].state, 'running')
  assert.equal(mgr.running(), 1)

  // Pause and resume.
  mgr.act(heldId, 'pause')
  assert.equal(mgr.list()[0].state, 'paused')
  assert.equal(mgr.running(), 0)
  mgr.act(heldId, 'resume')
  assert.equal(mgr.list()[0].state, 'running')
  assert.equal(mgr.running(), 1)

  // Resumable interruption -> paused.
  held.resumable = true
  held.emit('updated', {}, 'interrupted')
  assert.equal(mgr.list()[0].state, 'paused')

  // Non-resumable interruption -> failed.
  held.resumable = false
  held.emit('updated', {}, 'interrupted')
  assert.equal(mgr.list()[0].state, 'failed')
  assert.equal(typeof mgr.list()[0].ended, 'number')

  // A small one may be complete before the pause counts. It still waits, and leaves nothing when refused.
  for (const [action, state] of [
    ['keep', 'done'],
    ['cancel', 'cancelled']
  ] as const) {
    const small = new FakeDownloadItem('small.csv', 'https://example.com/small.csv', 1)
    mgr.take(small as unknown as Electron.DownloadItem, true)
    mkdirSync(dlDir, { recursive: true })
    writeFileSync(small.savePath, 'x')
    small.emit('done', {}, 'completed')
    assert.equal(mgr.list()[0].state, 'held')
    mgr.act(mgr.list()[0].id, action)
    assert.equal(mgr.list()[0].state, state)
    assert.equal(existsSync(small.savePath), state === 'done')
  }

  // Cancel removes partial file for an unfinished download.
  const partialItem = new FakeDownloadItem('partial.bin', 'https://example.com/partial.bin', 500)
  mgr.take(partialItem as unknown as Electron.DownloadItem, false)
  const partialId = mgr.list()[0].id
  const mgrPartial = downloads({
    folder: () => dir,
    store: join(dir, 'p.json'),
    changed: () => undefined
  })
  const p = new FakeDownloadItem('part.bin', 'https://example.com/part.bin', 500)
  mgrPartial.take(p as unknown as Electron.DownloadItem, false)
  writeFileSync(p.savePath, 'partial-bytes')
  assert.equal(existsSync(p.savePath), true)
  mgrPartial.act(mgrPartial.list()[0].id, 'cancel')
  assert.equal(p.cancelCalls, 1)
  assert.equal(existsSync(p.savePath), false)
  assert.equal(mgrPartial.list()[0].state, 'cancelled')

  // Cancel on a done download does nothing and keeps the file.
  const doneItem = new FakeDownloadItem('complete.txt', 'https://example.com/complete.txt', 10)
  mgrPartial.take(doneItem as unknown as Electron.DownloadItem, false)
  writeFileSync(doneItem.savePath, 'finished!')
  doneItem.receivedBytes = 10
  doneItem.emit('done', {}, 'completed')
  const doneId = mgrPartial.list()[0].id
  assert.equal(mgrPartial.list()[0].state, 'done')
  mgrPartial.act(doneId, 'cancel')
  assert.equal(mgrPartial.list()[0].state, 'done')
  assert.equal(existsSync(doneItem.savePath), true)

  // Forget removes finished item from list without deleting the file.
  mgrPartial.act(doneId, 'forget')
  assert.equal(
    mgrPartial.list().some((x) => x.id === doneId),
    false
  )
  assert.equal(existsSync(doneItem.savePath), true)

  // Clear forgets all finished items, leaves unfinished ones, never deletes files.
  mgr.act(partialId, 'pause')
  mgr.clear()
  assert.equal(mgr.list().length, 1)
  assert.equal(mgr.list()[0].id, partialId)

  await mgr.close()
  await mgrPartial.close()
})

test('throttles progress notifications to at most every 200 ms and notifies immediately on state changes', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const dir = makeDir(t)
  const store = join(dir, 'downloads.json')
  const calls: { at: number; got: number; state: string }[] = []
  const mgr = downloads({
    folder: () => dir,
    store,
    changed: (list) => {
      const top = list[0]
      if (top) calls.push({ at: Date.now(), got: top.got, state: top.state })
    }
  })

  const item = new FakeDownloadItem('big.iso', 'https://example.com/big.iso', 1000)
  mgr.take(item as unknown as Electron.DownloadItem, false)
  assert.equal(calls.length, 1)

  // Rapid byte updates within 200 ms coalesce to one trailing notification at t = 200.
  for (let i = 1; i <= 5; i++) {
    t.mock.timers.tick(30)
    item.receivedBytes = i * 100
    item.emit('updated', {}, 'progressing')
  }
  assert.equal(calls.length, 1)

  t.mock.timers.tick(50)
  assert.equal(calls.length, 2)
  assert.equal(calls[1].got, 500)

  // State change at t = 250 fires immediately without waiting for the next 200 ms window.
  t.mock.timers.tick(50)
  item.receivedBytes = 1000
  item.emit('done', {}, 'completed')
  assert.equal(calls.length, 3)
  assert.equal(calls[2].state, 'done')
  assert.equal(calls[2].got, 1000)

  await mgr.close()
})

test('persists finished downloads across restart, excludes unfinished ones, and handles damaged stores', async (t) => {
  const dir = makeDir(t)
  const store = join(dir, 'downloads.json')
  const mgr1 = downloads({ folder: () => dir, store, changed: () => undefined })

  const done = new FakeDownloadItem('saved.txt', 'https://example.com/saved.txt', 42)
  mgr1.take(done as unknown as Electron.DownloadItem, false)
  const runningItem = new FakeDownloadItem('active.bin', 'https://example.com/active.bin', 999)
  mgr1.take(runningItem as unknown as Electron.DownloadItem, false)
  assert.equal(mgr1.running(), 2)

  done.receivedBytes = 42
  done.emit('done', {}, 'completed')
  assert.equal(mgr1.running(), 1)

  // Before close, only finished downloads are stored on disk.
  await new Promise((resolve) => setTimeout(resolve, 50))
  const midStore = JSON.parse(readFileSync(store, 'utf8')) as { name: string; state: string }[]
  assert.equal(midStore.length, 1)
  assert.equal(midStore[0].name, 'saved.txt')
  assert.equal(midStore[0].state, 'done')

  // close() cancels running items and flushes finished ones to disk.
  await mgr1.close()
  assert.equal(runningItem.cancelCalls, 1)
  assert.equal(mgr1.running(), 0)

  const mgr2 = downloads({ folder: () => dir, store, changed: () => undefined })
  assert.equal(mgr2.list().length, 2)
  assert.equal(mgr2.list()[0].name, 'active.bin')
  assert.equal(mgr2.list()[0].state, 'cancelled')
  assert.equal(mgr2.list()[1].name, 'saved.txt')
  assert.equal(mgr2.list()[1].state, 'done')

  // Unfinished entries in a tampered store file are rejected by zod validation.
  writeFileSync(
    store,
    JSON.stringify([
      {
        id: 1,
        name: 'x',
        url: 'https://a.example',
        file: '/tmp/x',
        size: 1,
        got: 0,
        state: 'running',
        began: 1
      }
    ]),
    'utf8'
  )
  const mgrTampered = downloads({ folder: () => dir, store, changed: () => undefined })
  assert.deepEqual(mgrTampered.list(), [])

  // Damaged JSON file starts empty.
  writeFileSync(store, '{not valid json', 'utf8')
  const mgrDamaged = downloads({ folder: () => dir, store, changed: () => undefined })
  assert.deepEqual(mgrDamaged.list(), [])

  // Verify cap at 200 newest-first entries.
  const storeCap = join(dir, 'cap.json')
  const mgrCap = downloads({ folder: () => dir, store: storeCap, changed: () => undefined })
  for (let i = 1; i <= 205; i++) {
    const it = new FakeDownloadItem(`f${i}.txt`)
    mgrCap.take(it as unknown as Electron.DownloadItem, false)
    it.emit('done', {}, 'completed')
  }
  assert.equal(mgrCap.list().length, 200)
  assert.equal(mgrCap.list()[0].name, 'f205.txt')
  assert.equal(mgrCap.list()[199].name, 'f6.txt')
  await mgrCap.close()

  const raw = JSON.parse(readFileSync(storeCap, 'utf8')) as unknown[]
  assert.equal(raw.length, 200)
  await mgr2.close()
  await mgrTampered.close()
  await mgrDamaged.close()
})

test('what comes from a secret page is listed but never written down', async (t) => {
  const dir = makeDir(t)
  const store = join(dir, 'downloads.json')
  const mgr = downloads({ folder: () => join(dir, 'files'), store, changed: () => undefined })
  const [open, hidden, coming] = ['open.csv', 'hidden.csv', 'coming.csv'].map((x) => new FakeDownloadItem(x))
  mgr.take(open as never, false)
  mgr.take(hidden as never, false, true)
  mgr.take(coming as never, false, true)
  open.emit('done', {}, 'completed')
  hidden.emit('done', {}, 'completed')
  assert.equal(mgr.list().length, 3)
  mgr.forgetSecret()
  assert.deepEqual(
    mgr.list().map((x) => x.name),
    ['open.csv']
  )
  assert.equal(coming.cancelled, true)
  assert.equal(hidden.cancelled, false)
  await mgr.close()
  assert.doesNotMatch(readFileSync(store, 'utf8'), /hidden|coming/)
})

test('macOS learns that a file came from outside', { skip: process.platform !== 'darwin' }, () => {
  const { fromOutside } =
    require('../dist/main/browser/downloads.js') as typeof import('../main/browser/downloads')
  const { execFileSync } = require('node:child_process') as typeof import('node:child_process')
  const folder = mkdtempSync(join(tmpdir(), 'outside-'))
  try {
    const file = join(folder, '-tool; x.command')
    writeFileSync(file, 'echo')
    fromOutside(file)
    const mark = execFileSync('/usr/bin/xattr', ['-p', 'com.apple.quarantine', file], { encoding: 'utf8' })
    assert.match(mark, /^0081;[0-9a-f]+;Shikaki;/)
    fromOutside(join(folder, 'missing'))
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})
