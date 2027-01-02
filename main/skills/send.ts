import { randomUUID } from 'node:crypto'
import * as fs from 'node:fs'
import { dirname, join } from 'node:path'
import { commands } from '../../shared/catalog'
import type { Attachment, GivenSkill } from '../../shared/model'
import { readFront } from '../../core/skills/front'
import { isProgram } from '../../core/skills/runs'
import { cleanPath, folderName, limits, skillFile } from '../../core/skills/paths'
import { attached } from '../agents/attached'
import type { Store } from '../context'
import { roomKey, savedRoom } from '../sessions/approved'
import { hashOf, skillsFolder, textOf } from './store'

/** How many characters of the files beside SKILL.md an AI is given that cannot open them itself. */
const room = { files: 16000, alone: 60000, offline: 5000 }
/** The model of this computer refuses more bytes than this, or would only see the end of them. */
const offlineBytes = 10000
/** In tokens, for an AI that did not say how much it reads at once. Models that run at home are smaller. */
const usual = { home: 32000, others: 128000 }
const month = 30 * 24 * 60 * 60 * 1000
/** Files up to this size are compared letter by letter each time, larger ones by size and date. */
const exact = 5 * 1024 * 1024

/** The folders of the skills that go with requests. Agents may read in them without asking. */
export const givenFolder = (s: Store) => join(skillsFolder(s), 'use')
const blob = (s: Store, hash: string) => join(skillsFolder(s), 'blobs', hash.slice(0, 2), hash)

const keyOf = (skill: GivenSkill) => hashOf(JSON.stringify([skill.name, skill.files])).slice(0, 24)
/**
 * Writes the files of a skill where an agent can open them. The name of the folder stands for its contents, so it
 * is written once. Whatever was changed in it since is put right before the next request.
 */
