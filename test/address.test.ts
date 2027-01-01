const { test } = require('node:test') as typeof import('node:test'),
  assert = require('node:assert/strict')

const { engines, destination, openable, local, inside, siteName } = require('../dist/core/browser/address.js')

/** Written apart, so that no line looks like a real sign-in. */
const who = ['user', 'pw'].join(':')

test('engines lists the supported search engines', () => {
  assert.deepEqual(engines, ['google', 'duckduckgo', 'bing'])
})

test('openable accepts valid http(s) URLs and rejects invalid, oversized or credentialed ones', () => {
  assert.equal(openable('http://example.com'), true)
  assert.equal(openable('https://example.com:8443/path?a=1#h'), true)
  assert.equal(openable('http://[::1]:3000/'), true)
  assert.equal(openable('http://2130706433/'), true)

  const exact = 'https://example.com/' + 'a'.repeat(8192 - 20)
  assert.equal(exact.length, 8192)
  assert.equal(openable(exact), true)
  assert.equal(openable(exact + 'a'), false)

  for (const bad of [
    '',
    'ftp://example.com/',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/html,hi',
    'chrome://settings',
    `http://${who}@example.com/`,
    `https://${who.slice(0, 4)}@example.com/`,
    'https://:pw@example.com/',
    'http://',
    'not a url'
  ]) {
    assert.equal(openable(bad), false, bad)
  }
})

test('local identifies loopback addresses, localhost, *.localhost, [::1], 0.0.0.0 and numeric aliases', () => {
  for (const yes of [
    'http://127.0.0.1/',
    'http://127.0.0.1:3000/app',
    'https://127.255.255.254/',
    'http://2130706433/',
    'http://0x7f000001/',
    'http://localhost/',
    'http://localhost:5173/',
    'http://localhost./',
    'http://app.localhost:3000/',
    'http://[::1]/',
    'https://[0:0:0:0:0:0:0:1]:8443/',
    'http://[::ffff:127.0.0.1]/',
    'http://[::ffff:7f00:1]/',
    'http://0.0.0.0:8000/'
  ]) {
    assert.equal(local(yes), true, yes)
  }

  for (const no of [
    'https://example.com/',
    'http://192.168.0.1/',
    'http://10.0.0.1/',
    'http://localhost.example.com/',
    `http://${who}@localhost/`,
    'file:///localhost',
    'javascript:localhost'
  ]) {
    assert.equal(local(no), false, no)
  }
})

test('inside classifies local, private, link-local, CGNAT, ULA, IPv4-mapped IPv6 and internal names', () => {
  for (const yes of [
    '127.0.0.1',
    '127.42.0.1',
    '0.0.0.0',
    '10.0.0.1',
    '10.255.255.255',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.0.4',
    '169.254.169.254',
    '100.64.0.1',
    '100.127.255.254',
    '[::1]',
    '::1',
    '[::]',
    '[fe80::1]',
    '[febf::1234]',
    '[fc00::1]',
    '[fd12:3456::1]',
    '[::ffff:127.0.0.1]',
    '[::ffff:7f00:1]',
    '::ffff:127.0.0.1',
    '[::ffff:192.168.0.4]',
    '[::ffff:c0a8:4]',
    '[::ffff:10.0.0.1]',
    '[::ffff:a00:1]',
    '[::ffff:169.254.1.1]',
    '[::ffff:100.64.0.1]',
    'localhost',
    'localhost.',
    'sub.localhost',
    'printer.local',
    'printer.local.',
    'db.internal',
    'router.home.arpa',
    'home.arpa',
    'nas.lan',
    'intranet',
    'intranet.'
  ]) {
    assert.equal(inside(yes), true, yes)
  }

  for (const no of [
    '',
    'example.com',
    'example.com.',
    '8.8.8.8',
    '172.15.255.255',
    '172.32.0.1',
    '100.63.255.255',
    '100.128.0.1',
    '192.167.0.1',
    '[2001:db8::1]',
    '[::ffff:8.8.8.8]',
    '[::ffff:808:808]',
    'bad host'
  ]) {
    assert.equal(inside(no), false, no)
  }
})

test('siteName drops www., preserves non-default port, and returns empty for non-openable URLs', () => {
  assert.equal(siteName('https://www.example.com/page'), 'example.com')
  assert.equal(siteName('https://www.example.com:8443/page'), 'example.com:8443')
  assert.equal(siteName('https://www.example.com:443/page'), 'example.com')
  assert.equal(siteName('http://localhost:3000/login'), 'localhost:3000')
  assert.equal(siteName('http://127.0.0.1:80/'), '127.0.0.1')
  assert.equal(siteName('http://[::1]:3000/'), '[::1]:3000')
  assert.equal(siteName('https://www.com/'), 'www.com')
  assert.equal(siteName('javascript:alert(1)'), '')
  assert.equal(siteName(`http://${who}@example.com/`), '')
  assert.equal(siteName('not a url'), '')
})

