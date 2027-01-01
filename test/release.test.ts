const { test } = require('node:test') as typeof import('node:test')
const fs = require('node:fs') as typeof import('node:fs')
const assert = require('node:assert/strict')
const yaml = require('js-yaml')
const signing = import('../scripts/mac-signing.mjs')
function workflow(name: string) {
  const raw = fs.readFileSync('.github/workflows/' + name + '.yml', 'utf8')
  const info = yaml.load(raw)
  assert.doesNotMatch(raw, /pull_request_target|self-hosted|contents: write|gh release|git push|npm publish/)
  for (const action of raw.matchAll(/uses:\s*(\S+)/g)) assert.match(action[1], /@[0-9a-f]{40}$/)
  return info
}
test('Only the verified Windows installer from the current build reaches the signed artifact', () => {
  const { jobs } = workflow('windows')
  assert.equal(jobs.build['runs-on'], 'windows-latest')
  assert.doesNotMatch(JSON.stringify(jobs.build), /secrets\.|SIGNPATH_API_TOKEN/)
  const signing = jobs.sign
  assert.equal(signing.needs, 'build')
  for (const gate of [
    'workflow_dispatch',
    'inputs.sign',
    'github.ref_protected',
    'RELEASE_REPOSITORY',
    'OSS_REVIEWED_SHA',
    'SIGNPATH_THUMBPRINT'
  ])
    assert.ok(signing.if.includes(gate))
  const steps = signing.steps as { id?: string; if: string; run?: string; with?: Record<string, string> }[]
  const request = steps.find((s) => s.id === 'request')!
  assert.match(request.if, /credentials.outputs.ready/)
  assert.match(request.with?.['github-artifact-id'], /needs.build.outputs\[matrix.cpu\]/)
  const verify = steps.find((s) => s.id === 'verify')!
  for (const check of [
    'Get-AuthenticodeSignature',
    'TimeStamperCertificate',
    'SignPath Foundation',
    'Thumbprint',
    'ProductName',
    'ProductVersion'
  ])
    assert.ok(verify.run?.includes(check))
  assert.equal(steps.at(-1)?.if, "steps.verify.outcome == 'success'")
  const xml = fs.readFileSync('docs/signpath.xml', 'utf8')
  assert.equal(xml.match(/<pe-file /g)?.length, 1)
  assert.match(xml, /<zip-file>/)
  assert.match(xml, /product-name="Shikaki" product-version="\$\{version\}"/)
  assert.doesNotMatch(xml, /\*|\.dll|pe-file-set/)
})
test('Notarization is manual, protected and separate from routine checks', () => {
  const { jobs } = workflow('macos')
  assert.match(jobs.notarize.if, /github.ref_protected/)
  const steps = JSON.stringify(jobs.notarize.steps)
  for (const check of ['xcrun stapler validate', 'spctl --assess', 'TeamIdentifier='])
    assert.ok(steps.includes(check), check)
  // A missing setting has to fail the job. It used to end early and look successful.
  assert.doesNotMatch(steps, /exit 0|if-no-files-found":"(?:warn|ignore)/)
  assert.doesNotMatch(JSON.stringify(workflow('check')), /secrets\./)
})

const apple = {
  APPLE_TEAM_ID: 'ABCDE12345',
  MAC_DEVELOPER_ID_P12_BASE64: 'YQ==',
  MAC_DEVELOPER_ID_P12_PASSWORD: 'example',
  APPLE_API_KEY_P8: '/example/key.p8',
  APPLE_API_KEY_ID: 'KEY',
  APPLE_API_ISSUER: 'issuer'
}
test('Apple settings are all present or all absent, and errors never show a value', async () => {
  const { signingInputs, secretNames } = await signing
  assert.equal(signingInputs({ APPLE_TEAM_ID: ' ' }), null)
  assert.equal(signingInputs(apple)?.team, 'ABCDE12345')
  for (const name of Object.keys(apple)) {
    assert.ok(secretNames.includes(name))
    const plain = name.replace('_BASE64', '')
    assert.throws(
      () => signingInputs({ ...apple, [name]: '' }),
      (error: Error) => error.message.includes(plain) && !/example|issuer/.test(error.message)
    )
  }
  assert.throws(() => signingInputs({ ...apple, APPLE_TEAM_ID: 'short' }), /10 characters/)
  assert.throws(() => signingInputs({ ...apple, MAC_DEVELOPER_ID_P12_BASE64: '%' }), /Base64/)
})
test('Only the right team can sign, and only what records sound may use the microphone', async () => {
  const { identityFor, entitlementsFor } = await signing
  const line = (n: number, hash: string, name: string, team: string) =>
    '  ' + n + ') ' + hash.repeat(40) + ' "' + name + ' (' + team + ')"\n'
  const id = 'Developer ID Application: Example'
  assert.equal(
    identityFor(line(1, 'A', id, 'ABCDE12345') + line(2, 'B', id, 'ZZZZZ99999'), 'ABCDE12345'),
    'A'.repeat(40)
  )
  assert.throws(() => identityFor(line(1, 'A', 'Apple Development: Example', 'ABCDE12345'), 'ABCDE12345'))
  assert.throws(() =>
    identityFor(line(1, 'A', id, 'ABCDE12345') + line(2, 'B', id, 'ABCDE12345'), 'ABCDE12345')
  )
  const app = '/x/Shikaki.app'
  const at = (file: string, team?: string) => entitlementsFor(app, app + file, team).join()
  const sound = /audio-input/
  assert.match(at('', 'T'), sound)
  assert.match(at('/Contents/Resources/dictate', 'T'), sound)
  assert.match(at('', 'T'), /device\.camera/)
  assert.doesNotMatch(at('/Contents/Resources/dictate', 'T'), /camera|location/)
  assert.equal(at('/Contents/Resources/shikaki-update', 'T'), '')
  assert.equal(
    at('/Contents/Frameworks/Shikaki Helper (Renderer).app', 'T'),
    'com.apple.security.cs.allow-jit'
  )
  // Library validation is given up only where a signature has no team to compare.
  assert.doesNotMatch(at('', 'T'), /library-validation/)
  assert.match(at(''), /library-validation/)
})
test('Notarization survives a lost connection and reports a rejection', async () => {
  const { notarize } = await signing
  const session = (answers: string[]) => {
    const calls: string[] = []
    let clock = 0
    return {
      calls,
      options: {
        tool: (...args: string[]) => {
          calls.push(args[0])
          return args[0] === 'log' ? 'Reason from Apple' : (answers.shift() ?? 'offline')
        },
        pause: async (ms: number) => void (clock += ms),
        now: () => clock
      }
    }
  }
  const sent = '{"id":"1"}'
  const waiting = '{"status":"In Progress"}'
  const good = session(['offline', sent, waiting, 'offline', waiting, '{"status":"Accepted"}'])
  assert.equal(await notarize('x.zip', [], good.options), '1')
  assert.deepEqual(good.calls, ['submit', 'submit', 'info', 'info', 'info', 'info'])
  await assert.rejects(
    notarize('x', [], session([sent, '{"status":"Invalid"}']).options),
    /Reason from Apple/
  )
  await assert.rejects(notarize('x', [], session([sent]).options), /Lost contact/)
  await assert.rejects(notarize('x', [], session([]).options), /3 attempts/)
  await assert.rejects(
    notarize('x', [], session([sent, ...Array(400).fill(waiting)]).options),
    /not finished/
  )
})
