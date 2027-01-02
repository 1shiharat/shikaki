const { test } = require('node:test') as typeof import('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs') as typeof import('node:fs')
const os = require('node:os') as typeof import('node:os')
const path = require('node:path') as typeof import('node:path')

const { serverName, serverPlan, readPasted, forClaude, forCodex, shownPlace } =
  require('../dist/core/agents/servers') as typeof import('../core/agents/servers')
const { seenServers } =
  require('../dist/main/agents/serverScan') as typeof import('../main/agents/serverScan')

test('serverName and serverPlan enforce naming, URL, size, key, and control-character limits', () => {
  assert.equal(serverName.safeParse('github_1-a').success, true)
  assert.equal(serverName.safeParse('a'.repeat(64)).success, true)
  assert.equal(serverName.safeParse('a'.repeat(65)).success, false)
  assert.equal(serverName.safeParse('-bad').success, false)
  assert.equal(serverName.safeParse('_bad').success, false)
  assert.equal(serverName.safeParse('shikaki').success, false)
  assert.equal(serverName.safeParse('Shikaki').success, false)

  assert.equal(
    serverPlan.safeParse({
      kind: 'program',
      command: 'node',
      args: ['a\tb'],
      env: { API_KEY_1: 'ok\tval' }
    }).success,
    true
  )
  assert.equal(
    serverPlan.safeParse({
      kind: 'program',
      command: 'x'.repeat(1001),
      args: [],
      env: {}
    }).success,
    false
  )
  assert.equal(
    serverPlan.safeParse({
      kind: 'program',
      command: 'node',
      args: Array.from({ length: 101 }, () => 'a'),
      env: {}
    }).success,
    false
  )
  assert.equal(
    serverPlan.safeParse({
      kind: 'program',
      command: 'node',
      args: ['a'.repeat(4001)],
      env: {}
    }).success,
    false
  )
  assert.equal(
    serverPlan.safeParse({
      kind: 'program',
      command: 'node',
      args: ['line1\nline2'],
      env: {}
    }).success,
    false
  )
  assert.equal(
    serverPlan.safeParse({
      kind: 'program',
      command: 'node',
      args: [],
      env: { 'BAD-KEY': '1' }
    }).success,
    false
  )
  assert.equal(
    serverPlan.safeParse({
      kind: 'program',
      command: 'node',
      args: [],
      env: Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`K_${i}`, 'v']))
    }).success,
    false
  )
  assert.equal(
    serverPlan.safeParse({
      kind: 'program',
      command: 'node',
      args: [],
      env: { OK: 'v'.repeat(8001) }
    }).success,
    false
  )

  for (const okUrl of [
    'https://mcp.example.org/v1',
    'http://localhost:3000/mcp',
    'http://127.0.0.1:8080/mcp',
    'http://[::1]:9000/mcp'
  ]) {
    assert.equal(
      serverPlan.safeParse({
        kind: 'url',
        url: okUrl,
        transport: 'http',
        headers: { 'X-Custom-Header': 'val\tok' }
      }).success,
      true,
      okUrl
    )
  }

  for (const badUrl of [
    'http://example.org/mcp',
    'http://127.0.0.2/mcp',
    'https://' + 'alice' + ':pass@example.org/mcp',
    'https://' + 'alice@' + 'example.org/mcp',
    'ftp://example.org/mcp',
    'https://example.org/a\tb'
  ]) {
    assert.equal(
      serverPlan.safeParse({
        kind: 'url',
        url: badUrl,
        transport: 'http',
        headers: {}
      }).success,
      false,
      badUrl
    )
  }

  assert.equal(
    serverPlan.safeParse({
      kind: 'url',
      url: 'https://example.org/mcp',
      transport: 'http',
      headers: { 'Bad Header': 'x' }
    }).success,
    false
  )
})

