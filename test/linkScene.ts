const picture = require('./picture.ts')
const { _electron } = require('playwright') as typeof import('playwright')
const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')
const assert: typeof import('node:assert/strict') = require('node:assert/strict')
const { memoryVault, bridge } = require('./fixtures.ts') as {
  memoryVault: (app: import('playwright').ElectronApplication) => Promise<void>
  bridge: (page: import('playwright').Page) => import('../shared/ipc').Bridge['call']
}
type Scene = import('./mcpDouble').Scene
const { double, text } = require('./mcpDouble.ts') as {
  double: (dir: string) => {
    file: string
    set: (scene: Scene) => void
    log: () => Record<string, unknown>[]
    called: (tool: string) => { args: Record<string, unknown> }[]
  }
  text: (value: unknown) => object
}
const reads = { annotations: { readOnlyHint: true } }
const asks = (properties: object, required: string[] = []) => ({
  inputSchema: { type: 'object', properties, required }
})
const tools = [
  {
    name: 'list_mentions',
    title: 'Mentions',
    description: 'Lists the newest messages in which somebody is mentioned.',
    ...asks({
      since: { type: 'string', description: 'The first day, such as 2026-01-31' },
      room: { type: 'string', enum: ['all', 'team'], default: 'all' },
      limit: { type: 'integer', default: 20 }
    }),
    ...reads
  },
  {
    name: 'get_thread',
    title: 'Thread',
    description: 'Reads one thread.',
    ...asks({ id: { type: 'string' } }, ['id']),
    ...reads
  },
  {
    name: 'search_messages',
    title: 'Search',
    description: 'Finds messages by words.',
    ...asks({ query: { type: 'string' } }, ['query'])
  },
  {
    name: 'post_message',
    title: 'Post',
    description: 'Writes a message.',
    ...asks({ text: { type: 'string' } }),
    annotations: { readOnlyHint: false }
  }
]
const now = Date.now()
const mentions = [
  {
    id: 'm1',
    user: { name: 'Aoi' },
    title: 'Plan for the opening',
    preview: 'Could you look at the plan before the meeting? The second page is new.',
    time: new Date(now - 900000).toISOString(),
    permalink: 'https://example.org/m1'
  },
  {
    id: 'm2',
    user: { name: 'River' },
    title: 'Draft of the letter',
    preview: 'The draft is ready. Two places are still open.',
    time: new Date(now - 7200000).toISOString(),
    permalink: 'https://example.org/m2'
  },
  {
    id: 'm3',
    user: { name: 'Sora' },
    title: 'Hours of June',
    preview: 'Please check the hours by Friday.',
    time: new Date(now - 90000000).toISOString(),
    permalink: 'https://example.org/m3'
  }
]
const answers = {
  list_mentions: text({ ok: true, messages: mentions }),
  get_thread: {
    by: 'id',
    each: Object.fromEntries(mentions.map((x) => [x.id, text({ text: x.preview + ' All of it.' })]))
  },
  search_messages: text({ messages: mentions.slice(0, 1) })
}

