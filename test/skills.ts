const writing = require('./writing.ts') as import('./writing').Writing
import type { Locator, Page } from 'playwright'
import type { Dialog } from 'electron'
const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const http = require('node:http') as typeof import('node:http')
const { createHash } = require('node:crypto') as typeof import('node:crypto')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { bridge } = require('./fixtures.ts') as {
  bridge: (page: Page) => import('../shared/ipc').Bridge['call']
}
const { claudeDouble } = require('./claudeDouble.ts') as { claudeDouble: (dir: string) => string }
const { open } = require('../dist/main/storage/store.js') as typeof import('../main/storage/store')
const { pack } = require('../dist/core/skills/pack.js') as typeof import('../core/skills/pack')
const { validateArtifact, hash, unmanaged } =
  require('../dist/main/playbooks/library.js') as typeof import('../main/playbooks/library')

const write = (root: string, files: Record<string, string | Buffer>) => {
  for (const [name, data] of Object.entries(files)) {
    fs.mkdirSync(path.join(root, name, '..'), { recursive: true })
    fs.writeFileSync(path.join(root, name), data, { mode: name.endsWith('.sh') ? 0o755 : 0o644 })
  }
}
/** A small picture, so that something in a skill can be seen and not only read. */
const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200"><rect width="320" height="200" rx="18" fill="#dfe9df"/><circle cx="110" cy="100" r="46" fill="#1f6f54"/><path d="M180 70h90M180 100h70M180 130h80" stroke="#1f6f54" stroke-width="12" stroke-linecap="round"/></svg>`
const head = (name: string, description: string, tags = '') =>
  `---\nname: ${name}\ndescription: ${description}\n${tags && `tags: [${tags}]\n`}---\n\n`
const notes = {
  'SKILL.md':
    head(
      'Release notes',
      'Writes the notes of a release from the changes since the last one',
      'writing, git'
    ) +
    '# Release notes\n\n1. Read the changes since the last tag.\n2. Group them by what people notice.\n3. Check the result with `scripts/check.sh`.\n\nThe tone is in [references/tone.md](references/tone.md).\n',
  'references/tone.md': '# Tone\n\nShort lines. Say what changed for the reader.\n',
  'references/example.md': '# Example\n\n- Opening a large folder is faster.\n',
  'assets/layout.svg': svg,
  'scripts/check.sh': '#!/bin/sh\n# Every line begins with a dash.\ngrep -v "^- " "$1" && exit 1 || exit 0\n'
}