test('readPasted handles JSONC forms, URL errors, renaming, collisions, and size cap', () => {
  const jsonc = `{
    // line comment with https://example.org inside
    "mcpServers": {
      "my server!": {
        "command": "npx",
        "args": ["-y", "@example/mcp",], /* block comment */
        "env": { "MODE": "fast", },
      },
      "my-server": {
        "type": "streamable-http",
        "serverUrl": "https://mcp.example.org/v1",
        "headers": { "X-Team": "core", },
      },
      "shikaki": {
        "transport": "sse",
        "httpUrl": "http://localhost:4000/sse",
      },
      "plain-http": {
        "url": "http://example.org/mcp",
      },
      "with-creds": {
        "url": "${'https://' + 'user' + ':secret@example.org/mcp'}",
      },
      "broken": {
        "command": 42,
      },
    },
  }`

  const res = readPasted(jsonc)
  assert.deepEqual(res.failed, [
    { name: 'plain-http', why: 'plain' },
    { name: 'with-creds', why: 'secretUrl' },
    { name: 'broken', why: 'form' }
  ])
  assert.equal(res.found.length, 3)
  assert.deepEqual(res.found[0], {
    name: 'my-server',
    note: 'renamed',
    plan: { kind: 'program', command: 'npx', args: ['-y', '@example/mcp'], env: { MODE: 'fast' } }
  })
  assert.deepEqual(res.found[1], {
    name: 'my-server-2',
    note: 'renamed',
    plan: {
      kind: 'url',
      url: 'https://mcp.example.org/v1',
      transport: 'http',
      headers: { 'X-Team': 'core' }
    }
  })
  assert.deepEqual(res.found[2], {
    name: 'shikaki-2',
    note: 'renamed',
    plan: {
      kind: 'url',
      url: 'http://localhost:4000/sse',
      transport: 'sse',
      headers: {}
    }
  })

  // VS Code format
  const vs = readPasted(
    JSON.stringify({
      servers: { docs: { type: 'http', url: 'https://docs.example.org/mcp' } },
      inputs: []
    })
  )
  assert.equal(vs.failed.length, 0)
  assert.equal(vs.found[0].name, 'docs')
  assert.equal(vs.found[0].note, undefined)

  // Bare map of servers
  const map = readPasted(JSON.stringify({ one: { command: 'echo', args: ['hi'] } }))
  assert.equal(map.found.length, 1)
  assert.equal(map.found[0].name, 'one')

  // Bare single server object (program & URL)
  const bareCmd = readPasted(JSON.stringify({ command: '/usr/local/bin/mcp-git', args: ['--read-only'] }))
  assert.equal(bareCmd.found.length, 1)
  assert.equal(bareCmd.found[0].name, 'mcp-git')
  assert.equal(bareCmd.found[0].note, undefined)

  const bareUrl = readPasted(JSON.stringify({ url: 'https://api.example.org/mcp' }))
  assert.equal(bareUrl.found.length, 1)
  assert.equal(bareUrl.found[0].name, 'api-example-org')

  // Plain URLs
  const plainOk = readPasted('https://mcp.example.org/endpoint')
  assert.equal(plainOk.failed.length, 0)
  assert.deepEqual(plainOk.found, [
    {
      name: 'mcp-example-org',
      plan: { kind: 'url', url: 'https://mcp.example.org/endpoint', transport: 'http', headers: {} }
    }
  ])
  assert.deepEqual(readPasted('http://example.org/mcp').failed, [{ name: '', why: 'plain' }])
  assert.deepEqual(readPasted('https://' + 'u' + ':p@example.org/mcp').failed, [
    { name: '', why: 'secretUrl' }
  ])

  // Whole paste over 200000 chars
  assert.deepEqual(readPasted(' '.repeat(200001)).failed, [{ name: '', why: 'form' }])
})

