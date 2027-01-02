const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const http = require('node:http') as typeof import('node:http')
type Stage = import('./linkScene').Stage
type Store = ReturnType<typeof import('../main/storage/store').open>
const { scene, tools, answers } = require('./linkScene.ts') as {
  scene: (run: (stage: Stage) => Promise<void>, prepare?: (store: Store) => void) => Promise<void>
  tools: import('./mcpDouble').Scene['tools']
  answers: Record<string, unknown>
}
/** What the made-up AI says to one request: a tool it uses, or words. It is given everything it was told. */
type Line = (told: string) => [tool: string, input: object] | string
const script: Line[] = []
const heard: string[] = []
const service = http.createServer(async (req, res) => {
  let data = ''
  for await (const c of req) data += c
  heard.push(data)
  const said = script.shift()?.(data.replaceAll('\\', '')) ?? 'はい。'
  const message =
    typeof said === 'string'
      ? { content: said }
      : {
          tool_calls: [
            { id: 'c' + heard.length, function: { name: said[0], arguments: JSON.stringify(said[1]) } }
          ]
        }
  res.setHeader('Content-Type', 'application/json')
  setTimeout(() => res.end(JSON.stringify({ choices: [{ message }] })), 120)
})
const last = (told: string, what: RegExp) => [...told.matchAll(what)].at(-1)![1]
const server = (told: string) => last(told, /(?:the server |"server":"|"id":")([0-9a-f-]{36})/g)
const trial = (told: string) => last(told, /"trial":"([0-9a-f-]{36})"/g)
const trying =
  (tool: string, args: object): Line =>
  (told) => ['try_tool', { server: server(told), tool, args }]