export function layOut(s: Store, skill: GivenSkill) {
  const key = keyOf(skill)
  const top = join(givenFolder(s), key)
  const folder = join(top, folderName(skill.name))
  const sound = () =>
    skill.files.every((x) => {
      const stat = fs.lstatSync(join(folder, ...x.path.split('/')), { throwIfNoEntry: false })
      if (!stat?.isFile() || stat.size !== x.size) return false
      if (process.platform !== 'win32' && !!(stat.mode & 0o100) !== x.program) return false
      return x.size > exact
        ? stat.mtimeMs < fs.statSync(top).birthtimeMs + 60000
        : hashOf(fs.readFileSync(join(folder, ...x.path.split('/')))) === x.hash
    })
  if (!sound()) {
    fs.rmSync(top, { recursive: true, force: true })
    const part = join(givenFolder(s), '.' + randomUUID())
    for (const x of skill.files) {
      const file = join(part, folderName(skill.name), ...cleanPath(x.path).split('/'))
      fs.mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
      fs.copyFileSync(blob(s, x.hash), file)
      // Nobody writes here, and only what was a program in the skill can be started.
      fs.chmodSync(file, x.program ? 0o500 : 0o400)
    }
    fs.renameSync(part, top)
  } else {
    const now = new Date()
    fs.utimesSync(top, now, now)
  }
  return folder
}
const size = (n: number) =>
  n < 1024 ? n + ' B' : n < 1048576 ? Math.ceil(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB'
const closed = (text: string) => text.replaceAll('</skill', '<\\/skill')

/** What an AI is told of a skill: how it works, and its files as a folder or, without one, as text. */
export function tellSkill(s: Store, skill: GivenSkill, provider: string, along = true) {
  const opens = provider === 'ACP' || Object.hasOwn(commands, provider)
  const folder = opens ? layOut(s, skill) : ''
  const text = (hash: string) => textOf(fs.readFileSync(blob(s, hash)))
  const main = text(skill.files.find((x) => x.path === skillFile)!.hash) ?? ''
  const others = skill.files.filter((x) => x.path !== skillFile)
  const lines = [
    `<skill name=${JSON.stringify(skill.name)}>`,
    'The person chose this skill for the request above. Work the way it says.'
  ]
  if (folder)
    lines.push(
      `Its files are in ${JSON.stringify(folder)}. Paths in it are relative to that folder. Read them when the skill refers to them, and change nothing there.`
    )
  if (others.length)
    lines.push(
      'Files:\n' +
        others
          .slice(0, 200)
          .map((x) => `- ${x.path} (${size(x.size)}${isProgram(x) ? ', program' : ''})`)
          .join('\n') +
        (others.length > 200 ? `\n- and ${others.length - 200} more` : '')
    )
  lines.push('SKILL.md:\n' + closed(readFront(main).body))
  // These two open files by themselves. With others nobody knows, so that short ones come along.
  let left =
    !along || ['claude', 'codex'].includes(provider)
      ? 0
      : opens
        ? room.files
        : ['offline', 'local'].includes(provider)
          ? room.offline
          : room.alone
  const missing: string[] = []
  for (const x of others) {
    const body = left > 0 && x.size <= left * 3 && x.size <= limits.text ? text(x.hash) : undefined
    if (body !== undefined && body.length <= left) {
      left -= body.length
      lines.push(`${x.path}:\n${closed(body)}`)
    } else if (!opens) missing.push(x.path)
  }
  if (missing.length)
    lines.push(
      'You cannot open these files here. Say so when the work needs one of them:\n' +
        missing
          .slice(0, 50)
          .map((x) => '- ' + x)
          .join('\n') +
        (missing.length > 50 ? `\n- and ${missing.length - 50} more` : '')
    )
  return lines.join('\n\n') + '\n</skill>'
}
/** About how many tokens a text takes. Other writings than the Latin one need one for nearly every sign. */
function tokensOf(text: string) {
  const plain = text.match(/[\0-\x7f]/g)?.length ?? 0
  return Math.ceil(plain / 4) + text.length - plain
}
/** Whether an AI can read a request at once. A part of its room is left for the answer and its own words. */
function fits(s: Store, { id, provider }: { id: number; provider: string }, text: string) {
  if (provider === 'offline') return Buffer.byteLength(text) <= offlineBytes
  const told = s.load(roomKey(id), savedRoom)?.max
  return tokensOf(text) <= (told || (provider === 'local' ? usual.home : usual.others)) * 0.75
}
/**
 * Puts the words of a skill in the place of its name, right before a request goes out. Nothing of it is ever cut:
 * half of a way of working is worse than none, so that is said instead.
 */
export function withSkills(
  s: Store,
  t: { id: number; provider: string },
  files: Attachment[],
  body: string
): Attachment[] {
  const told = (along: boolean) =>
    files.map((x) =>
      x.skill ? { name: x.name, data: tellSkill(s, x.skill, t.provider, along), told: true } : x
    )
  // The files beside SKILL.md only come along where there is room for them. The AI is told which ones it lacks.
  const out = [true, false].map(told).find((x) => fits(s, t, attached(body, x).body))
  if (!out) throw Error('The skills are too long for this AI.')
  return out
}

/** Folders nobody was given lately can be written again whenever they are needed. */
export async function tidyGiven(s: Store) {
  const root = givenFolder(s)
  // An AI that goes on with a conversation still knows the place it was told.
  const told = new Set(
    s
      .all<{ skills: string }>('select distinct skills from messages where skills is not null')
      .flatMap((x) => (JSON.parse(x.skills) as GivenSkill[]).map(keyOf))
  )
  for (const name of await fs.promises.readdir(root).catch(() => [])) {
    if (told.has(name)) continue
    const stat = await fs.promises.stat(join(root, name)).catch(() => undefined)
    if (stat && stat.mtimeMs < Date.now() - month)
      await fs.promises.rm(join(root, name), { recursive: true, force: true })
  }
}
