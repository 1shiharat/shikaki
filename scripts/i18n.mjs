import { parse } from '@babel/parser'
import { readFileSync, readdirSync } from 'node:fs'
import assert from 'node:assert/strict'
const keys = new Set()
const { outputFiles } = await (
  await import('esbuild')
).build({
  entryPoints: ['renderer/i18n.ts'],
  loader: { '.txt': 'text' },
  format: 'cjs',
  bundle: true,
  write: false
})
const ui = { exports: {} }
new Function('module', 'localStorage', 'document', 'navigator', outputFiles[0].text)(
  ui,
  {
    getItem(k) {
      return this[k]
    },
    setItem(k, v) {
      this[k] = v
    }
  },
  { documentElement: {} },
  { language: 'ja' }
)
const { langs, language, tr, statusLabel } = ui.exports
// A number may stand in both forms of a word that changes with it.
const vars = (s) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort()
for (const line of readFileSync('renderer/words.txt', 'utf8').trim().split('\n')) {
  const [key, ...values] = line.split('|')
  assert.equal(values.length, 9, key)
  assert.ok(!keys.has(key), key)
  keys.add(key)
  if (key !== 'git') assert.ok(new Set(values).size > 1, 'Untranslated ' + key)
  for (const [i, lang] of Object.keys(langs).entries()) {
    language(lang)
    assert.equal(tr(key), values[i], key + ' ' + lang)
    for (const code of ['completed', 'in_progress', 'SUCCESS', 'OPEN'])
      assert.notEqual(statusLabel(code), code)
  }
  for (const v of values) {
    assert.ok(v.trim(), key)
    assert.deepEqual(vars(v), vars(values[0]), key)
  }
}
const dynamic = new Set(
  'readyAI foundAI limitUnread missingAI oldAI unknownAI lead auditor provider command user interrupted empty permission allow allowAlways allowInChat allowSite approvePlan skipped queued running light dark contrast tool plan diff local failed question done cherryPick revert bisect questionMark requestWords deadlineRule yourRule noRequest ownStyleHelp ownSelfHelp ownWorkHelp ownPlanHelp'.split(
    ' '
  )
)
const known = new Set([
  'npx',
  'SSE',
  'Qwen2.5 Coder 0.5B · Q4_K_M · 469 MiB',
  'Shikaki',
  'Shikaki ·',
  'claude.ai · Claude Code ≥ 2.1.354',
  'Codex CLI ≥ 0.153.3',
  'API',
  'https://…',
  'GitHub PR',
  'URL',
  'CSV',
  'JSON',
  'HTTPS',
  'AI',
  'ms',
  's',
  'USD',
  '· stdio',
  'HTTP',
  'mcp-server --stdio',
  'https://example.org/mcp',
  'https://github.com/…/pull/12',
  'src/report/summary.ts',
  'src/…',
  '→ v',
  'v',
  'claude/opus',
  '(CSV)',
  'https://',
  'ACP / MCP',
  'localhost:',
  'localhost:3000',
  'example.com',
  'shikaki://join/…',
  'sbp_…',
  'Supabase',
  'Gateway',
  'Orbit',
  'esc',
  'Tab',
  '⌘ / Ctrl +',
  '* / {"name":"tool","arguments":{}}',
  '{"name":"tool","arguments":{}}'
])
function visit(node, file) {
  if (!node || typeof node !== 'object') return
  function literal(value) {
    const v = value.trim()
    if (/[\p{L}]/u.test(v) && !known.has(v)) throw Error(file + ' ' + node.loc.start.line + ' ' + v)
  }
  if (node.type === 'JSXText') literal(node.value)
  if (
    node.type === 'JSXAttribute' &&
    ['placeholder', 'title', 'aria-label', 'alt'].includes(node.name.name) &&
    node.value?.type === 'StringLiteral'
  )
    literal(node.value.value)
  if (node.type === 'JSXExpressionContainer' && node.expression.type === 'StringLiteral')
    literal(node.expression.value)
  if (node.type === 'CallExpression' && node.callee.name === 'tr') {
    const check = (v) => {
      if (v.type === 'StringLiteral') assert.ok(keys.has(v.value), v.value)
      if (v.type === 'ConditionalExpression') {
        check(v.consequent)
        check(v.alternate)
      }
    }
    check(node.arguments[0])
  }
  for (const v of Object.values(node)) if (v && typeof v === 'object') visit(v, file)
}
let src = ''
for (const file of readdirSync('renderer', { recursive: true }).filter(
  (f) => f.endsWith('.tsx') || f.endsWith('.ts')
)) {
  const text = readFileSync('renderer/' + file, 'utf8')
  src += text
  visit(parse(text, { sourceType: 'module', plugins: ['jsx', 'typescript'] }), file)
}
for (const file of readdirSync('mobile').filter((f) => f.endsWith('.tsx') || f.endsWith('.ts'))) {
  const text = readFileSync('mobile/' + file, 'utf8')
  src += text
  visit(parse(text, { sourceType: 'module', plugins: ['jsx', 'typescript'] }), 'mobile/' + file)
}
// The system part of the app gets its words from the window, named in one list.
src += readFileSync('shared/presence.ts', 'utf8')
for (const k of dynamic) assert.ok(keys.has(k), k)
for (const k of keys)
  assert.ok(
    dynamic.has(k) || new RegExp('(?:[\\x22\\x27]' + k + '[\\x22\\x27]|\\b' + k + '\\s*:)').test(src),
    'Unused ' + k
  )
console.log(keys.size, 'messages × 9 languages')
