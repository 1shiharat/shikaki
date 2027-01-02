import { inspectPackage } from './privacy.mjs'
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const asar = createRequire(import.meta.url)('@electron/asar')

function machine(file, architecture) {
  const header = Buffer.alloc(4096)
  const fd = fs.openSync(file, 'r')
  try {
    fs.readSync(fd, header)
  } finally {
    fs.closeSync(fd)
  }
  const offset = header.readUInt32LE(60)
  assert.equal(header.readUInt32LE(offset), 0x4550, file)
  assert.equal(header.readUInt16LE(offset + 4), architecture === 'x64' ? 0x8664 : 0xaa64, file)
}
// Thin Mach-O files only. The CPU type follows the 64-bit magic number.
function machO(file, architecture) {
  const header = Buffer.alloc(8)
  const fd = fs.openSync(file, 'r')
  try {
    fs.readSync(fd, header)
  } finally {
    fs.closeSync(fd)
  }
  assert.equal(header.readUInt32LE(0), 0xfeedfacf, file)
  assert.equal(header.readUInt32LE(4), architecture === 'x64' ? 0x01000007 : 0x0100000c, file)
}
export function inspect(root, platform, arch) {
  const resources = path.join(root, platform === 'darwin' ? 'Shikaki.app/Contents/Resources' : 'resources')
  const archive = path.join(resources, 'app.asar')
  assert.ok(fs.statSync(archive).size < 150 * 1024 * 1024, 'Unexpected archive size')
  const modules = []
  const entries = asar.listPackage(archive).map((p) => p.slice(1).replaceAll('\\', '/'))
  for (const file of entries) {
    assert.match(
      file,
      /^(?:(?:node_modules|dist|examples)(?:\/|$)|(?:package\.json|LICENSE|LLAMA_LICENSE|MODEL_LICENSE|THIRD_PARTY_NOTICES\.md|DEPENDENCIES\.md)$)/
    )
    assert.doesNotMatch(file, /\.(?:gguf|dylib|exe|dll|pdb)$|^dist\/dictate$/i)
    if (file.endsWith('.node')) modules.push(file)
  }
  const needed = [
    'main/main.js',
    'preload/preload.js',
    'preload/page.js',
    'preload/chords.js',
    'preload/notes.js',
    'preload/looks.js'
  ]
  for (const file of [
    ...needed,
    'looks.js',
    'notes.js',
    'notesInside.js',
    'notes.html',
    'panel.js',
    'panel.html'
  ].map((x) => 'dist/' + x))
    assert.ok(entries.includes(file), file)
  for (const file of fs.readdirSync(resources, { recursive: true })) assert.doesNotMatch(file, /\.gguf$/i)
  if (platform === 'win32') {
    const expected = ['conpty.node', 'conpty_console_list.node'].map(
      (x) => 'node_modules/node-pty/prebuilds/win32-' + arch + '/' + x
    )
    assert.deepEqual(modules.sort(), expected)
    for (const file of fs.readdirSync(root, { recursive: true })) {
      assert.doesNotMatch(file, /\.dylib$|(?:^|[\\/])dictate$/i)
      assert.doesNotMatch(file, /(?:d3dcompiler_47|dxil|dxcompiler|ggml-rpc|mtmd)\.dll$/i)
      if (/\.(?:dll|node|exe)$/i.test(file)) machine(path.join(root, file), arch)
    }
    assert.ok(fs.existsSync(path.join(resources, 'runtime/bin/llama-completion.exe')))
  } else assert.ok(modules.length === 1 && modules[0].endsWith('/pty.node'))
  if (platform === 'darwin') {
    const terminal = path.join(archive + '.unpacked', path.dirname(modules[0]))
    for (const file of ['pty.node', 'spawn-helper']) machO(path.join(terminal, file), arch)
    machO(path.join(resources, 'runtime/bin/llama-completion'), arch)
    machO(path.join(root, 'Shikaki.app/Contents/MacOS/Shikaki'), arch)
  }
  console.log('Package checked', platform, arch, entries.length, 'entries')
}
const cpu = { 1: 'x64', 3: 'arm64' }
export default async function afterPack({ appOutDir, electronPlatformName, arch: requested }) {
  const [os, arch] = process.env.NATIVE_TARGET.split('-')
  assert.equal(os, electronPlatformName)
  assert.equal(arch, cpu[requested], 'Build one architecture at a time')
  // Do not redistribute optional DirectX compiler/validator binaries.
  if (os === 'win32') {
    for (const name of ['d3dcompiler_47.dll', 'dxil.dll', 'dxcompiler.dll']) {
      fs.rmSync(path.join(appOutDir, name), { force: true })
    }
  }
  inspect(appOutDir, os, arch)
  await inspectPackage(appOutDir)
}
