const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { claudeDouble } = require('./claudeDouble.ts') as { claudeDouble: (dir: string) => string }
const { earsDouble } = require('./earsDouble.ts') as {
  earsDouble: (dir: string) => { file: string; hear: (line: string | object) => void; told: () => string[] }
}
type Said = Window & { said: string[]; over: () => void }

/** Talks with an agent without a microphone and without a sound. */
async function main() {
  if (process.platform !== 'darwin') return console.log('talk is for macOS')
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'talk-')))
  const bin = path.join(home, 'bin')
  const project = path.join(home, 'Orbit')
  fs.mkdirSync(project)
  claudeDouble(bin)
  const ears = earsDouble(path.join(home, 'ears'))
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const other: number = Number(store.project(project))
  const sid: number = Number(store.create(store.thread(other).project, 'claude'))
  store.run("update threads set provider='claude',title='Other' where id=?", other)
  store.run("update threads set title='Hours' where id=?", sid)
  require('./fixtureTrust.ts')(store, project)
  store.set('active', sid)
  store.db.close()
  const app = await _electron.launch({
    args: ['.', '--user-data-dir=' + home, '--disable-background-networking'],
    env: {
      ...process.env,
      LANG: 'ja_JP.UTF-8',
      HOME: home,
      PATH: bin + path.delimiter + process.env.PATH,
      SHIKAKI_HOME: home,
      SHIKAKI_CLI_PATH: bin,
      SHIKAKI_TEST_EARS: ears.file,
      SHIKAKI_DISABLE_LOCAL_MODEL: '1',
      SHELL: '/bin/sh'
    }
  })
  const page = await app.firstWindow()
  try {
    page.setDefaultTimeout(15000)
    page.on('pageerror', (error) => {
      throw error
    })
    const id = (value: string) => page.locator('[data-id="' + value + '"]').first()
    const shot = async (name: string) => {
      if (process.env.SCENE_DIR) await picture(page, path.join(process.env.SCENE_DIR, name + '.png'))
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }
    // A mouth that only writes down what it would say, until the test lets it finish.
    await page.evaluate(() => {
      const own = window as unknown as Said
      let open: SpeechSynthesisUtterance[] = []
      own.said = []
      own.over = () => {
        const all = open
        open = []
        for (const x of all) x.onend?.(new Event('end') as SpeechSynthesisEvent)
      }
      Object.defineProperty(speechSynthesis, 'speak', {
        value: (x: SpeechSynthesisUtterance) => {
          own.said.push(x.text)
          open.push(x)
        }
      })
      Object.defineProperty(speechSynthesis, 'cancel', { value: () => (open = []) })
    })
    const said = () => page.evaluate(() => (window as unknown as Said).said)
    const over = () => page.evaluate(() => (window as unknown as Said).over())
    const phase = (value: string) => page.locator(`[data-id=talkEnd][data-phase="${value}"]`).waitFor()
    const until = async (right: () => boolean | Promise<boolean>, what: string) => {
      for (let i = 0; i < 150; i++) {
        if (await right()) return
        await new Promise((ok) => setTimeout(ok, 50))
      }
      throw Error(what + ' ' + JSON.stringify([ears.told(), await said()]))
    }
    const hint = () => page.locator('.composer textarea').getAttribute('placeholder')
    const log = () => fs.readFileSync(path.join(bin, 'log'), 'utf8')

    // An empty input offers to talk. With words in it the same place sends them.
    await id('talk').waitFor()
    assert.equal(await id('send').count(), 0)
    await page.locator('.composer textarea').fill('x')
    await id('send').waitFor()
    assert.equal(await id('talk').count(), 0)
    await page.locator('.composer textarea').fill('')
    await id('talk').click()
    await phase('listening')
    assert.match((await hint())!, /聞いています/)
    assert.equal(await id('voice').count(), 0)
    for (const value of [0.2, 0.6, 0.5]) ears.hear({ level: value })
    await shot('talk-listening')

    // Words show while they are said, and become a request after a pause.
    ears.hear('時間の丸めを')
    await until(async () => (await hint()) === '時間の丸めを', 'draft')
    await shot('talk-draft')
    ears.hear('時間の丸めを直して。 who')
    await page.locator('.composerBox[data-talking=on]').waitFor()
    await page.getByText('時間の丸めを直して。 who').first().waitFor()
    await until(async () => (await said()).length === 1, 'answer')
    await phase('speaking')
    await until(() => ears.told().at(-1) === 'hold', 'closed ears')
    await shot('talk-speaking')
    // The agent knows that it is heard, and the conversation shows only what was said.
    assert.match(log(), /hears your answer read aloud/)
    assert.equal(await page.getByText('read aloud').count(), 0)
    await over()
    await phase('listening')
    await until(() => ears.told().at(-1) === 'on', 'open ears')

    // Something to decide is said as well, and the rest follows after the decision.
    ears.hear('テストして run')
    await until(async () => (await said()).some((x) => x.startsWith('確認してほしい')), 'ask')
    await over()
    await phase('processing')
    await page.locator('[data-id=allow], .duty button.primary, .askCard button.primary').first().click()
    await until(async () => (await said()).includes('after allow'), 'after the decision')

    // Interrupting closes the mouth and opens the ears.
    await id('talkHush').click()
    await phase('listening')
    await until(() => ears.told().at(-1) === 'on', 'interrupted')

    // What is typed meanwhile is answered aloud, too.
    await page.locator('.composer textarea').fill('typed who')
    await id('send').click()
    await until(async () => (await said()).filter((x) => x.startsWith('mode ')).length === 2, 'typed')
    await page.locator('.composer textarea').press('Escape')
    await phase('listening')

    // The microphone can rest, and the voice can be changed or left out.
    await id('talkMic').click()
    await until(() => ears.told().at(-1) === 'off', 'mic off')
    assert.match((await hint())!, /オフ/)
    await id('talkMic').click()
    await until(() => ears.told().at(-1) === 'on', 'mic on')
    await id('talkSettings').click()
    await shot('talk-settings')
    await page.locator('.menu [data-id=talkSilent]').click()
    const before = (await said()).length
    ears.hear('静かに who')
    await page.getByText('静かに who').first().waitFor()
    await until(async () => (await page.getByText(/said 4/).count()) > 0, 'silent answer')
    await phase('listening')
    assert.equal((await said()).length, before)

    // It ends with a reason, and can begin again.
    ears.hear({ error: 'noMic' })
    await page.locator('.talkNotice').waitFor()
    await shot('talk-ended')
    await id('talkAgain').click()
    await phase('listening')
    assert.equal(await page.locator('.talkNotice').count(), 0)

    // Going to another conversation closes the microphone.
    await page.locator('.sidebar').getByText('Other', { exact: true }).click()
    await id('talk').waitFor()
    await until(() => ears.told().at(-1) === 'gone' || ears.told().at(-1)!.startsWith('start'), 'gone')
    assert.equal(await id('talkEnd').count(), 0)
    console.log('talk ok')
  } finally {
    await app.close()
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