test('readPasted parses claude and codex CLI commands and rejects shell expansion/metacharacters', () => {
  const cli = [
    `claude mcp add -s user -e A=1 -e B='two words' my-tool -- /usr/bin/tool -v "hello \\"world\\"" '$LITERAL'`,
    `claude mcp add -t sse -H 'X-Auth: val' events https://events.example.org/sse`,
    `codex mcp add db --env DB_MODE=read -- npx -y @example/db`,
    `codex mcp add remote --url https://remote.example.org/mcp`
  ].join('\n')

  const res = readPasted(cli)
  assert.deepEqual(res.failed, [])
  assert.equal(res.found.length, 4)
  assert.deepEqual(res.found[0], {
    name: 'my-tool',
    plan: {
      kind: 'program',
      command: '/usr/bin/tool',
      args: ['-v', 'hello "world"', '$LITERAL'],
      env: { A: '1', B: 'two words' }
    }
  })
  assert.deepEqual(res.found[1], {
    name: 'events',
    plan: {
      kind: 'url',
      url: 'https://events.example.org/sse',
      transport: 'sse',
      headers: { 'X-Auth': 'val' }
    }
  })
  assert.deepEqual(res.found[2], {
    name: 'db',
    plan: {
      kind: 'program',
      command: 'npx',
      args: ['-y', '@example/db'],
      env: { DB_MODE: 'read' }
    }
  })
  assert.deepEqual(res.found[3], {
    name: 'remote',
    plan: {
      kind: 'url',
      url: 'https://remote.example.org/mcp',
      transport: 'http',
      headers: {}
    }
  })

  // Line continuation and claude without `--`
  const continued = `claude mcp add git \\\n  npx -y @example/git`
  const contRes = readPasted(continued)
  assert.deepEqual(contRes.failed, [])
  assert.deepEqual(contRes.found[0].plan, {
    kind: 'program',
    command: 'npx',
    args: ['-y', '@example/git'],
    env: {}
  })

  // Dangerous shell metacharacters outside single quotes must fail with `form`
  for (const bad of [
    'claude mcp add a -- echo $HOME',
    'claude mcp add a -- echo "$HOME"',
    'claude mcp add a -- echo `whoami`',
    'claude mcp add a -- echo "`whoami`"',
    'claude mcp add a -- echo hi; rm -rf /',
    'claude mcp add a -- echo hi | cat',
    'claude mcp add a -- echo hi &',
    'claude mcp add a -- echo hi > out',
    'claude mcp add a -- echo hi < in',
    'codex mcp add a echo hi',
    'claude mcp add a "unterminated'
  ]) {
    const out = readPasted(bad)
    assert.equal(out.found.length, 0, bad)
    assert.equal(out.failed[0]?.why, 'form', bad)
  }

  // Plain http and credential URLs via CLI report specific failure reasons
  assert.deepEqual(readPasted('codex mcp add bad --url http://example.org/mcp').failed, [
    { name: 'bad', why: 'plain' }
  ])
  assert.deepEqual(readPasted('claude mcp add bad ' + 'https://' + 'u' + ':p@example.org/mcp').failed, [
    { name: 'bad', why: 'secretUrl' }
  ])
})

test('forClaude, forCodex, and shownPlace format and redact correctly', () => {
  const prog = {
    kind: 'program' as const,
    command: 'node',
    args: [
      'server.js',
      '--token',
      'my-secret-value',
      '--api-key=secret123',
      'sk-' + '1234567890abcdef',
      'ghp_' + '1234567890abcdef',
      '0123456789abcdef0123456789abcdef',
      'dGhpcyBpcyBhIHNlY3JldCBiYXNlNjQgdG9rZW4=',
      '-H',
      'Authorization: Bearer abcdef',
      '@example/mcp-server'
    ],
    env: { MODE: 'prod' }
  }
  assert.deepEqual(forClaude('srv', prog), {
    type: 'stdio',
    command: 'node',
    args: prog.args,
    env: { MODE: 'prod' }
  })
  assert.deepEqual(forCodex('srv', prog), {
    command: 'node',
    args: prog.args,
    env: { MODE: 'prod' }
  })

  const place = shownPlace(prog)
  assert.equal(
    place,
    'node server.js --token ••• --api-key=••• ••• ••• ••• ••• -H Authorization: ••• @example/mcp-server'
  )

  const httpPlan = {
    kind: 'url' as const,
    url: 'https://mcp.example.org:8443/v1/mcp?token=secret#frag',
    transport: 'http' as const,
    headers: { 'X-Api-Key': 'val' }
  }
  assert.deepEqual(forClaude('api', httpPlan), {
    type: 'http',
    url: httpPlan.url,
    headers: { 'X-Api-Key': 'val' }
  })
  assert.deepEqual(forCodex('api', httpPlan), {
    url: httpPlan.url,
    http_headers: { 'X-Api-Key': 'val' }
  })
  assert.equal(shownPlace(httpPlan), 'https://mcp.example.org:8443/v1/mcp')

  const ssePlan = {
    kind: 'url' as const,
    url: 'https://mcp.example.org/sse',
    transport: 'sse' as const,
    headers: {}
  }
  assert.deepEqual(forClaude('stream', ssePlan), {
    type: 'sse',
    url: 'https://mcp.example.org/sse'
  })
  assert.throws(() => forCodex('stream', ssePlan), /^Error: SSE$/)
})