async function byAsking({ page, call, id, shot, size, theme, connectors, made, secret }: Stage) {
  const dialog = id('talkDialog')
  const card = (kind: string) => dialog.locator('[data-card=' + kind + ']')
  /** The input waits for the next words, and one step from it leads to the button of the card. */
  const byKeys = async (kind: string) => {
    await card(kind).waitFor()
    await card(kind).locator('[data-main]:enabled').last().waitFor()
    await page.waitForFunction(() => (document.activeElement as HTMLElement).dataset.id === 'talkText')
    await page.waitForTimeout(250)
    await page.keyboard.press('Tab')
    assert.ok(await card(kind).evaluate((x) => x.contains(document.activeElement)), kind)
  }
  const say = async (words: string, ...lines: Line[]) => {
    script.push(...lines)
    await id('talkText').fill(words)
    await page.keyboard.press('Enter')
  }
  assert.equal((await call('state')).access, 'full')
  await page.locator('button[data-mode=inbox]').click()
  await shot('a-empty-inbox-light')
  await page.locator('.emptyState [data-id=askToLink], [data-id=askToLink]').first().click()
  await dialog.getByText('どこから届く物を').waitFor()
  await shot('b-start-light')
  // An example only fills the input.
  await id('feedTalkMine').click()
  assert.equal(await id('talkText').inputValue(), 'Slack で自分宛てに来た物')
  assert.equal(heard.length, 0)
  // Only what can be held to these tools is offered.
  await id('pickAI').click()
  await shot('c-pick-light')
  await page.locator('.modelPicker [data-route=Ollama]').click()
  await page.locator('.pickBody form input').fill('stand-in')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Escape')
  await dialog.waitFor()
  await id('talkText').focus()

  // From here on only keys.
  script.push(
    () => ['list_connections', {}],
    () => ['find_servers', {}],
    () => 'この PC の設定を見てもいいですか？'
  )
  await page.keyboard.press('Enter')
  await byKeys('look')
  await shot('d-look-light')
  await page.keyboard.press('Enter')
  await byKeys('found')
  assert.equal(made.log().length, 0)
  await page.keyboard.press('Enter')
  await card('found')
    .getByText(made.file + ' --quiet')
    .waitFor()
  await page.waitForTimeout(250)
  await shot('e-found-light')
  script.push(trying('search_messages', { query: 'to:me', limit: 20 }), () => '自分宛ての物だけを探します。')
  for (let n = 0; n < 4; n++) {
    await page.keyboard.press('Tab')
    if (await id('bringServer').evaluate((x) => x === document.activeElement)) break
  }
  await page.keyboard.press('Enter')
  await byKeys('try')
  await shot('f-try-light')
  assert.equal(made.called('search_messages').length, 0)
  script.push(
    trying('list_mentions', { since: { $slot: 'ago', days: 7, form: 'day' }, room: 'all' }),
    () => 'こちらの道具のほうが合っています。'
  )
  // Another wish takes the place of the card. Nothing was called for the one before.
  await page.keyboard.press('Shift+Tab')
  await id('talkText').focus()
  await say('全部の部屋から', ...[])
  await card('try').getByText('room').waitFor()
  assert.equal(await dialog.locator('[data-card]').count(), 1)
  await shot('g-try-again-light')
  script.push(
    (told) => ['propose', { trial: trial(told), name: '自分宛て', every: 5 }],
    () => 'このように並びます。'
  )
  await byKeys('try')
  await page.keyboard.press('Enter')
  await byKeys('plan')
  assert.equal(made.called('search_messages').length, 0)
  assert.equal(made.called('list_mentions').length, 1)
  await card('plan').locator('.sampleRow').nth(2).waitFor()
  await shot('h-plan-light')
  await size(480)
  await shot('h-plan-480')
  await size(1320)
  // Esc closes this window alone, and the conversation waits.
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
  await page.locator('[data-id=askToLink]').first().click()
  await card('plan').waitFor()
  // Going on by hand begins with all that is known.
  await id('adjustPlan').click()
  const form = id('toolDialog')
  await form.locator('.sampleRow').nth(2).waitFor()
  assert.equal(await form.locator('[name=feedName]').inputValue(), '自分宛て')
  await shot('i-adjust-light')
  await page.keyboard.press('Escape')
  await form.waitFor({ state: 'detached' })
  await dialog.waitFor()
  await id('talkText').focus()
  await byKeys('plan')
  assert.ok(await id('goCard').evaluate((x) => x === document.activeElement))
  await page.keyboard.press('Enter')
  await card('linked').waitFor()
  await page.waitForTimeout(700)
  await shot('j-linked-light')
  const { feeds } = await call('feeds', { command: { do: 'list' } })
  assert.deepEqual([feeds!.length, feeds![0].name, feeds![0].every], [1, '自分宛て', 5])
  await byKeys('linked')
  await page.keyboard.press('Enter')
  await dialog.waitFor({ state: 'detached' })
  await page.locator('.mailRow', { hasText: 'Sora' }).waitFor()
  await shot('k-inbox-light')

  // The same from the page of connections, in the dark, with a key and something that goes wrong.
  await connectors()
  await theme('dark')
  await page.locator('.pageActions [data-id=askToLink]').click()
  await shot('l-again-dark')
  await id('freshTalk').click()
  await dialog.getByText('どこから届く物を').waitFor()
  await shot('b-start-dark')
  await say(
    '鍵を入れ直したい',
    () => ['list_connections', {}],
    (told) => ['ask_for_key', { server: last(told, /"servers":\[\{"id":"([0-9a-f-]{36})/g) }],
    () => '専用の欄に入れてください。'
  )
  await byKeys('key')
  await shot('m-key-dark')
  const key = String(crypto.randomUUID())
  await page.keyboard.type(key)
  const odd = { isError: true, content: [{ type: 'text', text: 'The key ' + key + ' may not do this' }] }
  made.set({ tools, answers: { ...answers, list_mentions: odd } })
  script.push(trying('list_mentions', {}), () => '見本を見ます。')
  await page.keyboard.press('Enter')
  await byKeys('try')
  await shot('n-try-dark')
  await page.keyboard.press('Enter')
  await byKeys('failed')
  await shot('o-failed-dark')
  made.set({ tools, answers })
  script.push(
    (told) => ['propose', { trial: trial(told), name: '自分宛て 2', every: 15 }],
    () => 'できました。'
  )
  await page.keyboard.press('Enter')
  await card('plan').waitFor()
  await page.waitForTimeout(400)
  await shot('p-plan-dark')
  await size(480)
  await shot('p-plan-dark-480')
  await size(1320)
  await id('goCard').click()
  await card('linked').waitFor()
  await page.waitForTimeout(700)
  await shot('q-linked-dark')
  // A connection of its own is a better way to some services.
  await say(
    'GitHub も',
    () => ['suggest_official', { service: 'github' }],
    () => 'こちらが早いです。'
  )
  await byKeys('official')
  await shot('r-official-dark')
  await page.keyboard.press('Enter')
  await dialog.waitFor({ state: 'detached' })
  await page.locator('dialog[open]').waitFor()
  await shot('s-official-form-dark')
  for (const lang of ['en', 'zh-CN', 'zh-TW', 'ko', 'es', 'fr', 'de', 'pt-BR']) await narrow(lang)
  assert.ok(!heard.join('\n').includes(secret))
  assert.ok(!heard.join('\n').includes(key))
  assert.ok(!JSON.stringify(await call('state')).includes(key))
  assert.equal(script.length, 0)

  /** The cards with the most words in them, in little room. */
  async function narrow(lang: string) {
    await page.evaluate((lang) => localStorage.setItem('lang', lang), lang)
    await page.reload()
    await page.locator('button[data-mode=inbox]').click()
    await id('inboxMenu').click()
    await page.locator('.menu [data-id=askToLink]').click()
    await id('freshTalk').click()
    await dialog.locator('.askStart').waitFor()
    await size(480)
    await shot('t-start-' + lang)
    await say(
      'x',
      () => ['list_connections', {}],
      (told) => [
        'try_tool',
        {
          server: last(told, /"servers":\[\{"id":"([0-9a-f-]{36})/g),
          tool: 'search_messages',
          args: { query: 'to:me' },
          detail: { tool: 'get_thread', args: { id: { $item: ['id'] } } }
        }
      ]
    )
    await byKeys('try')
    await shot('u-try-' + lang)
    script.push((told) => ['propose', { trial: trial(told), name: 'Mentions', every: 60 }])
    await page.keyboard.press('Enter')
    await byKeys('plan')
    await shot('v-plan-' + lang)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    await size(1320)
  }
}
async function main() {
  await new Promise<void>((ok) => service.listen(0, '127.0.0.1', ok))
  const { port } = service.address() as import('node:net').AddressInfo
  try {
    await scene(byAsking, (store) => {
      // The open conversation lets its agent do everything. That says nothing about connections.
      const { editKey } = require('../dist/shared/catalog') as typeof import('../shared/catalog')
      const sid = store.read('active', 0)
      store.run("update threads set provider='claude' where id=?", sid)
      store.set(editKey(sid, 'claude'), 'full')
      store.set('Ollama', { url: `http://127.0.0.1:${port}/v1/chat/completions` })
    })
  } finally {
    service.close()
  }
  console.log('Asking an AI for a connection passed')
}
void main()