test('destination handles empty input, port shorthands, schemes, hosts, IDNs and search fallback', () => {
  assert.equal(destination('', 'google'), '')
  assert.equal(destination('   \t\n  ', 'duckduckgo'), '')

  // Port shorthands
  assert.equal(destination('3000', 'google'), 'http://127.0.0.1:3000/')
  assert.equal(destination('  3000/api?x=1  ', 'google'), 'http://127.0.0.1:3000/api?x=1')
  assert.equal(destination('80', 'google'), 'http://127.0.0.1/')
  assert.equal(destination('65535', 'google'), 'http://127.0.0.1:65535/')
  assert.equal(destination('65536', 'google'), 'https://www.google.com/search?q=65536')
  assert.equal(destination('9', 'google'), 'https://www.google.com/search?q=9')
  assert.equal(destination('00', 'google'), 'https://www.google.com/search?q=00')
  // Full-width digits must not turn into a port or 0.0.11.184 via IDNA NFKC.
  assert.equal(
    destination('３０００', 'google'),
    'https://www.google.com/search?q=' + encodeURIComponent('３０００')
  )

  // Explicit http(s) schemes and normalization
  assert.equal(destination('http://2130706433/', 'google'), 'http://127.0.0.1/')
  assert.equal(destination('http://[::ffff:127.0.0.1]/', 'google'), 'http://[::ffff:7f00:1]/')
  assert.equal(destination('https://example.com/a?b=1', 'bing'), 'https://example.com/a?b=1')
  // Unopenable http(s) falls back to search
  assert.equal(
    destination(`http://${who}@example.com`, 'google'),
    'https://www.google.com/search?q=' + encodeURIComponent(`http://${who}@example.com`)
  )

  // Non-http schemes always become searches
  for (const schemeInput of [
    'javascript:alert(1)',
    'file:///etc/passwd',
    'data:text/html,<h1>hi</h1>',
    'chrome://settings',
    'user:pw@example.com',
    'javascript:123'
  ]) {
    assert.equal(
      destination(schemeInput, 'duckduckgo'),
      'https://duckduckgo.com/?q=' + encodeURIComponent(schemeInput),
      schemeInput
    )
  }

  // Host-looking strings pick http for inside and https for outside
  assert.equal(destination('example.com', 'google'), 'https://example.com/')
  assert.equal(destination('example.com.', 'google'), 'https://example.com./')
  assert.equal(destination('example.com:8080/x?y', 'google'), 'https://example.com:8080/x?y')
  assert.equal(destination('localhost:3000/login', 'google'), 'http://localhost:3000/login')
  assert.equal(destination('localhost', 'google'), 'http://localhost/')
  assert.equal(destination('192.168.0.4', 'google'), 'http://192.168.0.4/')
  assert.equal(destination('8.8.8.8', 'google'), 'https://8.8.8.8/')
  assert.equal(destination('[::1]:3000', 'google'), 'http://[::1]:3000/')
  assert.equal(destination('[::ffff:127.0.0.1]', 'google'), 'http://[::ffff:7f00:1]/')
  assert.equal(destination('app.local/status', 'google'), 'http://app.local/status')
  assert.equal(destination('日本語.jp', 'google'), 'https://xn--wgv71a119e.jp/')

  // Ambiguous file-like names and words become searches across all engines
  for (const fileLike of [
    'node.js',
    'main.ts',
    'App.tsx',
    'App.jsx',
    'script.py',
    'README.md',
    'package.json',
    'style.css',
    'index.html',
    'notes.txt',
    'ci.yml',
    'ci.yaml',
    'Cargo.toml',
    'package.lock'
  ]) {
    assert.equal(
      destination(fileLike, 'bing'),
      'https://www.bing.com/search?q=' + encodeURIComponent(fileLike),
      fileLike
    )
  }

  assert.equal(destination('hello world', 'google'), 'https://www.google.com/search?q=hello%20world')
  assert.equal(destination('hello world', 'duckduckgo'), 'https://duckduckgo.com/?q=hello%20world')
  assert.equal(destination('hello world', 'bing'), 'https://www.bing.com/search?q=hello%20world')
  assert.equal(destination('3000 yen', 'google'), 'https://www.google.com/search?q=3000%20yen')
})
