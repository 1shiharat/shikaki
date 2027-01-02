import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
const extra = process.env.PRIVATE_TERMS_FILE
const terms = [
  process.cwd(),
  fs.realpathSync('.'),
  ...(extra ? fs.readFileSync(extra, 'utf8').split(/\r?\n/) : [])
].filter(Boolean)
const needles = [...new Set(terms)].flatMap((term) => [Buffer.from(term), Buffer.from(term, 'utf16le')])
function localDetails(file, bytes) {
  for (const needle of needles) if (bytes.includes(needle)) throw Error('Review local identifier in ' + file)
}
export function inspectSource(file, bytes) {
  localDetails(file, bytes)
  if (/\.png$/i.test(file)) {
    assert.equal(bytes.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', file)
    let offset = 8,
      end = false
    while (offset < bytes.length && !end) {
      const type = bytes.toString('ascii', offset + 4, offset + 8)
      assert.match(type, /^(IHDR|PLTE|IDAT|IEND|cHRM|bKGD|sRGB|gAMA|pHYs|tRNS)$/, file)
      end = type === 'IEND'
      offset += 12 + bytes.readUInt32BE(offset)
    }
    assert.ok(end && offset === bytes.length, file)
  }
  if (/\.jpe?g$/i.test(file)) {
    assert.equal(bytes.readUInt16BE(0), 0xffd8, file)
    assert.equal(bytes.readUInt16BE(bytes.length - 2), 0xffd9, file)
    for (let i = 2; i < bytes.length - 1; i++) {
      if (bytes[i] !== 255) continue
      const marker = bytes[++i]
      if (marker === 0xe0)
        assert.ok(
          bytes.readUInt16BE(i + 1) === 16 && bytes.toString('ascii', i + 3, i + 8) === 'JFIF\0',
          file
        )
      else assert.ok((marker < 0xe1 || marker > 0xef) && marker !== 0xfe, file)
      if (marker === 0xd9) assert.equal(i, bytes.length - 1, file)
    }
  }
  if (file.endsWith('.svg')) assert.doesNotMatch(bytes.toString(), /<(?:metadata|script|image)\b/i, file)
}
export async function inspectPackage(root) {
  const asar = createRequire(import.meta.url)('@electron/asar')
  for (const file of fs.readdirSync(root, { recursive: true })) {
    const name = path.join(root, file)
    if (!fs.lstatSync(name).isFile()) continue
    if (file.endsWith('app.asar')) {
      const notice = fs.readFileSync('LICENSE', 'utf8').match(/^Copyright .+$/m)[0]
      for (const f of ['dist/app.js', 'dist/shared/identity.js', 'LICENSE']) {
        // The archive looks a file up by the separators of the system it is built on.
        assert.ok(asar.extractFile(name, path.normalize(f)).includes(notice), f)
      }
      const author = JSON.parse(asar.extractFile(name, 'package.json').toString()).author
      assert.ok(author && notice.endsWith(author), 'Author')
    }
    let carry = Buffer.alloc(0)
    const overlap = Math.max(...needles.map((x) => x.length))
    for await (const b of fs.createReadStream(name, { highWaterMark: 1024 * 1024 })) {
      const bytes = Buffer.concat([carry, b])
      localDetails(file, bytes)
      carry = bytes.subarray(-overlap)
    }
  }
}