/** Skills as folders: made, changed, kept in versions, brought, put into the AIs of this computer, and used. */
async function main() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'skills-')))
  const project = path.join(home, 'Orbit')
  fs.mkdirSync(project)
  write(path.join(home, 'from'), {
    'notes/SKILL.md': notes['SKILL.md'],
    'notes/references/tone.md': notes['references/tone.md'],
    'notes/references/example.md': notes['references/example.md'],
    'notes/assets/layout.svg': notes['assets/layout.svg'],
    'notes/scripts/check.sh': notes['scripts/check.sh'],
    'notes/.env': 'KEY=1',
    'broken.zip': 'PK no',
    'ends/SKILL.md':
      head('Line ends', 'Written on another system').replaceAll('\n', '\r\n') + 'One\r\nTwo\r\n',
    'ends/data.txt': 'first\n',
    'many/SKILL.md':
      '---\nname: Many things\ndescription: Does a lot by itself\nallowed-tools:\n' +
      ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'WebFetch', 'Bash(git status)', 'Bash(git push *)', 'Bash(*)']
        .map((x) => `  - ${x}\n`)
        .join('') +
      '---\n\nThe branch is !`git branch --show-current` now.\n\n- First !`date`\n\n```!\n' +
      Array.from({ length: 24 }, (_, i) => `echo "step ${i + 1}"`).join('\n') +
      '\n```\n',
    ...Object.fromEntries(
      Array.from({ length: 9 }, (_, i) => [`many/scripts/part-${i + 1}.sh`, '#!/bin/sh\necho 1\n'])
    ),
    'extra/list.md': '# List\n',
    'extra/table.csv': 'a,b\n1,2\n'
  })
  // What lies in the folder of an AI already, in a home that belongs to this test.
  write(path.join(home, '.claude/skills'), {
    'tidy/SKILL.md': head('Tidy', 'Sorts the files of a folder') + 'Sort by kind.\n',
    'Interview/SKILL.md': head('Interview', 'Made by hand') + 'Something else.\n'
  })
  const remote: Record<string, [string, string]> = {
    'skills/review/SKILL.md': [
      head('Careful review', 'Looks for what a change could break') + 'Read the tests first.\n',
      '100644'
    ],
    'skills/review/questions.md': ['# Questions\n\n- What if it is empty?\n', '100644']
  }
  const sha = 'b'.repeat(40)
  const blob = (text: string) =>
    createHash('sha1')
      .update(`blob ${Buffer.byteLength(text)}\0` + text)
      .digest('hex')
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(req.url!)
    if (url === '/repos/orbit/skills/commits/main') return res.end(sha)
    const tree = /\/git\/trees\/b+(?::(.*))?\?recursive=1$/.exec(url)
    const below = tree?.[1] ? tree[1] + '/' : ''
    if (tree)
      return res.end(
        JSON.stringify({
          tree: Object.entries(remote)
            .filter(([x]) => x.startsWith(below))
            .map(([x, [text, mode]]) => ({
              path: x.slice(below.length),
              mode,
              type: 'blob',
              size: Buffer.byteLength(text),
              sha: blob(text)
            }))
        })
      )
    const raw = remote[url.replace(`/raw/orbit/skills/${sha}/`, '')]
    res.writeHead(raw ? 200 : 404).end(raw?.[0])
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  const file = path.join(home, 'studio.db')
  const release = (version: number, text: string, note: string) => {
    const entry = validateArtifact({
      kind: 'skill',
      name: 'Trip plan',
      description: 'Turns notes into a plan for every day',
      version,
      body: pack({
        note,
        base: '',
        files: [
          { path: 'SKILL.md', text, program: false },
          { path: 'template.md', text: '# Morning\n\n# Evening\n', program: false }
        ]
      }),
      permissions: ['instructions'],
      work: ''
    })
    return { ...entry, ...unmanaged, author: 'Mika', mode: 'recommended', digest: hash(entry) }
  }
  const trip = (second: string, last: string) =>
    head('Trip plan', 'Turns notes into a plan for every day', 'writing') +
    `# Trip plan\n\n${second}\n\nLeave room for a walk.\n\nAsk when something is unclear.\n\n${last}\n`
  const db = open(file)
  const bin = path.join(home, 'bin')
  claudeDouble(bin)
  db.run("update threads set provider='claude' where id=?", Number(db.project(project)))
  require('./fixtureTrust.ts')(db, project)
  const first = release(1, trip('Begin with the weather.', 'End with what to pack.'), '')
  db.set('library:personal', [first])
  db.db.close()

  const env: Record<string, string | undefined> = {
    ...process.env,
    SHIKAKI_CLI_PATH: bin,
    SHIKAKI_TEST_AI: '1',
    SHIKAKI_TEST_GITHUB: 'http://127.0.0.1:' + (server.address() as import('node:net').AddressInfo).port,
    LANG: 'ja_JP.UTF-8',
    HOME: home,
    USERPROFILE: home,
    SHIKAKI_HOME: home,
    SHIKAKI_DISABLE_LOCAL_MODEL: '1',
    SHELL: '/bin/sh'
  }
  // They would lead to the real folders of whoever runs this.
  delete env.CLAUDE_CONFIG_DIR
  delete env.CODEX_HOME
  const start = async () => {
    const app = await _electron.launch({
      args: [
        '.',
        '--user-data-dir=' + home,
        '--disable-background-networking',
        '--disable-backgrounding-occluded-windows'
      ],
      env: env as Record<string, string>
    })
    const w = await app.firstWindow()
    w.setDefaultTimeout(8000)
    w.on('pageerror', (error) => {
      throw error
    })
    return { app, w, call: bridge(w) }
  }
  let { app, w, call } = await start()
  const id = (value: string) => w.locator(`[data-id="${value}"]:visible`).first()
  const row = (name: string) => w.locator(`.skillRow[data-path="${name}"]`)
  const item = (value: string) => w.locator(`.menu [data-id="${value}"]`)
  const accept = () => w.locator('dialog.verify [data-id=acceptDecision]').click()
  const undo = () => w.locator('.toast button:not(.iconButton)').last().click()
  const editor = () => w.locator('.skillPane .cm-content')
  const skill = (name: string) =>
    call('skills', { do: 'list' }).then((x) => x.list!.find((y) => y.name === name))
  const detail = async (name: string) =>
    (await call('skills', { do: 'open', ref: (await skill(name))!.ref })).detail!
  const textIn = async (name: string, at = 'SKILL.md') => {
    const entry = (await detail(name)).versions[0].files.find((x) => x.path === at)!
    return (await call('skills', { do: 'file', hash: entry.hash, path: at })).file!.text!
  }
  const until = async (read: () => Promise<unknown>, what: string) => {
    for (let i = 0; i < 60; i++) {
      if (await read().catch(() => false)) return
      await new Promise((ok) => setTimeout(ok, 100))
    }
    throw Error('Waited for ' + what)
  }
  const pick = (...paths: string[]) =>
    app.evaluate(({ dialog }, filePaths) => {
      dialog.showOpenDialog = (async () => ({
        canceled: !filePaths.length,
        filePaths
      })) as unknown as Dialog['showOpenDialog']
    }, paths)
  /** Drops files the way the system does it, which nothing inside of a page could imitate. */
  const dropOn = async (target: Locator, files: string[]) => {
    const box = (await target.boundingBox())!
    const cdp = await w.context().newCDPSession(w)
    const data = { items: [], files, dragOperationsMask: 1 }
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2, data }
    // A hand that holds still goes on saying so.
    for (const type of ['dragEnter', 'dragOver', 'dragOver', 'drop'] as const)
      await cdp.send('Input.dispatchDragEvent', { type, ...at })
    await cdp.detach()
  }
  const library = async () => {
    await id('settings').click()
    await w.locator('.pageMenu [data-id=library]').click()
    await w.locator('.libraryPage, .skillPage').waitFor()
  }
  /** Each scene in both widths and both schemes, so that one look shows what breaks. */
  const shot = async (name: string) => {
    if (process.env.SCENE_DIR) {
      const lang = process.env.SCENE_LANG ?? 'ja'
      for (const scheme of ['light', 'dark'] as const) {
        await w.emulateMedia({ colorScheme: scheme })
        for (const width of [1440, 900]) {
          await app.evaluate(
            ({ BrowserWindow }, x) => BrowserWindow.getAllWindows()[0].setContentSize(x, 860),
            width
          )
          await w.waitForTimeout(350)
          await picture(w, path.join(process.env.SCENE_DIR, `${name}-${lang}-${scheme}-${width}.png`))
          assert.ok(await w.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name)
        }
      }
      await w.emulateMedia({ colorScheme: 'light' })
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 860))
      await w.waitForTimeout(250)
    }
  }
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 860))

    await id('settings').waitFor()
    if (process.env.SCENE_DIR) {
      await w.evaluate((lang) => {
        localStorage.setItem('lang', lang)
        localStorage.setItem('options', JSON.stringify({ system: true }))
        for (const key of ['lang', 'options']) dispatchEvent(new StorageEvent('storage', { key }))
      }, process.env.SCENE_LANG ?? 'ja')
    }

    // ── Made here ────────────────────────────────────────────────────────────────────
    await library()
    await id('makeItem').click()
    await item('make-skill').click()
    await w.locator('[name=itemName]').fill('Interview')
    await w.locator('[name=itemBody]').fill('Ask one question at a time.')
    await id('makeSkill').click()
    await id('skillPage').waitFor()
    assert.equal(await w.locator('.skillTitle h1').innerText(), 'Interview')
    await id('skillPurpose').fill('Prepares the questions of an interview')
    await id('skillTags').fill('people, writing')
    await editor().click()
    await w.keyboard.press('ControlOrMeta+End')
    await w.keyboard.type('\nEnd with an open question.')
    await id('skillSave').waitFor()
    assert.match(await row('SKILL.md').getAttribute('data-mark').then(String), /changed/)

    // Files are made, renamed and moved without the mouse as well.
    await id('skillAdd').click()
    await item('skillNewFile').click()
    await id('skillFileName').fill('.env')
    await id('skillFileName').press('Enter')
    await id('skillFileName').fill('lists/questions.md')
    await id('skillFileName').press('Enter')
    await row('lists/questions.md').waitFor()
    await editor().click()
    await w.keyboard.type('- What do you do first?')
    await row('lists/questions.md').click()
    await w.keyboard.press('F2')
    await id('skillFileName').fill('opening.md')
    await id('skillFileName').press('Enter')
    await row('lists/opening.md').waitFor()
    await dropOn(row('lists'), [path.join(home, 'from/extra/table.csv'), path.join(home, 'from/extra')])
    await row('lists/extra/list.md').waitFor()
    await row('lists/table.csv').waitFor()
    await row('lists/table.csv').focus()
    await w.keyboard.press('Delete')
    await row('lists/table.csv').waitFor({ state: 'detached' })
    await undo()
    await row('lists/table.csv').waitFor()
    await row('lists/table.csv').dragTo(w.locator('.skillTree .findBox'))
    await row('table.csv').waitFor()
    await id('skillChanges').click()
    await shot('edit')
    await id('skillChanges').click()

    // Leaving would lose it, so it is asked.
    await id('skillBack').click()
    await w.locator('dialog.verify [data-id=cancelDecision]').click()
    await row('table.csv').waitFor()
    await w.locator('[name=skillNote]').fill('The first questions')
    await w.keyboard.press('ControlOrMeta+s')
    await id('skillSave').waitFor({ state: 'detached' })
    let now = await detail('Interview')
    assert.equal(now.version, 2)
    assert.equal(now.description, 'Prepares the questions of an interview')
    assert.deepEqual(now.tags, ['people', 'writing'])
    assert.deepEqual(
      now.versions[0].files.map((x) => x.path).sort(),
      ['SKILL.md', 'lists/extra/list.md', 'lists/extra/table.csv', 'lists/opening.md', 'table.csv'].sort()
    )
    assert.match(await textIn('Interview'), /End with an open question\.$/)

    // What looks like a key is asked about, with the place where it stands.
    await row('lists/opening.md').click()
    await editor().click()
    await w.keyboard.press('ControlOrMeta+End')
    await w.keyboard.type('\n' + 'AKIA' + 'QWERTYUIOPASDFGH')
    await id('skillKeep').click()
    assert.match(await w.locator('dialog.verify').innerText(), /lists\/opening\.md:2/)
    await shot('secret')
    await w.locator('dialog.verify [data-id=cancelDecision]').click()
    await id('skillDiscard').click()
    await accept()
    await id('skillSave').waitFor({ state: 'detached' })

    // Finding looks into the files, too.
    await id('skillFileSearch').fill('open question')
    await w.locator('.skillRow small').filter({ hasText: 'End with an open question' }).waitFor()
    await id('skillFileSearch').press('Escape')

    // ── Versions ─────────────────────────────────────────────────────────────────────
    await w.locator('[data-tab=history]').click()
    await w.locator('[data-version="2"]').waitFor()
    await w.locator('.versionFiles button').filter({ hasText: 'SKILL.md' }).click()
    await w.locator('.versionPatch').getByText('End with an open question.').waitFor()
    await shot('history')
    await w.locator('[data-version="1"]').click()
    await id('skillRestore').click()
    await w.locator('[data-version="3"]').waitFor()
    assert.equal((await detail('Interview')).versions[0].files.length, 1)
    await undo()
    await w.locator('[data-version="4"]').waitFor()
    assert.equal((await detail('Interview')).versions[0].files.length, 5)

    // ── The AIs of this computer ─────────────────────────────────────────────────────
    const claude = path.join(home, '.claude/skills')
    const spot = (name: string) => w.locator(`li[data-spot=${name}]`)
    await w.locator('[data-tab=places]').click()
    await w.locator('li[data-spot=claude][data-place=foreign]').waitFor()
    await spot('claude').locator('[data-id=placeIn]').click()
    assert.match(await id('skillOccupied').innerText(), /Interview/)
    await w.keyboard.press('Escape')
    await id('skillOccupied').waitFor({ state: 'detached' })
    assert.match(fs.readFileSync(path.join(claude, 'Interview/SKILL.md'), 'utf8'), /Made by hand/)
    await spot('agents').locator('[data-id=placeIn]').click()
    await w.locator('li[data-spot=agents][data-place=latest]').waitFor()
    const agents = path.join(home, '.agents/skills/Interview')
    assert.ok(fs.existsSync(path.join(agents, 'lists/opening.md')))
    fs.appendFileSync(path.join(agents, 'SKILL.md'), '\nWritten there.\n')
    await w.locator('[data-tab=files]').click()
    await w.locator('[data-tab=places]').click()
    await w.locator('li[data-spot=agents][data-place=changed]').waitFor()
    await shot('places')
    await spot('agents').locator('[data-id=placeBring]').click()
    await until(async () => /Written there/.test(await textIn('Interview')), 'the change to come back')
    await w.locator('li[data-spot=agents][data-place=latest]').waitFor()
    await spot('agents').locator('[data-id=placeOut]').click()
    await w.locator('li[data-spot=agents][data-place=none]').waitFor()
    assert.ok(!fs.existsSync(agents))

    // ── From elsewhere ───────────────────────────────────────────────────────────────
    await id('skillBack').click()
    await w.locator('.libraryPage').waitFor()
    // What was wrong with a name above is still said, and leaves the button free.
    await id('bringSkills').click()
    await w.locator('[data-seen=claude]').waitFor()
    await shot('bring')
    await pick(path.join(home, 'from/broken.zip'))
    await id('bringArchive').click()
    await w.locator('#skillBring [role=alert], [data-id=skillBring] [role=alert]').waitFor()
    await w.locator('[name=skillUrl]').fill('https://example.org/orbit/skills')
    await id('readGitHub').click()
    await w.locator('[data-id=skillBring] [role=alert]').waitFor()
    await w.locator('[name=skillUrl]').fill('https://github.com/orbit/skills/tree/main/skills')
    await id('readGitHub').click()
    await w.locator('[data-found="Careful review"]').waitFor()
    await id('skillTake').click()
    await id('skillPage').waitFor()
    assert.equal((await detail('Careful review')).versions[0].files.length, 2)
    await id('skillBack').click()

    // A folder that can run something shows what before it comes in.
    await dropOn(w.locator('.shelf'), [path.join(home, 'from/notes')])
    await w.locator('[data-found="Release notes"]').waitFor()
    await shot('found')
    await id('skillTake').click()
    await w.locator('[data-id=skillBring]').getByText('scripts/check.sh').first().waitFor()
    assert.equal(await skill('Release notes'), undefined)
    await shot('runs')
    await id('skillTrust').click()
    await id('skillPage').waitFor()
    await row('assets/layout.svg').click()
    await w.locator('[data-view=read]').first().click()
    await w.locator('.skillPicture img').waitFor()
    await shot('picture')
    assert.ok(!(await detail('Release notes')).versions[0].files.some((x) => x.path === '.env'))
    await id('skillBack').click()

    // Much of it is folded, and as long as it is, that is said.
    await dropOn(w.locator('.shelf'), [path.join(home, 'from/many')])
    await w.locator('[data-found="Many things"]').waitFor()
    await id('skillTake').click()
    await id('runFolded').waitFor()
    assert.equal(await w.locator('.skillRuns').getByText('Bash(*)', { exact: true }).count(), 0)
    await shot('fix-runs-folded')
    await id('runOpenAll').click()
    await id('runFolded').waitFor({ state: 'detached' })
    await w.locator('.skillRuns').getByText('Bash(*)', { exact: true }).waitFor()
    await w.locator('.skillRuns').getByText('echo "step 24"').waitFor()
    assert.equal(await w.locator('.skillRuns [data-kind=program] li').count(), 9)
    await shot('fix-runs-open')
    await w.keyboard.press('Escape')
    if (await w.locator('dialog.verify').isVisible()) await accept()
    await w.locator('[data-id=skillBring]').waitFor({ state: 'detached' })
    assert.equal(await skill('Many things'), undefined)

    // ── What is written stays ────────────────────────────────────────────────────────
    await dropOn(w.locator('.shelf'), [path.join(home, 'from/ends')])
    await w.locator('[data-found="Line ends"]').waitFor()
    await id('skillTake').click()
    await id('skillPage').waitFor()
    await w.locator('.skillPane .cm-line').filter({ hasText: 'One' }).click()
    await w.keyboard.press('End')
    await w.keyboard.type(' more')
    await w.locator('[data-view=diff]').click()
    await until(async () => (await w.locator('.skillBody .line.plus').count()) === 1, 'one changed line')
    await w.locator('[data-view=edit]').click()
    await dropOn(w.locator('.skillTree'), [path.join(home, 'from/extra')])
    await row('extra/list.md').waitFor()
    await row('SKILL.md').click()
    await w.locator('.skillPane .cm-line').filter({ hasText: 'Two' }).click()
    await w.keyboard.press('End')
    await w.keyboard.type(' later')
    await undo()
    await row('extra/list.md').waitFor({ state: 'detached' })
    await w.locator('.skillPane .cm-line').filter({ hasText: 'Two later' }).waitFor()
    // Another file only takes the place of unsaved words when the person says so.
    await row('data.txt').click()
    await editor().click()
    await w.keyboard.type('mine ')
    await pick(path.join(home, 'from/extra/table.csv'))
    await row('data.txt').click({ button: 'right' })
    await item('skillReplaceFile').click()
    assert.match(await w.locator('dialog.verify').innerText(), /data\.txt/)
    await w.locator('dialog.verify [data-id=cancelDecision]').click()
    await w.locator('.skillPane .cm-line').filter({ hasText: 'mine ' }).waitFor()
    await id('skillKeep').click()
    await id('skillSave').waitFor({ state: 'detached' })
    assert.match(await textIn('Line ends'), /\r\n\r\nOne more\r\nTwo later\r\n$/)
    // Every place a search finds is a stop of its own for the keyboard.
    await id('skillFileSearch').fill('te')
    await w.locator('.skillRow small').filter({ hasText: 'Two later' }).waitFor()
    await id('skillFileSearch').press('ArrowDown')
    for (const text of ['Written on', 'Two later']) {
      await w.locator('.skillRow:focus').filter({ hasText: text }).waitFor()
      await w.keyboard.press('ArrowDown')
    }
    // The last key moves the focus with the next picture, which must not come after this.
    await w.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))))
    await id('skillFileSearch').focus()
    await id('skillFileSearch').press('Escape')

    // ── One folder, two skills ───────────────────────────────────────────────────────
    await w.locator('[data-tab=places]').click()
    await spot('agents').locator('[data-id=placeIn]').click()
    await w.locator('li[data-spot=agents][data-place=latest]').waitFor()
    await id('skillBack').click()
    await id('makeItem').click()
    await item('make-skill').click()
    await w.locator('[name=itemName]').fill('Line-ends')
    await w.locator('[name=itemBody]').fill('Says how lines end.')
    await id('makeSkill').click()
    await id('skillPage').waitFor()
    await w.locator('[data-tab=places]').click()
    await w.locator('li[data-spot=agents][data-place=taken]').waitFor()
    await spot('agents').locator('[data-id=placeIn]').click()
    await id('skillOccupied').waitFor()
    await shot('fix-occupied')
    await id('placeBeside').click()
    await w.locator('li[data-spot=agents][data-place=latest]').waitFor()
    const beside = path.join(home, '.agents/skills/Line-ends-2/SKILL.md')
    assert.match(fs.readFileSync(beside, 'utf8'), /Says how/)
    assert.match(fs.readFileSync(path.join(home, '.agents/skills/Line-ends/SKILL.md'), 'utf8'), /Two later/)
    // What the person changed there makes room, and comes back from the list.
    fs.appendFileSync(beside, '\nA word of my own.\n')
    await w.locator('[data-tab=files]').click()
    await w.locator('[data-tab=places]').click()
    await w.locator('li[data-spot=agents][data-place=changed]').waitFor()
    await spot('agents').locator('[data-id=placeIn]').click()
    await id('placeYes').click()
    await id('skillCopies').waitFor()
    assert.ok(!/of my own/.test(fs.readFileSync(beside, 'utf8')))
    await shot('fix-kept')
    await id('copyBack').click()
    await w.locator('li[data-spot=agents][data-place=changed]').waitFor()
    assert.match(fs.readFileSync(beside, 'utf8'), /of my own/)
    await id('skillBack').click()

    // What the AIs have already, as a choice of what is wanted.
    await id('bringSkills').click()
    await w.locator('[data-seen=claude] button').click()
    await w.locator('[data-found=Interview] [data-fate=into]').waitFor()
    await w.locator('[data-found=Interview] input').uncheck()
    await id('skillTake').click()
    await until(async () => !!(await skill('Tidy')), 'the skill of the AI')
    await id('skillBack').click()
    await w.locator('.shelfCard').filter({ hasText: 'Tidy' }).waitFor()
    await shot('shelf')

    // ── Out again ────────────────────────────────────────────────────────────────────
    const zip = path.join(home, 'out.zip')
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = (async () => ({
        canceled: false,
        filePath
      })) as unknown as Dialog['showSaveDialog']
    }, zip)
    await w.locator('.shelfCard .shelfOpen').filter({ hasText: 'Release notes' }).click()
    await id('skillMenu').click()
    await item('skillZip').click()
    await until(async () => fs.existsSync(zip), 'the archive')
    await id('skillMenu').click()
    await item('skillDrop').click()
    await accept()
    await w.locator('.libraryPage').waitFor()
    assert.equal(await skill('Release notes'), undefined)
    await undo()
    await until(async () => !!(await skill('Release notes')), 'the skill to come back')
    await w.locator('.shelfCard').filter({ hasText: 'Release notes' }).waitFor()
    // An archive that takes the place of everything is asked about in the same way.
    await pick(zip)
    await w.locator('.shelfCard .shelfOpen').filter({ hasText: 'Tidy' }).click()
    await id('skillAdd').click()
    await item('skillReplaceAll').click()
    await id('skillAsk').getByText('scripts/check.sh').first().waitFor()
    assert.equal(await id('skillSave').count(), 0)
    await id('skillTrust').click()
    await row('scripts/check.sh').waitFor()
    await undo()
    await id('skillSave').waitFor({ state: 'detached' })
    await id('skillBack').click()
    // The same once more is nothing new.
    await pick(zip)
    await id('bringSkills').click()
    await id('bringArchive').click()
    await w.locator('[data-found="Release notes"][data-fate=none]').waitFor()
    assert.ok(await id('skillTake').isDisabled())
    await w.keyboard.press('Escape')
    if (await w.locator('dialog.verify').isVisible()) await accept()
    await w.locator('[data-id=skillBring]').waitFor({ state: 'detached' })

    // ── With a message ───────────────────────────────────────────────────────────────
    await w.locator('.shelfCard .shelfOpen').filter({ hasText: 'Release notes' }).click()
    await id('useSkill').click()
    const composer = writing(w)
    const chips = w.locator('main .composer .skillChip')
    await composer.waitFor()
    await chips.filter({ hasText: 'Release notes' }).waitFor()
    await composer.fill('/inter')
    const offered = w.locator('main .composer [role=option]').filter({ hasText: 'Interview' })
    await offered.waitFor()
    await shot('slash')
    await w.keyboard.press('Enter')
    await until(async () => (await chips.count()) === 2, 'two skills')
    assert.equal(await composer.inputValue(), '')
    await w.keyboard.press('Backspace')
    await until(async () => (await chips.count()) === 1, 'one skill')
    await id('add').click()
    await item('skillMenu').click()
    await id('skillPicker').waitFor()
    await w.locator('[data-id=skillPicker] [data-ref]').first().waitFor()
    await shot('picker')
    await w.locator('[data-id=skillPicker] input').fill('careful')
    await w.keyboard.press('Enter')
    await id('skillPicker').waitFor({ state: 'detached' })
    await until(async () => (await chips.count()) === 2, 'the chosen one')
    await composer.fill('What did we finish this week?')
    await shot('chips')
    await app.close()
    ;({ app, w, call } = await start())
    // They wait together with the words.
    await until(
      async () => (await w.locator('main .composer .skillChip').count()) === 2,
      'the skills after a restart'
    )
    await writing(w).press('Enter')
    await w.locator('main [data-skill]').filter({ hasText: 'Release notes' }).waitFor()
    await w.locator('main [data-skill]').filter({ hasText: 'Careful review' }).waitFor()
    assert.equal(await w.locator('main .composer .skillChip').count(), 0)
    await until(async () => (await skill('Release notes'))!.times === 1, 'the count')
    await until(async () => !(await call('state')).running.length, 'the answer')
    // The program itself was told how the skill works, where its files are, and that it may read them.
    const log = fs
      .readFileSync(path.join(bin, 'log'), 'utf8')
      .trim()
      .split('\n')
      .map((x) => JSON.parse(x) as { args?: string[]; text?: string })
    const told = log.find((x) => x.text?.includes('<skill name="Release notes">'))!.text!
    assert.match(told, /^What did we finish this week\?/)
    assert.match(told, /Group them by what people notice/)
    assert.match(told, /<skill name="Careful review">/)
    const given = JSON.parse(/Its files are in ("[^"]+")/.exec(told)![1]) as string
    assert.match(fs.readFileSync(path.join(given, 'scripts/check.sh'), 'utf8'), /begins with a dash/)
    const rule = log
      .flatMap((x) => x.args ?? [])
      .join(' ')
      .match(/Read\(\/\/([^)]+)\/\*\*\)/)![1]
    // On Windows a rule names the drive as a folder, without its colon.
    const named = given
      .replaceAll('\\', '/')
      .replace(/^([A-Za-z]):/, (_, drive: string) => '/' + drive.toLowerCase())
    assert.ok(named.startsWith('/' + rule + '/'), `${rule} ${given}`)
    await shot('sent')

    // ── The same once more ───────────────────────────────────────────────────────────
    const chip = w.locator('main .composer .skillChip')
    const words = writing(w)
    const both = (what: string) => until(async () => (await chip.count()) === 2, what)
    await id('editAgain').click()
    await both('the skills of an edited request')
    assert.equal(await words.inputValue(), 'What did we finish this week?')
    await words.fill('')
    await w.keyboard.press('Backspace')
    await w.keyboard.press('Backspace')
    await until(async () => (await chip.count()) === 0, 'no skills')
    await w.keyboard.press('ArrowUp')
    await both('the skills of the last request')
    // Words that take the place of others bring their own skills and no others.
    await w.locator('main .composer .skillChip button').last().click()
    await words.fill('/inter')
    await w.locator('main .composer [role=option]').filter({ hasText: 'Interview' }).waitFor()
    await w.keyboard.press('Enter')
    await chip.filter({ hasText: 'Interview' }).waitFor()
    await id('editAgain').click()
    await chip.filter({ hasText: 'Careful review' }).waitFor()
    await both('only the skills of that request')
    assert.equal(await chip.filter({ hasText: 'Interview' }).count(), 0)
    // A skill that was made while others were chosen is there as well.
    await w.locator('main .composer .skillChip button').last().click()
    await library()
    await id('makeItem').click()
    await item('make-skill').click()
    await w.locator('[name=itemName]').fill('Just made')
    await w.locator('[name=itemBody]').fill('Brand new.')
    await id('makeSkill').click()
    await id('skillPage').waitFor()
    await id('useSkill').click()
    await both('the new skill')
    await words.fill('Once more, but deaf')
    await w.waitForTimeout(400)
    assert.equal(await w.locator('main .composer .skillChip[data-gone=true]').count(), 0)
    await words.press('Enter')
    await until(async () => (await call('state')).running.length, 'the start')
    await until(async () => (await chip.count()) === 0, 'the skills to be sent')
    await call('stop', { sid: (await call('state')).running[0] })
    await id('retry').click()
    await both('the skills of a stopped request')
    assert.equal(await words.inputValue(), 'Once more, but deaf')
    await shot('fix-chips')
    await words.fill('Only words')
    while (await chip.count()) await w.locator('main .composer .skillChip button').first().click()
    await words.press('Enter')
    await until(async () => (await id('editAgain').count()) && !(await words.inputValue()), 'words alone')
    await until(async () => !(await call('state')).running.length, 'the answer to words')
    await w.locator('[data-id=editAgain]').first().click()
    await both('the skills of the first request')
    await w.locator('[data-id=editAgain]').last().click()
    await until(async () => (await chip.count()) === 0, 'no skills for words alone')
    assert.equal(await words.inputValue(), 'Only words')
    await w.locator('[data-id=editAgain]').nth(1).click()
    await both('the skills of the second request')
    // Only skills were sent: the sentence that stood for the words does not come back as words.
    await words.fill('')
    await words.press('Enter')
    await until(async () => (await chip.count()) === 0, 'the skills alone')
    await until(async () => !(await call('state')).running.length, 'the answer')
    await words.press('ArrowUp')
    await both('the skills alone once more')
    assert.equal(await words.inputValue(), '')
    // A copy of the conversation knows them as well.
    const sid = (await call('state')).t!.id
    const until2 = (await call('history', { sid, before: Number.MAX_SAFE_INTEGER })).at(-1)!.id
    await call('fork', { sid, until: until2 })
    const copied = (await call('state')).t!.id
    assert.notEqual(copied, sid)
    const asked = (await call('history', { sid: copied, before: Number.MAX_SAFE_INTEGER })).filter(
      (x) => x.role === 'user'
    )
    assert.equal(asked[0].skills!.length, 2)

    // ── Together with an organization ────────────────────────────────────────────────
    await library()
    await w.locator('.shelfCard .shelfOpen').filter({ hasText: 'Trip plan' }).click()
    await id('skillPage').waitFor()
    await shot('shared')
    await id('skillOwn').click()
    await until(async () => (await id('skillPage').getAttribute('data-ref'))!.length === 36, 'the copy')
    await w.locator('.skillPane .cm-line').filter({ hasText: 'Begin with the weather.' }).click()
    await w.keyboard.press('End')
    await w.keyboard.type(' Number them.')
    await id('skillKeep').click()
    await id('skillSave').waitFor({ state: 'detached' })
    await app.close()
    const late = open(file)
    // From here on the same library belongs to an organization, so what it decides can be seen as well.
    const org = '11111111-1111-4111-8111-111111111111'
    late.set('org', {
      org,
      version: 1,
      schema: 1,
      name: 'Orbit',
      person: 'Kai',
      team: '',
      access: 'owner',
      rights: ['use', 'read', 'publish'],
      policy: {}
    })
    late.set('loginChecked:' + org, Date.now())
    late.set('library:' + org, [
      first,
      release(
        2,
        trip('Begin with the weather, hour by hour.', 'End with what to pack for rain.'),
        'Rain belongs to every plan'
      ),
      {
        ...release(
          3,
          trip('Begin with the weather, hour by hour.', 'End with what to pack for rain.') +
            '\nSay thanks.\n',
          'A friendlier end'
        ),
        state: 'review',
        mode: 'optional'
      }
    ])
    late.db.close()
    ;({ app, w, call } = await start())
    await library()
    const own = (await call('skills', { do: 'list' })).list!.find((x) => x.name === 'Trip plan' && x.id)!
    await w.locator(`.shelfCard[data-ref="${own.ref}"] .shelfOpen`).click()
    await id('skillNewer').waitFor()
    await shot('newer')
    await id('skillFollow').click()
    await id('skillClash').waitFor()
    assert.ok(await id('settleClash').isDisabled())
    await shot('clash')
    await w.locator('[data-id=skillClash] [data-piece] button').first().click()
    await id('settleClash').click()
    await id('skillClash').waitFor({ state: 'detached' })
    await id('skillNewer').waitFor({ state: 'detached' })
    const joined = (await call('skills', { do: 'open', ref: own.ref })).detail!
    const body = await call('skills', {
      do: 'file',
      hash: joined.versions[0].files.find((x) => x.path === 'SKILL.md')!.hash,
      path: 'SKILL.md'
    })
    assert.match(body.file!.text!, /Number them\.[\s\S]*for rain\./)

    // What was changed here can be offered to everybody, and is shown before it leaves.
    await id('skillMenu').click()
    await item('skillOffer').click()
    await w.locator('[name=offerNote]').fill('Numbers help on long trips')
    await w.locator('.offerChanges').getByText('SKILL.md').waitFor()
    await shot('offer')
    await w.locator('[data-id=skillOffer] .modalFoot button').first().click()
    await id('skillBack').click()
    // Somebody else offered something, and the difference is the first thing to see.
    await w.locator('.filterBar .countBadge').click()
    await w.locator('.shelfCard .shelfOpen').filter({ hasText: 'Trip plan' }).first().click()
    await id('skillWaits').waitFor()
    await w.locator('.versionPatch').getByText('Say thanks.').waitFor()
    await shot('review')
    await w.locator('[data-tab=team]').click()
    await shot('team')
    console.log('Folders, versions, places, bringing, choosing and following skills OK')
  } catch (error) {
    console.error(error)
    if (process.env.SCENE_DIR)
      await picture(w, path.join(process.env.SCENE_DIR, 'failed.png')).catch(() => undefined)
    throw error
  } finally {
    await app.close().catch(() => undefined)
    server.close()
    fs.rmSync(home, { recursive: true, force: true })
  }
}
main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
