import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
export function sources() {
  if (fs.existsSync('.git'))
    return execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
      maxBuffer: 8e6
    })
      .toString()
      .split('\0')
      .filter(Boolean)
  const ignored = new Set(['node_modules', 'dist', 'out', 'runtime', 'tmp'])
  const files = []
  function walk(dir) {
    for (const entry of fs.readdirSync(dir || '.', { withFileTypes: true })) {
      if (!dir && entry.isDirectory() && ignored.has(entry.name)) continue
      const name = dir + entry.name
      if (entry.isDirectory()) walk(name + '/')
      else if (entry.isFile()) files.push(name)
      else throw Error(name)
    }
  }
  walk('')
  return files.sort()
}