type Page = import('playwright').Page
type Store = ReturnType<typeof import('../main/storage/store').open>
export type Stage = {
  app: import('playwright').ElectronApplication
  page: Page
  call: import('../shared/ipc').Bridge['call']
  id: (value: string) => import('playwright').Locator
  /** Takes a picture, and sees to it that nothing is wider than its place. */
  shot: (name: string) => Promise<void>
  size: (width: number) => Promise<void>
  theme: (name: 'dark' | 'light') => Promise<void>
  /** Opens the page of connections from the inbox. */
  connectors: () => Promise<void>
  made: ReturnType<typeof double>
  secret: string
}
/** A made-up computer with a server of tools in the settings of another program, and the app on it. */
async function scene(run: (stage: Stage) => Promise<void>, prepare?: (store: Store, home: string) => void) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'linked-')))
  const project = path.join(home, 'Orbit')
  fs.mkdirSync(project)
  const made = double(path.join(home, 'chat'))
  made.set({ tools, answers })
  const secret = String(crypto.randomUUID())
  // What other programs on this made-up computer know.
  fs.writeFileSync(
    path.join(home, '.claude.json'),
    JSON.stringify({
      mcpServers: {
        'team-chat': {
          command: made.file,
          args: ['--quiet'],
          env: { SERVER_KEY: secret, TEAM_ROOMS: 'plans' }
        },
        calendar: { type: 'http', url: 'https://example.org/mcp' }
      }
    })
  )
  const store = require('../dist/main/storage/store.js').open(path.join(home, 'studio.db'))
  const sid: number = Number(store.project(project))
  require('./fixtureTrust.ts')(store, project)
  store.set('active', sid)
  prepare?.(store, home)
  store.db.close()
  const app = await _electron.launch({
    args: ['.', '--user-data-dir=' + home, '--disable-background-networking'],
    env: {
      ...process.env,
      LANG: 'ja_JP.UTF-8',
      HOME: home,
      CLAUDE_CONFIG_DIR: home,
      CODEX_HOME: path.join(home, 'codex'),
      SHIKAKI_HOME: home,
      SHIKAKI_CLI_PATH: '',
      SHIKAKI_TEST_AI: '1',
      SHIKAKI_DISABLE_LOCAL_MODEL: '1',
      SHELL: '/bin/sh'
    }
  })
  try {
    await memoryVault(app)
    await app.evaluate(({ shell }) => {
      Object.defineProperty(shell, 'openExternal', {
        value: async (url: string) => {
          globalThis.link = url
        }
      })
    })
    const page = await app.firstWindow()
    page.setDefaultTimeout(15000)
    page.on('pageerror', (error) => {
      throw error
    })
    const call = bridge(page)
    const id = (value: string) => page.locator('[data-id="' + value + '"]').first()
    const shot = async (name: string) => {
      if (process.env.SCENE_DIR) await picture(page, path.join(process.env.SCENE_DIR, name + '.png'))
      const wide = await page.evaluate(() => [
        // The window itself is never narrower than this. What lies in front of it may be.
        innerWidth < 900 ? 0 : document.documentElement.scrollWidth - innerWidth,
        ...[...document.querySelectorAll('dialog[open], dialog[open] .modalBox > *')].map(
          (x) => x.scrollWidth - x.clientWidth
        )
      ])
      assert.ok(
        wide.every((x) => x <= 0),
        name + ' ' + wide
      )
    }
    const size = async (width: number) => {
      await app.evaluate(({ BrowserWindow }, width) => {
        const win = BrowserWindow.getAllWindows()[0]
        win.setMinimumSize(320, 400)
        win.setContentSize(width, 860)
      }, width)
      await page.waitForFunction((width) => innerWidth === width, width)
    }
    const theme = async (name: 'dark' | 'light') => {
      await page.locator('.pageMenu [data-category=theme]').click()
      await page.locator('[data-theme=' + name + ']').click()
      await page.locator('.pageMenu [data-id=connectors]').click()
    }
    const connectors = async () => {
      await page.locator('button[data-mode=inbox]').click()
      await id('inboxMenu').click()
      await page.locator('.menu [data-id=connectors]').click()
    }
    await size(1320)
    await run({ app, page, call, id, shot, size, theme, connectors, made, secret })
  } catch (error) {
    if (process.env.SCENE_DIR)
      await picture(await app.firstWindow(), path.join(process.env.SCENE_DIR, 'failed.png')).catch(
        () => undefined
      )
    throw error
  } finally {
    await app.close()
    const started = made.log().flatMap((x) => (x.pid ? [Number(x.pid)] : []))
    fs.rmSync(home, { recursive: true, force: true })
    // Nothing that was started for it goes on.
    for (const pid of started) assert.throws(() => process.kill(pid, 0))
  }
}
module.exports = { scene, tools, answers }
