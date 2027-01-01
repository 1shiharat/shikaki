/**
 * Writes the two pages of the public website from scripts/site.html.
 *
 *   node scripts/site.mjs --write   write site/index.html and site/ja.html
 *   node scripts/site.mjs           check that both are current
 *
 * In the template, {{Japanese||English}} picks a language, {{icon name}} places a Lucide icon,
 * and {{version}}, {{copyright}}, {{lang}} are filled in.
 *
 * The pages use a small part of LINE Seed JP. A new character needs new font files:
 *
 *   node scripts/site.mjs --characters > characters.txt
 *   pyftsubset LINESeedJP-Bold.ttf --text-file=characters.txt --flavor=woff2 \
 *     --layout-features='kern,liga,palt' --output-file=site/bold.woff2
 */
import fs from 'node:fs'
import assert from 'node:assert/strict'

const source = fs.readFileSync('scripts/site.html', 'utf8')
const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'))
const [copyright] = fs.readFileSync('LICENSE', 'utf8').match(/^Copyright .+$/m)
const covered = 'scripts/site-characters.txt'

async function symbol(name) {
  const { __iconData } = await import('../node_modules/lucide-react/dist/esm/icons/' + name + '.mjs')
  assert.ok(__iconData?.node, name)
  const shapes = __iconData.node.map(([tag, attributes]) => {
    const list = Object.entries(attributes)
      .filter(([key]) => key !== 'key')
      .map(([key, value]) => ` ${key}="${value}"`)
    return `<${tag}${list.join('')} />`
  })
  return `<symbol id="i-${name}" viewBox="0 0 24 24">${shapes.join('')}</symbol>`
}
const names = [...new Set([...source.matchAll(/\{\{icon ([a-z\d-]+)\}\}/g)].map((match) => match[1]))].sort()
const sprite = `<svg class="sprite" aria-hidden="true">${(await Promise.all(names.map(symbol))).join('')}</svg>`

function page(lang) {
  const html = source
    .replace(/\{\{icon ([a-z\d-]+)\}\}/g, '<svg class="i" aria-hidden="true"><use href="#i-$1" /></svg>')
    .replaceAll('{{sprite}}', () => sprite)
    .replaceAll('{{version}}', () => version)
    .replaceAll('{{copyright}}', () => copyright)
    .replaceAll('{{lang}}', () => lang)
    .replace(/\{\{([^{}]*?)\|\|([^{}]*?)\}\}/g, (_, ja, en) => (lang === 'ja' ? ja : en))
  assert.doesNotMatch(html, /\{\{|\}\}/, 'Unfilled part in scripts/site.html')
  return html
}
const pages = { 'site/index.html': page('en'), 'site/ja.html': page('ja') }
const used = [...new Set(Object.values(pages).join('').replace(/\s/g, ' '))].sort().join('')

if (process.argv.includes('--characters')) {
  process.stdout.write(used)
} else {
  if (process.argv.includes('--write')) {
    for (const [file, html] of Object.entries(pages)) fs.writeFileSync(file, html)
  }
  for (const [file, html] of Object.entries(pages))
    assert.ok(fs.readFileSync(file, 'utf8') === html, 'Run node scripts/site.mjs --write for ' + file)
  const drawn = new Set(fs.readFileSync(covered, 'utf8'))
  const missing = [...used].filter((character) => !drawn.has(character))
  assert.deepEqual(missing, [], 'Draw these characters into the fonts and update ' + covered)
  console.log('Website checked', used.length, 'characters')
}
