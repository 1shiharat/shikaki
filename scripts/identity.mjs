import fs from 'node:fs'
import assert from 'node:assert/strict'
const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '')
const copyright = read('LICENSE').match(/^Copyright \(c\) \d{4} (.+)$/m)
assert.ok(copyright, 'Missing MIT copyright')
const [notice, author] = copyright
assert.doesNotMatch(author, /[@<>\n]/)
const pkg = JSON.parse(read('package.json'))
function sync(file, text) {
  if (process.argv.includes('--write')) fs.writeFileSync(file, text)
  else assert.equal(read(file) === text, true, 'Run npm run identity for ' + file)
}
function replace(file, pattern, value) {
  const source = read(file)
  assert.ok(pattern.test(source), file)
  sync(
    file,
    source.replace(pattern, () => value)
  )
}
replace('package.json', /"author": "[^"]+"/, '"author": ' + JSON.stringify(author))
replace('electron-builder.yml', /^copyright:.+$/m, 'copyright: ' + JSON.stringify(notice))
for (const file of ['README.md', 'README.ja.md', 'docs/tour/index.html', 'docs/tour/ja.html']) {
  replace(file, /Copyright \(c\) [^<\r\n]+/, notice)
}
const policy = 'docs/CODE_SIGNING.md'
const person = author.split(' and ')[0]
replace(policy, /^Author, reviewer and approver — .+$/m, 'Author, reviewer and approver — ' + person)
const privacy = read(policy)
  .split('## Installation and privacy\n')[1]
  ?.split('## External services')[0]
  ?.trim()
assert.ok(privacy && privacy.includes('Shikaki'))
sync('docs/INSTALL.txt', '\ufeff' + privacy + '\n\n' + read('LICENSE'))
sync(
  'shared/identity.ts',
  "// Generated from LICENSE and package.json by npm run identity.\nexport const copyright = '" +
    notice.replaceAll("'", "\\'") +
    "'\nexport const release = '" +
    pkg.version +
    "'\n"
)
