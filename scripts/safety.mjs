import fs from 'node:fs'
const dictionary = new URL('./local-terms.mjs', import.meta.url)
const {
  privatePatterns = [],
  publicNames = [],
  publisherHosts = []
} = fs.existsSync(dictionary) ? await import(dictionary.href) : {}
const restricted = [
  ...privatePatterns,
  '\\.internal\\b',
  '\\.corp\\b',
  '/Users/[^/]+/',
  '[\\w-]+\\.appspot\\.com',
  '[\\w-]+\\.web\\.app',
  '[\\w-]+\\.run\\.app',
  '\\bproject[_-]?id["\\x27]?\\s*[:=]\\s*["\\x27][\\w-]+'
].join('|')
const secrets =
  /-----BEGIN (?:[A-Z ]+ )?PRIVATE KEY|(?:gh[pousr]_|sk-|AIza|AKIA|xox[baprs]-|github_pat_)[\w-]{16,}|(?:password|api[_-]?key|secret|token)["']?\s*[:=]\s*['"][\w+/_=-]{12,}['"]|:\/\/[^/\s:]+:[^/\s]+@|eyJ[a-zA-Z\d_-]{12,}\.[a-zA-Z\d_-]{14,}\.[a-zA-Z\d_-]{14,}/i
const hosts = new Set([
  'www.w3.org',
  'www.apache.org',
  'www.sourcelair.com',
  'www.growingwiththeweb.com',
  'github.com',
  'registry.npmjs.org',
  'huggingface.co',
  'codeload.github.com',
  'api.openai.com',
  'api.anthropic.com',
  'generativelanguage.googleapis.com',
  'openrouter.ai',
  'resource.openai.azure.com',
  'bedrock-runtime.us-east-1.amazonaws.com',
  'us-central1-aiplatform.googleapis.com',
  'api.groq.com',
  'api.mistral.ai',
  'api.deepseek.com',
  'api.x.ai',
  '127.0.0.1',
  'aka.ms',
  'localhost',
  'localhost.invalid',
  'example.org'
])
/** Names that belong to nobody (RFC 2606), and addresses that only exist within a network (RFC 1918). */
const nobody =
  /(?:^|\.)(?:example\.(?:com|net|org)|invalid|localhost|local)\.?$|^(?:0|10|127|192\.168|172\.(?:1[6-9]|2\d|3[01]))\.[\d.]+$/i
export function unsafe(file, value) {
  if (/(^|\/)(\.env|.*\.(pem|p12|key|pfx|jks)$|service.account)/i.test(file) || secrets.test(value))
    return true
  if (['docs/BRIEF.md', 'scripts/safety.mjs', 'package-lock.json'].includes(file)) return false
  // Only the public product name and public API reference paths are allowed here.
  // How the browser tells addresses apart is about the names themselves.
  const addresses = ['core/browser/address.ts', 'test/address.test.ts'].includes(file)
  const publicAdapters = file === 'docs/INTEGRATIONS.md' || file === 'shared/integrations/catalog.ts'
  const checked = publicAdapters
    ? publicNames.reduce(
        (text, name) => text.replaceAll(name, ''),
        value.replaceAll('https://gmail.googleapis.com/gmail/v1/users/me', '')
      )
    : addresses
      ? value.replace(/'(?:build|db|http:\/\/\w+)?\.internal[^']*'/g, "''")
      : value
  if (new RegExp(restricted, 'i').test(file + '\n' + checked)) return true
  const references = new Set(
    publicAdapters
      ? [
          'docs.slack.dev',
          'developer.nulab.com',
          'developers.google.com',
          'docs.github.com',
          'learn.microsoft.com',
          'developers.notion.com',
          'developer.chatwork.com',
          'www.rfc-editor.org',
          'slack.com',
          'github.com',
          'api.github.com',
          'accounts.google.com',
          'oauth2.googleapis.com',
          'www.googleapis.com',
          'gmail.googleapis.com',
          'graph.microsoft.com',
          'login.microsoftonline.com',
          'api.notion.com',
          'www.notion.so',
          'api.chatwork.com',
          'www.chatwork.com',
          'oauth.chatwork.com'
        ]
      : file === 'docs/HOSTING.md'
        ? ['www.xserver.ne.jp', 'openid.net', 'www.rfc-editor.org']
        : file === 'docs/DATABASES.md'
          ? ['dev.mysql.com', 'mariadb.com', 'mariadb.org', 'www.postgresql.org']
          : file === 'docs/COMPARISON.md'
            ? ['docs.github.com', 'coder.com']
            : []
  )
  if (['hosting/private/OidcProvider.php', 'test/hosting/issuer.php'].includes(file))
    for (const host of [
      'accounts.google.com',
      'oauth2.googleapis.com',
      'www.googleapis.com',
      'login.microsoftonline.com'
    ])
      references.add(host)
  // Where a person registers the app at Google. Only these files name the console.
  if (['shared/integrations/google.ts', 'docs/INTEGRATIONS.md', 'test/google.ts'].includes(file))
    references.add('console.cloud.google.com')
  if (file === 'docs/INTEGRATIONS.md') references.add('support.google.com')
  if (file === 'test/google.test.ts')
    for (const host of ['oauth2.googleapis.com', 'www.googleapis.com']) references.add(host)
  // Skills are brought from public repositories.
  if (file === 'main/skills/bring.ts')
    for (const host of ['api.github.com', 'raw.githubusercontent.com']) references.add(host)
  // Making a project at Supabase: one file holds the address that is asked, one the pages to open.
  if (['main/organization/management.ts', 'test/supabaseDouble.ts'].includes(file))
    references.add('api.supabase.com')
  if (['shared/organization/supabase.ts', 'docs/SERVER.md'].includes(file)) references.add('supabase.com')
  if (file === 'docs/LOGIN.md')
    for (const host of ['www.rfc-editor.org', 'developers.google.com', 'learn.microsoft.com', 'openid.net'])
      references.add(host)
  if (file === 'docs/AI_ACCOUNTS.md')
    for (const name of [
      'code.claude.com',
      'developers.openai.com',
      'github.com',
      'geminicli.com',
      'antigravity.google',
      'platform.claude.com',
      'www.anthropic.com',
      'openai.com',
      'support.google.com',
      'policies.google.com'
    ])
      references.add(name)
  // The stand-in for the official programs prints their sign-in pages.
  if (file === 'test/aiDouble.ts') for (const host of ['claude.com', 'auth.openai.com']) references.add(host)
  if (file === 'docs/SECURITY.md')
    for (const host of [
      'www.electronjs.org',
      'developers.openai.com',
      'code.claude.com',
      'ampcode.com',
      'aider.chat',
      'agentclientprotocol.com'
    ])
      references.add(host)
  if (file === 'docs/CODE_SIGNING.md')
    for (const name of ['policies.google.com', 'slack.com', 'nulab.com']) references.add(name)
  if (addresses)
    for (const host of [
      'www.google.com',
      'duckduckgo.com',
      'www.bing.com',
      'api.bing.com',
      '0x7f000001',
      '2130706433',
      '8.8.8.8',
      'www.com',
      'a',
      'xn--wgv71a119e.jp'
    ])
      references.add(host)
  if (file === 'site/OFL.txt') references.add('openfontlicense.org')
  // The address the website itself is published at.
  if (
    /^(?:site\/(?:index|ja)\.html|scripts\/site\.html|docs\/(?:PUBLISH|STATUS)\.md|README(?:\.ja)?\.md)$/.test(
      file
    )
  )
    references.add('1shiharat.github.io')
  if (/^README(?:\.ja)?\.md$/.test(file)) references.add('code.claude.com')
  if (file === 'docs/signpath.xml') references.add('signpath.io')
  if (['docs/SIGNING.md', 'docs/CODE_SIGNING.md', 'docs/PUBLISH.md', 'docs/WINDOWS.md'].includes(file))
    for (const name of [
      'signpath.org',
      'about.signpath.io',
      'docs.signpath.io',
      'opensource.org',
      'docs.github.com',
      'developer.apple.com',
      'www.electron.build',
      'nsis.sourceforge.io',
      'learn.microsoft.com',
      'www.j-platpat.inpit.go.jp',
      'www.wipo.int'
    ])
      references.add(name)
  for (const [, host] of value.matchAll(/https?:\/\/([a-z0-9.-]+)/gi))
    if (
      !references.has(host.toLowerCase()) &&
      !nobody.test(host) &&
      !(file.startsWith('test/') && /^[\w-]+(?:\.[\w-]+)*\.example$/.test(host)) &&
      !(file === 'docs/PUBLISH.md' && publisherHosts.includes(host)) &&
      !hosts.has(host.toLowerCase())
    )
      return true
  if (file !== 'DEPENDENCIES.md')
    for (const [, domain] of value.matchAll(/[\w.+-]+@([a-z\d-]+(?:\.[a-z\d-]+)+)/gi))
      if (
        /[a-z]/i.test(domain) &&
        !(file.endsWith('.png') && /^\d+$/.test(domain.split('.').at(-1))) &&
        !nobody.test(domain)
      )
        return true
  return false
}
