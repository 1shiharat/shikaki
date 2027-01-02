import { execFileSync } from 'node:child_process'
import { existsSync, statSync, rmSync } from 'node:fs'
import { build } from 'esbuild'
import { copyFileSync, mkdirSync, globSync } from 'node:fs'
for (const folder of ['main', 'server', 'core', 'shared', 'preload'])
  rmSync('dist/' + folder, { recursive: true, force: true })
mkdirSync('dist', { recursive: true })
if (
  process.platform === 'darwin' &&
  (!existsSync('dist/dictate') ||
    ['main/dictate.m', 'main/Voice.plist'].some(
      (f) => statSync(f).mtimeMs > statSync('dist/dictate').mtimeMs
    ))
) {
  execFileSync('/usr/bin/clang', [
    '-fobjc-arc',
    '-arch',
    'arm64',
    '-arch',
    'x86_64',
    '-mmacosx-version-min=13.0',
    '-framework',
    'Foundation',
    '-framework',
    'Speech',
    '-framework',
    'AVFoundation',
    '-Wl,-sectcreate,__TEXT,__info_plist,main/Voice.plist',
    'main/dictate.m',
    '-o',
    'dist/dictate'
  ])
}
if (process.platform === 'darwin') {
  execFileSync('/usr/bin/clang', [
    '-fobjc-arc',
    '-arch',
    'arm64',
    '-arch',
    'x86_64',
    '-mmacosx-version-min=13.0',
    '-framework',
    'AppKit',
    'main/updates/replace.m',
    '-o',
    'dist/shikaki-update'
  ])
}
rmSync('dist/channel.json', { force: true })
if (process.env.SHIKAKI_UPDATE_CONFIG) {
  const { readFileSync, writeFileSync } = await import('node:fs')
  const source = JSON.parse(readFileSync(process.env.SHIKAKI_UPDATE_CONFIG, 'utf8'))
  const url = new URL(source.url)
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^MCowBQYDK2VwAyEA[A-Za-z0-9+/]{43}=$/.test(source.publicKey)
  )
    throw Error('Invalid update channel')
  writeFileSync('dist/channel.json', JSON.stringify({ url: source.url, publicKey: source.publicKey }))
}
await build({
  entryPoints: globSync('{main,preload,shared,server,core}/**/*.ts').filter(
    (x) => !/knowledge[\\/](?:reader|read|pdf)\.ts$/.test(x)
  ),
  platform: 'node',
  format: 'cjs',
  outbase: '.',
  outdir: 'dist'
})
// pdf.js is large and mostly draws. Only the part that reads text is built in.
await build({
  entryPoints: ['main/knowledge/reader.ts'],
  platform: 'node',
  format: 'cjs',
  bundle: true,
  minify: true,
  outfile: 'dist/main/knowledge/reader.js',
  define: { 'import.meta.url': 'here' },
  banner: { js: "const here = require('node:url').pathToFileURL(__filename).href;" }
})
cpSync('node_modules/pdfjs-dist/cmaps', 'dist/main/knowledge/cmaps', { recursive: true })
cpSync('server/legacy', 'dist/server/legacy', { recursive: true })
copyFileSync('renderer/index.html', 'dist/index.html')
await build({
  entryPoints: ['renderer/app.tsx'],
  loader: { '.txt': 'text' },
  bundle: true,
  minify: true,
  outdir: 'dist',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' }
})

await build({
  entryPoints: { mobile: 'mobile/index.tsx', quick: 'mobile/quick.tsx' },
  loader: { '.txt': 'text' },
  outdir: 'dist',
  bundle: true,
  minify: true,
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' }
})
// Put into pages by the main process, so each has to be one file that needs nothing else.
await build({
  entryPoints: { looks: 'renderer/looks/page.ts', notesInside: 'renderer/notes/inside/page.ts' },
  outdir: 'dist',
  bundle: true,
  minify: true,
  format: 'iife'
})
// What lies over a page: the layer in which notes are written, and the panel that changes how it looks.
await build({
  entryPoints: { notes: 'renderer/notes/index.tsx', panel: 'renderer/looks/panel/index.tsx' },
  loader: { '.txt': 'text' },
  outdir: 'dist',
  bundle: true,
  minify: true,
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' }
})
copyFileSync('renderer/notes/index.html', 'dist/notes.html')
copyFileSync('renderer/looks/panel/index.html', 'dist/panel.html')
copyFileSync('mobile/index.html', 'dist/mobile.html')
copyFileSync('mobile/quick.html', 'dist/quick.html')

import { cpSync } from 'node:fs'