test('seenServers reads Claude, folder, and Codex configs from temporary homes only', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'shikaki-servers-'))
  try {
    const home = path.join(base, 'home')
    const root = path.join(base, 'project')
    const codexDir = path.join(home, '.codex')
    fs.mkdirSync(codexDir, { recursive: true })
    fs.mkdirSync(root, { recursive: true })

    // Missing files are not failures.
    const empty = await seenServers(root, home, {})
    assert.deepEqual(empty, { seen: [], failed: [] })

    const claudeFile = path.join(home, '.claude.json')
    fs.writeFileSync(
      claudeFile,
      JSON.stringify({
        mcpServers: {
          global_tool: { command: 'node', args: ['global.js'] }
        },
        projects: {
          [root]: {
            mcpServers: {
              proj_tool: { type: 'http', url: 'https://proj.example.org/mcp' }
            }
          }
        }
      })
    )

    const folderFile = path.join(root, '.mcp.json')
    fs.writeFileSync(
      folderFile,
      JSON.stringify({
        mcpServers: {
          local_srv: { command: 'python3', args: ['srv.py'] }
        }
      })
    )

    const codexFile = path.join(codexDir, 'config.toml')
    fs.writeFileSync(
      codexFile,
      [
        'model = "gpt-5"',
        'note = """',
        '[mcp_servers.fake_in_multiline]',
        'command = "nope"',
        '"""',
        '',
        '[mcp_servers.alpha]',
        'command = "npx"',
        'args = [',
        '  "-y", # inline comment',
        "  '@example/alpha',",
        ']',
        'enabled = false',
        'startup_timeout_sec = 30',
        '',
        '[mcp_servers.alpha.env]',
        'API_MODE = "read"',
        '',
        '[mcp_servers."beta.http"]',
        'url = "https://beta.example.org/mcp"',
        'http_headers = { "X-Env" = "test", X-Mode = \'fast\' }',
        '',
        '[mcp_servers.broken_float]',
        'command = "echo"',
        'ratio = 1.5',
        '',
        '[mcp_servers.gamma]',
        'url = "http://127.0.0.1:4123/mcp"',
        '',
        '[mcp_servers.gamma.http_headers]',
        'X-Local = "yes"'
      ].join('\n')
    )

    const res = await seenServers(root, home, {})
    assert.deepEqual(res.failed, [])

    const byKey = new Map(res.seen.map((item) => [`${item.from}:${item.name}`, item]))
    assert.equal(byKey.has('codex:fake_in_multiline'), false)
    assert.equal(byKey.has('codex:broken_float'), false)
    assert.deepEqual(byKey.get('claude:global_tool')?.plan, {
      kind: 'program',
      command: 'node',
      args: ['global.js'],
      env: {}
    })
    assert.deepEqual(byKey.get('claude:proj_tool')?.plan, {
      kind: 'url',
      url: 'https://proj.example.org/mcp',
      transport: 'http',
      headers: {}
    })
    assert.deepEqual(byKey.get('folder:local_srv')?.plan, {
      kind: 'program',
      command: 'python3',
      args: ['srv.py'],
      env: {}
    })
    assert.deepEqual(byKey.get('codex:alpha')?.plan, {
      kind: 'program',
      command: 'npx',
      args: ['-y', '@example/alpha'],
      env: { API_MODE: 'read' }
    })
    assert.equal(byKey.get('codex:beta-http')?.note, 'renamed')
    assert.deepEqual(byKey.get('codex:beta-http')?.plan, {
      kind: 'url',
      url: 'https://beta.example.org/mcp',
      transport: 'http',
      headers: { 'X-Env': 'test', 'X-Mode': 'fast' }
    })
    assert.deepEqual(byKey.get('codex:gamma')?.plan, {
      kind: 'url',
      url: 'http://127.0.0.1:4123/mcp',
      transport: 'http',
      headers: { 'X-Local': 'yes' }
    })

    // CLAUDE_CONFIG_DIR and CODEX_HOME overrides
    const altClaude = path.join(base, 'alt-claude')
    const altCodex = path.join(base, 'alt-codex')
    fs.mkdirSync(altClaude, { recursive: true })
    fs.mkdirSync(altCodex, { recursive: true })
    fs.writeFileSync(
      path.join(altClaude, '.claude.json'),
      JSON.stringify({ mcpServers: { c_alt: { command: 'echo' } } })
    )
    fs.writeFileSync(path.join(altCodex, 'config.toml'), '[mcp_servers.x_alt]\ncommand = "echo"\n')
    const altRes = await seenServers(undefined, home, {
      CLAUDE_CONFIG_DIR: altClaude,
      CODEX_HOME: altCodex
    })
    assert.deepEqual(altRes.failed, [])
    assert.deepEqual(altRes.seen.map((s) => `${s.from}:${s.name}`).sort(), ['claude:c_alt', 'codex:x_alt'])
  } finally {
    fs.rmSync(base, { recursive: true, force: true })
  }
})

