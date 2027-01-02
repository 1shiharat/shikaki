import { parentPort, workerData } from 'node:worker_threads'
import * as fs from 'node:fs'
import * as path from 'node:path'
const { root, q, content } = workerData
const ends: string[] | undefined = workerData.ends
const query = q.toLowerCase()
const hits: { file: string; line?: number; text?: string }[] = []
function walk(folder: string) {
  for (const f of fs.readdirSync(path.join(root, folder), { withFileTypes: true })) {
    if (hits.length >= 100) return
    if (f.isSymbolicLink() || ['.git', 'node_modules'].includes(f.name)) continue
    const file = folder + f.name,
      full = path.join(root, file)
    try {
      if (f.isDirectory()) walk(file + '/')
      else if (f.isFile() && (!ends || ends.some((x) => file.toLowerCase().endsWith(x)))) {
        if (!content) {
          if (file.toLowerCase().includes(query)) hits.push({ file })
          continue
        }
        const stat = fs.lstatSync(full)
        if (
          !stat.isFile() ||
          stat.size > 2000000 ||
          !stat.size ||
          fs.realpathSync(full) !== path.resolve(fs.realpathSync(root), file)
        )
          continue
        const body = fs.readFileSync(full, 'utf8')
        if (body.includes('\0')) continue
        for (const [index, text] of body.split(/\r?\n/).entries()) {
          const pos = text.toLowerCase().indexOf(query)
          if (
            workerData.symbol &&
            !/^\s*(?:(?:pub|export|default|async|abstract|static|public|private)\s+)*(?:fn|function|const|var|let|def|class|interface|enum|type|struct|trait|func|module)\s+[\w$]+/.test(
              text
            )
          )
            continue
          if (pos >= 0)
            hits.push({ file, line: index + 1, text: text.slice(Math.max(0, pos - 35), pos + 110) })
          if (hits.length >= 100) return
        }
      }
    } catch {
      continue // A file may disappear after enumeration.
    }
  }
}
if (workerData.list) {
  const files = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((f) => f.name !== '.git' && !f.isSymbolicLink() && (f.isDirectory() || f.isFile()))
    .map((f) => ({ name: f.name, dir: f.isDirectory() }))
  files.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name))
  parentPort!.postMessage(files)
} else {
  walk('')
  parentPort!.postMessage(hits)
}
