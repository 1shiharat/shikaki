import fs from 'node:fs'
const read = (path) => fs.readFileSync(path, 'utf8')
// They arrive as part of the app and not as packages.
const bundled = ['node_modules/electron', 'node_modules/pdfjs-dist']
const list = Object.entries(JSON.parse(read('package-lock.json')).packages).filter(
  ([key, x]) => key && !x.link && (!x.dev || bundled.includes(key))
)
let result = '# Runtime licenses / 依存ライセンス\n'
for (const [dir, pkg] of list) {
  const name = dir.split('node_modules/').at(-1)
  result += '\n## ' + name + ' ' + pkg.version + ' · ' + pkg.license + '\n\n'
  const license = fs.readdirSync(dir).find((file) => /^licen[cs]e(\.(md|txt|mit))?$/i.test(file))
  if (license) result += '' + read(dir + '/' + license).trim() + '\n'
  else if (name === 'qrcode-generator')
    result += read('LICENSE').replace(/^Copyright .*$/m, 'Copyright (c) 2009 Kazuhiko Arase') + '\n'
  else if (name.startsWith('@uiw/')) result += read('scripts/uiw-LICENSE') + '\n'
  else {
    const md = read(dir + '/README.md'),
      start = md.lastIndexOf('Copyright (c)')
    if (start < 0) throw Error(name)
    result += md.slice(start).trim() + '\n'
  }
  if (name === 'pdfjs-dist') result += '\n### CMap\n\n' + read(dir + '/cmaps/LICENSE').replace(/[ \t]+$/gm, '').trim() + '\n'
}
if (process.argv.includes('--check')) {
  if (read('DEPENDENCIES.md').replaceAll('\r\n', '\n') !== result.replaceAll('\r\n', '\n'))
    throw Error('Refresh DEPENDENCIES.md')
} else fs.writeFileSync('DEPENDENCIES.md', result)
