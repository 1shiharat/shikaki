import { cssLanguage } from '@codemirror/lang-css'
import { htmlLanguage } from '@codemirror/lang-html'
import { javascriptLanguage, jsxLanguage, tsxLanguage, typescriptLanguage } from '@codemirror/lang-javascript'
import { jsonLanguage } from '@codemirror/lang-json'
import { pythonLanguage } from '@codemirror/lang-python'
import { highlightCode, tagHighlighter, tags as t } from '@lezer/highlight'

export type Token = { text: string; kind: string }
const parsers = {
  js: javascriptLanguage,
  mjs: javascriptLanguage,
  cjs: javascriptLanguage,
  javascript: javascriptLanguage,
  jsx: jsxLanguage,
  ts: typescriptLanguage,
  mts: typescriptLanguage,
  typescript: typescriptLanguage,
  tsx: tsxLanguage,
  json: jsonLanguage,
  jsonc: jsonLanguage,
  py: pythonLanguage,
  python: pythonLanguage,
  css: cssLanguage,
  scss: cssLanguage,
  html: htmlLanguage,
  xml: htmlLanguage,
  svg: htmlLanguage,
  vue: htmlLanguage
}
/** The parts of code that have a color. The editor shares them with the conversation. */
export const codeParts = [
  { tag: [t.keyword, t.modifier, t.operatorKeyword, t.controlKeyword, t.definitionKeyword], class: 'key' },
  { tag: [t.string, t.special(t.string), t.regexp, t.attributeValue], class: 'string' },
  { tag: [t.number, t.bool, t.null, t.atom, t.unit, t.color], class: 'number' },
  { tag: [t.comment, t.meta], class: 'comment' },
  {
    tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.function(t.variableName))],
    class: 'name'
  },
  { tag: [t.typeName, t.className, t.tagName, t.namespace], class: 'type' },
  { tag: [t.propertyName, t.attributeName], class: 'field' }
]
const kinds = tagHighlighter(codeParts)
const keywords =
  /^(?:if|then|else|elif|fi|for|while|do|done|case|esac|in|function|func|fn|def|class|struct|enum|impl|trait|interface|type|let|var|val|const|mut|pub|public|private|protected|static|final|return|import|package|from|use|using|namespace|new|match|switch|break|continue|defer|go|async|await|try|catch|except|finally|throw|raise|with|as|is|not|and|or|end|begin|select|insert|update|delete|create|alter|drop|table|where|join|left|inner|on|group|order|by|limit|values|into|set|export|local|echo|sudo|cd)$/i
/** Languages without a parser still get strings, comments, numbers and common keywords. */
function rough(code: string, hash: boolean) {
  const out: Token[] = []
  const pattern =
    /(\/\/[^\n]*|\/\*[\s\S]*?\*\/|--[ \t][^\n]*|#[^\n]*)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|(\b\d[\w.]*\b)|([A-Za-z_]\w*)/g
  let at = 0
  const push = (text: string, kind = '') => text && out.push({ text, kind })
  for (const m of code.matchAll(pattern)) {
    if (m[1]?.startsWith('#') && !hash) continue
    push(code.slice(at, m.index))
    push(m[0], m[1] ? 'comment' : m[2] ? 'string' : m[3] ? 'number' : keywords.test(m[0]) ? 'key' : '')
    at = m.index + m[0].length
  }
  push(code.slice(at))
  return out
}
const prose = new Set(['', 'text', 'txt', 'plain', 'plaintext', 'markdown', 'md', 'log', 'output', 'console'])
const hashed = new Set([
  'sh',
  'bash',
  'zsh',
  'shell',
  'yaml',
  'yml',
  'toml',
  'ini',
  'rb',
  'ruby',
  'r',
  'makefile',
  'dockerfile',
  'env',
  'conf',
  'perl',
  'elixir',
  'graphql'
])
/** Split code into colored parts. Very long code stays plain so the window never stalls. */
export function highlight(code: string, language: string): Token[] {
  const name = language
    .trim()
    .split(/[\s:{,]/)[0]
    .toLowerCase()
  if (prose.has(name) || code.length > 60000) return [{ text: code, kind: '' }]
  if (name === 'diff' || name === 'patch')
    return code.split(/(?<=\n)/).map((text) => ({
      text,
      kind: text[0] === '+' ? 'plus' : text[0] === '-' ? 'minus' : text[0] === '@' ? 'comment' : ''
    }))
  if (!Object.hasOwn(parsers, name)) return rough(code, hashed.has(name))
  const out: Token[] = []
  highlightCode(
    code,
    parsers[name as keyof typeof parsers].parser.parse(code),
    kinds,
    (text, kind) => out.push({ text, kind }),
    () => out.push({ text: '\n', kind: '' })
  )
  return out
}
