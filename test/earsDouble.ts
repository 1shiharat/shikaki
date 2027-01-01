const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
/** Ears without a microphone. What is written into a file next to them counts as heard. */
exports.earsDouble = function earsDouble(dir: string) {
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, 'ears')
  const heard = path.join(dir, 'heard')
  const log = path.join(dir, 'told')
  fs.writeFileSync(heard, '')
  fs.writeFileSync(log, '')
  fs.writeFileSync(
    file,
    `#!${process.execPath}
const fs = require('fs')
const say = (line) => process.stdout.write(JSON.stringify(line) + '\\n')
const [mode, lang] = process.argv.slice(2)
if (mode !== '--listen') { console.log('dictated'); process.exit(0) }
let turn = 0, at = fs.readFileSync(${JSON.stringify(heard)}, 'utf8').length, open = true
fs.appendFileSync(${JSON.stringify(log)}, 'start ' + lang + '\\n')
say({ ready: true })
say({ turn: ++turn })
setInterval(() => {
  const all = fs.readFileSync(${JSON.stringify(heard)}, 'utf8')
  const lines = all.slice(at).split('\\n').slice(0, -1)
  for (const line of lines) {
    at += line.length + 1
    if (line.startsWith('{')) { const own = JSON.parse(line); if (open || own.error) say(own) }
    else if (open) say({ text: line, final: false })
  }
}, 15)
let typed = ''
process.stdin.on('data', (data) => {
  typed += data
  const lines = typed.split('\\n')
  typed = lines.pop()
  for (const word of lines) {
    fs.appendFileSync(${JSON.stringify(log)}, word + '\\n')
    open = word === 'on' || word === 'next'
    if (open) say({ turn: ++turn })
  }
})
process.stdin.on('end', () => { fs.appendFileSync(${JSON.stringify(log)}, 'gone\\n'); process.exit(0) })
`,
    { mode: 0o755 }
  )
  return {
    file,
    hear: (line: string | object) =>
      fs.appendFileSync(heard, (typeof line === 'string' ? line : JSON.stringify(line)) + '\n'),
    told: () => fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean)
  }
}
