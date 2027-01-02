const { test } = require('node:test') as typeof import('node:test')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
type Limit = import('../shared/aiAccounts').Limit
type View = import('../shared/aiAccounts').AccountView

/** The part of the window that says what is left, drawn without a window. */
async function load() {
  const { outputFiles } = await (require('esbuild') as typeof import('esbuild')).build({
    stdin: {
      contents:
        "export * from './renderer/settings/limits';export { renderToStaticMarkup as draw } from 'react-dom/server';export { createElement as make } from 'react'",
      resolveDir: process.cwd(),
      loader: 'ts'
    },
    loader: { '.txt': 'text' },
    define: { 'process.env.NODE_ENV': '"production"' },
    platform: 'node',
    format: 'cjs',
    bundle: true,
    write: false
  })
  const m = { exports: {} }
  const storage = { getItem: () => null, setItem: () => undefined }
  const window = { addEventListener: () => undefined, matchMedia: () => ({ matches: false }) }
  new Function(
    ...[
      'module',
      'exports',
      'require',
      'localStorage',
      'document',
      'navigator',
      'window',
      'addEventListener'
    ],
    outputFiles[0].text
  )(m, m.exports, require, storage, { documentElement: {} }, { language: 'ja' }, window, () => undefined)
  return m.exports as typeof import('../renderer/settings/limits') & {
    draw: typeof import('react-dom/server').renderToStaticMarkup
    make: typeof import('react').createElement
  }
}
const part = (name: string | undefined, remaining: number, group?: string): Limit => ({
  ...{ unit: 'plan', id: (group ?? '') + name, name, group, remaining, minutes: 10080 },
  low: remaining <= 10,
  blocked: remaining === 0
})
test('whatever is known about an account, something is said about what is left', async () => {
  const { Limits, draw, make } = await load()
  const words = (html: string) => html.replace(/<svg.*?<\/svg>/g, '').replace(/<[^>]+>/g, '')
  const run = async () => undefined
  let count = 0
  const states = [undefined, 'readyAI', 'foundAI', 'missingAI', 'loginAI', 'oldAI', 'unknownAI'] as const
  for (const tells of ['ask', 'answer', 'later', 'never'] as const)
    for (const state of states)
      for (const trouble of [undefined, 'limitUnread', 'limitOld'] as const)
        for (const asking of [false, true])
          for (const whole of [false, true])
            for (const seen of [undefined, 5])
              for (const limits of [[], [part(undefined, 40)]]) {
                const a = {
                  id: 'default',
                  provider: 'amp',
                  tells,
                  state,
                  trouble,
                  asking,
                  whole,
                  seen,
                  limits
                }
                const html = draw(
                  make(Limits, { a: a as unknown as View, run, fix: { label: '設定', run: () => undefined } })
                )
                const said = JSON.stringify(a) + html
                count++
                assert.ok(words(html) || html.includes('aria-label="確かめています"'), said)
                // A state that can be used never ends without a way to go on.
                const stuck = tells === 'ask' && !asking && !limits.length && !(whole && !trouble)
                if (stuck) assert.match(html, /<button/, said)
                const usable = [undefined, 'readyAI', 'foundAI'].includes(state)
                assert.equal(
                  html.includes('利用枠がありません'),
                  tells === 'ask' && usable && whole && !trouble && !asking && !limits.length,
                  said
                )
              }
  assert.equal(count, 4 * 7 * 3 * 2 * 2 * 2 * 2)
  const amp = { provider: 'amp', tells: 'ask', asking: false, whole: false, limits: [] }
  const html = draw(make(Limits, { a: amp as unknown as View, run }))
  assert.match(html, /まだ聞いていません/)
  assert.match(html, /残量を確かめる/)
  const out = draw(
    make(Limits, {
      a: { ...amp, provider: 'claude', state: 'loginAI' } as unknown as View,
      run,
      fix: { label: '設定', run: () => undefined }
    })
  )
  assert.match(out, /ログインしていません/)
  assert.match(out, /設定/)
})
test('a card that says what to do next does not say it again below the rows', async () => {
  const { Limits, draw, make } = await load()
  const a = { provider: 'claude', tells: 'ask', state: 'unknownAI', limits: [part(undefined, 40)] }
  const html = draw(make(Limits, { a: a as unknown as View, run: async () => undefined }))
  assert.match(html, /40%/)
  assert.doesNotMatch(html, /状態を確認できません/)
})
test('the ring only shows what counts for the chosen model', async () => {
  const { tightest, warnings } = await load()
  const agy = [part(undefined, 64, 'Gemini Models'), part(undefined, 0, 'Claude and GPT models')]
  assert.equal(tightest(agy, ''), undefined)
  assert.equal(tightest(agy, 'gemini-4-neon')?.remaining, 64)
  assert.equal(tightest(agy, 'claude-opus')?.remaining, 0)
  assert.equal(warnings(agy, '', true).length, 0)
  const claude = [part(undefined, 31), part('Fable 5.2', 0)]
  assert.equal(tightest(claude, '')?.remaining, 31)
  for (const model of ['claude-fable-5-2', 'fable'])
    assert.equal(tightest(claude, model)?.remaining, 0, model)
  const codex = [part(undefined, 70), part('GPT-5.3-Codex-Spark', 0)]
  assert.equal(tightest(codex, 'gpt-5.3-codex')?.remaining, 70)
  assert.equal(tightest(codex, 'gpt-5.3-codex-spark')?.remaining, 0)
})
