import type { SkillCommand, SkillReply } from '../shared/skills'
import type { SkillEntry } from '../core/skills/paths'
const { after } = require('node:test') as typeof import('node:test')
const fs = require('node:fs') as typeof import('node:fs')
const { tmpdir } = require('node:os') as typeof import('node:os')
const { join } = require('node:path') as typeof import('node:path')
const { skillService } = require('../dist/main/skills/service') as typeof import('../main/skills/service')
const { open } = require('../dist/main/storage/store') as typeof import('../main/storage/store')
const { skillCommand } = require('../dist/shared/skills') as typeof import('../shared/skills')

const rooms: string[] = []
const stores: { db: { isOpen: boolean; close: () => void } }[] = []
after(() => {
  // Windows removes nothing that is still open.
  for (const { db } of stores) if (db.isOpen) db.close()
  rooms.forEach((x) => fs.rmSync(x, { recursive: true, force: true }))
})
/** A skill service with a home and a database of its own. Nothing outside of them is ever touched. */
function desk(options: { github?: { api: string; raw: string; wait?: number } } = {}) {
  const room = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'shikaki-skills-')))
  rooms.push(room)
  const home = join(room, 'home')
  fs.mkdirSync(home)
  const file = join(room, 'data', 'studio.db')
  fs.mkdirSync(join(room, 'data'))
  const s = open(file)
  stores.push(s)
  const trashed: string[] = []
  const revealed: string[] = []
  const broken = { trash: 0 }
  const picked: { open: string[]; save: string } = { open: [], save: '' }
  const begin = () =>
    skillService(
      {
        s,
        win: {} as Electron.BrowserWindow,
        dialog: {
          showOpenDialog: async () => ({ canceled: !picked.open.length, filePaths: picked.open }),
          showSaveDialog: async () => ({ canceled: !picked.save, filePath: picked.save })
        } as unknown as Electron.Dialog
      },
      {
        reveal: async (path) => {
          revealed.push(path)
        },
        trash: async (path) => {
          if (broken.trash && !--broken.trash) throw Error('Trash')
          const to = join(room, 'trash-' + trashed.length)
          fs.renameSync(path, to)
          trashed.push(to)
        },
        env: {},
        home,
        ...options
      }
    )
  const service = begin()
  const asks =
    (x: typeof service) =>
    (c: SkillCommand): Promise<SkillReply> =>
      x.command(skillCommand.parse(c))
  const ask = asks(service)
  const make = async (name: string, body = 'One\nTwo\nThree\n') =>
    (await ask({ do: 'make', name, description: 'For tests', body })).detail!
  const all = { room, home, file, s, service, ask, make, trashed, revealed, broken, picked }
  return {
    ...all,
    /** The app after it was started once more. */ again: () => ({
      ...all,
      ask: asks(begin()),
      again: () => all
    })
  }
}
const write = (root: string, files: Record<string, string>) => {
  for (const [path, text] of Object.entries(files)) {
    fs.mkdirSync(join(root, path, '..'), { recursive: true })
    fs.writeFileSync(join(root, path), text, { mode: path.endsWith('.sh') ? 0o755 : 0o644 })
  }
}
const entry = (path: string, hash: string, program = false): SkillEntry => ({
  path,
  hash: hash.padEnd(64, '0'),
  size: 1,
  program
})

export type SkillDesk = { desk: typeof desk; entry: typeof entry; write: typeof write }
module.exports = { desk, entry, write }
