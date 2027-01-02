const { native } = require('./fixtures.ts') as { native: (file: string, text: string) => string }
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
/** A `gh` that answers from a file next to it, so that no request leaves this computer. */
exports.ghDouble = function ghDouble(dir: string, answers: Record<string, unknown> = {}) {
  fs.mkdirSync(dir, { recursive: true })
  const file = path.join(dir, 'gh.json')
  const log = path.join(dir, 'gh.log')
  const callLog = path.join(dir, 'gh.calls.log')
  const script = `#!${process.execPath}
const fs = require('fs')
const args = process.argv.slice(2)
const hasStdin = args.some((a, i) => a === '--input' && args[i + 1] === '-')
const input = hasStdin ? fs.readFileSync(0, 'utf8') : ''
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + '\\n')
fs.appendFileSync(${JSON.stringify(callLog)}, JSON.stringify({ args, input }) + '\\n')
const known = JSON.parse(fs.readFileSync(${JSON.stringify(file)}, 'utf8'))
if (known.fail !== undefined) {
  console.error(String(known.fail))
  process.exit(1)
}
const has = (k) => Object.prototype.hasOwnProperty.call(known, k)
const pick = (keys) => {
  for (const k of keys) if (has(k)) return known[k]
  return undefined
}
const [kind, verb, number] = args
let answer
if (kind === 'api') {
  const valued = new Set([
    '--hostname',
    '--method',
    '-X',
    '-f',
    '-F',
    '--raw-field',
    '--field',
    '--input',
    '-H',
    '--header',
    '-q',
    '--jq',
    '-p',
    '--preview'
  ])
  let endpoint = ''
  let method = ''
  let query = ''
  for (let i = 1; i < args.length; i++) {
    const a = args[i]
    if (valued.has(a)) {
      const v = args[++i] ?? ''
      if (a === '--method' || a === '-X') method = v.toUpperCase()
      if ((a === '-f' || a === '-F' || a === '--raw-field' || a === '--field') && v.startsWith('query='))
        query = v.slice(6)
      continue
    }
    if (!a.startsWith('-') && !endpoint) endpoint = a
  }
  if (endpoint === 'graphql') {
    const keys = []
    const op = query.match(/(?:query|mutation)\\s+(\\w+)/)?.[1]
    if (op) keys.push('api graphql ' + op)
    for (const name of ['addPullRequestReviewThreadReply', 'unresolveReviewThread', 'resolveReviewThread']) {
      if (new RegExp('\\\\b' + name + '\\\\b').test(query)) keys.push('api graphql ' + name)
    }
    keys.push('api graphql')
    answer = pick(keys)
  } else {
    const resolved = method || (hasStdin || args.includes('-f') || args.includes('-F') ? 'POST' : 'GET')
    answer = pick(['api ' + resolved + ' ' + endpoint, 'api ' + endpoint, 'api'])
  }
} else if (kind === 'run' && verb === 'view') {
  const jobIndex = args.findIndex((a) => a === '--job' || a === '-j')
  const job = jobIndex >= 0 ? args[jobIndex + 1] : ''
  const runId = /^[0-9]+$/.test(number ?? '') ? number : ''
  const keys = []
  if (runId && job) keys.push('run view ' + runId + ' --job ' + job)
  if (runId) keys.push('run view ' + runId)
  keys.push('run view')
  answer = pick(keys)
} else {
  const key =
    verb !== 'list'
      ? kind + ' ' + verb + (/^[0-9]+$/.test(number) ? ' ' + number : '')
      : kind === 'issue'
        ? 'issues'
        : args.includes('--search')
          ? 'reviews'
          : args.includes('--author')
            ? 'mine'
            : 'open'
  answer = known[key]
}
if (answer === undefined) {
  console.error('no pull requests found')
  process.exit(1)
}
if (
  typeof answer === 'object' &&
  answer !== null &&
  typeof answer.fail === 'string' &&
  Object.keys(answer).length === 1
) {
  console.error(answer.fail)
  process.exit(1)
}
if (
  typeof answer === 'object' &&
  answer !== null &&
  typeof answer.text === 'string' &&
  Object.keys(answer).length === 1
) {
  process.stdout.write(answer.text)
  process.exit(0)
}
if (typeof answer === 'string') {
  if (kind === 'run' && (args.includes('--log-failed') || args.includes('--log'))) {
    process.stdout.write(answer)
    process.exit(0)
  }
  console.error(answer)
  process.exit(1)
}
console.log(JSON.stringify(answer))
`
  native(path.join(dir, 'gh'), script)
  const say = (next: Record<string, unknown>) => fs.writeFileSync(file, JSON.stringify(next))
  say(answers)
  return {
    say,
    asked: () =>
      fs.existsSync(log)
        ? fs
            .readFileSync(log, 'utf8')
            .trim()
            .split('\n')
            .filter(Boolean)
            .map((x) => JSON.parse(x) as string[])
        : [],
    calls: () =>
      fs.existsSync(callLog)
        ? fs
            .readFileSync(callLog, 'utf8')
            .trim()
            .split('\n')
            .filter(Boolean)
            .map((x) => JSON.parse(x) as { args: string[]; input: string })
        : []
  }
}
