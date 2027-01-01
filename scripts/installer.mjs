import { createRequire } from 'node:module'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
const require = createRequire(import.meta.url)
const pe = require('resedit')
const { release, copyright } = require('../dist/shared/identity.js')
const [cpu, dir] = process.argv.slice(2)
assert.ok(['x64', 'arm64'].includes(cpu))
const setup = 'Shikaki-' + release + '-windows-' + cpu + '.exe'
const app = (cpu === 'x64' ? 'win-unpacked' : 'win-arm64-unpacked') + '/Shikaki.exe'
const version = release.split('.').map(Number).concat(0)
for (const name of [setup, app]) {
  const exe = pe.NtExecutable.from(fs.readFileSync(path.join(dir, name)))
  const resources = pe.NtExecutableResource.from(exe)
  const [info] = pe.Resource.VersionInfo.fromEntries(resources.entries)
  const { productVersionMS: high, productVersionLS: low } = info.fixedInfo
  assert.deepEqual([high >>> 16, high & 65535, low >>> 16, low & 65535], version)
  const languages = info.getAllLanguagesForStringValues()
  assert.ok(languages.length > 0)
  for (const lang of languages) {
    const strings = info.getStringValues(lang)
    assert.equal(strings.ProductName, 'Shikaki')
    // The signed target uses the three-field string. Explorer can show a trailing zero on the app.
    assert.equal(strings.ProductVersion, name === setup ? release : version.join('.'))
    assert.equal(strings.LegalCopyright, copyright)
  }
}
console.log('PE product metadata verified for', setup)