test('seenServers follows links of the person, but not links that lead out of the folder', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'shikaki-scan-guard-'))
  try {
    const home = path.join(base, 'home')
    const root = path.join(base, 'project')
    const outside = path.join(base, 'outside.json')
    const codexDir = path.join(home, '.codex')
    fs.mkdirSync(codexDir, { recursive: true })
    fs.mkdirSync(path.join(root, 'nested'), { recursive: true })
    fs.writeFileSync(outside, JSON.stringify({ mcpServers: { linked: { command: 'echo' } } }))

    // 1. The person keeps the settings somewhere else (.claude.json -> ../outside.json)
    const claudeLink = path.join(home, '.claude.json')
    fs.symlinkSync(outside, claudeLink)

    // 2. Oversized file (> 5 MB) in codex config.toml
    const bigToml = path.join(codexDir, 'config.toml')
    fs.writeFileSync(bigToml, '#'.repeat(5 * 1024 * 1024 + 10))

    // 3. Inside-folder symlink in project (.mcp.json -> nested/real.json) is allowed
    const insideTarget = path.join(root, 'nested', 'real.json')
    fs.writeFileSync(insideTarget, JSON.stringify({ mcpServers: { safe: { command: 'echo' } } }))
    const folderLink = path.join(root, '.mcp.json')
    fs.symlinkSync(path.join('nested', 'real.json'), folderLink)

    const res = await seenServers(root, home, {})
    assert.deepEqual(
      res.seen.map((s) => s.name),
      ['linked', 'safe']
    )
    assert.deepEqual(
      res.failed.map((f) => f.file),
      [bigToml]
    )

    // A folder that somebody else made does not get to point at other files.
    fs.unlinkSync(folderLink)
    fs.symlinkSync(outside, folderLink)
    const out = await seenServers(root, home, {})
    assert.ok(!out.seen.some((s) => s.from === 'folder'))
    assert.ok(out.failed.some((f) => f.file === folderLink))

    // 4. Unreadable file (skip on root/Windows)
    if (process.platform !== 'win32' && process.getuid?.() !== 0) {
      fs.unlinkSync(folderLink)
      fs.writeFileSync(folderLink, '{}', { mode: 0o000 })
      const res2 = await seenServers(root, home, {})
      assert.ok(res2.failed.some((f) => f.file === folderLink))
      fs.chmodSync(folderLink, 0o600)
    }
  } finally {
    fs.rmSync(base, { recursive: true, force: true })
  }
})

test('the whole command of a server is shown as it is, with paths of Windows unchanged', () => {
  const { wholePlace } = require('../dist/core/agents/servers') as typeof import('../core/agents/servers')
  const shown = (command: string, ...args: string[]) =>
    wholePlace({ kind: 'program', command, args, env: {} })
  assert.equal(shown('/opt/my tools/x', '--quiet', 'a b'), '"/opt/my tools/x" --quiet "a b"')
  assert.equal(shown('C:\\Tools\\x.cmd', '--quiet'), 'C:\\Tools\\x.cmd --quiet')
  assert.equal(
    shown('C:\\Program Files\\x.exe', '\\\\host\\資料'),
    '"C:\\Program Files\\x.exe" "\\\\host\\資料"'
  )
  // What could hide where something ends is still written out.
  assert.equal(shown('x', 'C:\\a" "b', 'C:\\a\nb', 'a\\b'), 'x "C:\\\\a\\" \\"b" "C:\\\\a\\nb" "a\\\\b"')
})
