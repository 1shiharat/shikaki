import { looksSecretValue, MASK, SECRET_FLAG_RE, type ServerPlan } from './servers'

/** Too common to be a secret, and too short to be found without tearing other words apart. */
const common =
  /^(?:true|false|yes|no|on|off|none|null|info|debug|warn|error|production|development|\d{1,5})$/i
const wordOf = (value: string) => value.replace(/^(?:bearer|basic|token)\s+/i, '')

const secretWords = ['key', 'token', 'secret', 'pass', 'pwd', 'auth', 'cred', 'cookie', 'jwt']
const secretEnds = ['pat', 'pw', 'pin', 'sk', 'dsn'].map((x) => '(?:^|[_-])' + x + '(?:[_-]|$)')
const secretName = RegExp([...secretWords, 'private', 'session', ...secretEnds].join('|'), 'i')
/**
 * Whether a value is a setting and no key: then the person is shown it, as it can change what runs or where
 * things go, and it is not hidden wherever its word happens to turn up.
 */
export function ordinary(name: string, value: string) {
  if (secretName.test(name) || looksSecretValue(value)) return false
  if (/^[\w+/=]{10,}$/.test(value) && /\d/.test(value) && /[a-z]/i.test(value)) return false
  return !pieces(value).length && !value.split(/[\s=]+/).some(looksSecretValue)
}
/** What is secret inside an address or a line of settings, such as the password of a database. */
function pieces(value: string): string[] {
  const named = value
    .split(/[;&\s]+/)
    .map((x) => x.split('='))
    .flatMap(([name, ...rest]) => (rest.length && secretName.test(name) ? [rest.join('=')] : []))
  try {
    const url = new URL(value)
    const asked = [...url.searchParams].flatMap(([name, x]) => (ordinary(name, x) ? [] : [x]))
    const user = ordinary('', url.username) ? '' : url.username
    return [...named, url.password, user, ...asked].filter(Boolean)
  } catch {
    return named
  }
}
/** The two halves of a name and a password, which a server may tell apart. */
function basic(value: string): string[] {
  try {
    const pair = atob(/^basic\s+([\w+/=-]+)$/i.exec(value)?.[1] ?? '')
    const colon = pair.indexOf(':')
    return colon < 0 ? [] : [pair, pair.slice(colon + 1)]
  } catch {
    return []
  }
}
/** Everything in a plan that no AI may see, so that it can also be found where a server repeats it. */
export function secretsOf(plan: ServerPlan): string[] {
  const found: string[] = []
  const address = (value: string) => {
    try {
      const url = new URL(value)
      found.push(...url.searchParams.values(), url.search.slice(1), url.password)
      found.push(...url.pathname.split('/').filter(looksSecretValue))
    } catch {
      return // Not an address.
    }
  }
  if (plan.kind === 'url') {
    address(plan.url)
    for (const value of Object.values(plan.headers)) found.push(value, wordOf(value), ...basic(value))
  } else {
    for (const [name, value] of Object.entries(plan.env))
      if (!ordinary(name, value)) found.push(value, ...pieces(value), ...basic(value))
    plan.args.forEach((arg, n) => {
      const before = plan.args[n - 1] ?? ''
      const [left, ...rest] = arg.split('=')
      const right = rest.join('=')
      if (before.startsWith('-') && !before.includes('=') && SECRET_FLAG_RE.test(before)) found.push(arg)
      if (/^(?:-H|--header)$/.test(before)) {
        const value = arg.slice(arg.indexOf(':') + 1).trim()
        found.push(value, wordOf(value), ...basic(value))
      }
      if (right && (SECRET_FLAG_RE.test(left) || looksSecretValue(right))) found.push(right)
      if (looksSecretValue(arg)) found.push(arg)
      address(arg)
      address(right)
    })
  }
  const forms = found.flatMap((x) => [x, encodeURIComponent(x), decoded(x), JSON.stringify(x).slice(1, -1)])
  return [...new Set(forms.map((x) => x.trim()))]
    .filter((x) => x.length >= 4 && !common.test(x))
    .sort((a, b) => b.length - a.length)
}
function decoded(value: string) {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}
const keyLike =
  /\b(?:sk-|pk-|rk-|gh[pousr]_|github_pat_|glpat-|xox[baprs]-|AIza|AKIA|ASIA|npm_|pypi-|hf_)[A-Za-z0-9_-]{8,}/g
/** Words joined by dots. They begin only where a run begins, as looking from every letter takes forever. */
const dotted = /(?<![\w-])[\w-]+(?:\.[\w-]+){2,}/g
function signed(chain: string) {
  const parts = chain.split('.')
  for (let n = 0; n + 2 < parts.length; n++) {
    const from = parts[n].search(/\beyJ[\w-]{10}/)
    if (from < 0 || parts[n + 1].length < 10 || parts[n + 2].length < 10) continue
    parts[n] = parts[n].slice(0, from) + MASK
    parts[n + 1] = parts[n + 2] = ''
    n += 2
  }
  return parts.join('.').replaceAll(MASK + '..', MASK)
}
/** What somebody types can hold a key nobody knows of yet. Words that look like one are left out. */
export const unknownKeys = (text: string) =>
  text.replace(/[^\s"'`<>()]{24,}/g, (x) => (looksSecretValue(x) ? MASK : x))
/** Takes the secrets out of a text, and whatever else in it has the form of a known kind of key. */
export function hide(text: string, secrets: string[]) {
  let clean = text
  for (const secret of secrets) clean = clean.replaceAll(secret, MASK)
  return clean.replace(keyLike, MASK).replace(dotted, signed)
}
/** What a server said, without its own secrets, before any AI reads it. */
export const unkeyed = (plan: ServerPlan, text: string) => hide(text, secretsOf(plan))
