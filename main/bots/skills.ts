import { isSkill, type Skill } from '../../core/bots/skill'
import type { Store } from '../context'
import { installed, shelf as library } from '../playbooks/library'
import { agentCommands, commandKey } from '../sessions/approved'
import { tellSkill } from '../skills/send'
import { entriesOf, skillStore } from '../skills/store'
import type { BotRow } from './service'

/** The skills a bot could be given. They are looked up each time, because they come and go. */
export function skills(s: Store) {
  const shelf = () => installed(s).filter((x) => x.kind === 'skill')
  function list(bot: Pick<BotRow, 'project' | 'provider'>): Skill[] {
    const own = shelf().map((x) => ({ name: x.name, help: x.description, from: 'library' as const }))
    const { root } = s.get<{ root: string }>('select root from projects where id=?', bot.project)
    const others = s
      .load(commandKey(root, bot.provider), agentCommands)
      .filter((x) => isSkill(x.name, bot.provider) && !own.some((y) => y.name === x.name))
      .map((x) => ({ name: x.name, help: x.description, from: 'agent' as const }))
    return [...own, ...others]
  }
  const names = (bot: Pick<BotRow, 'skills'>) => JSON.parse(bot.skills) as string[]
  return {
    list,
    names,
    /** Those of them that are there now, in the order in which they were chosen. */
    chosen(bot: BotRow): Skill[] {
      const wanted = names(bot)
      if (!wanted.length) return []
      const all = new Map(list(bot).map((x) => [x.name, x]))
      return wanted.flatMap((x) => all.get(x) ?? [])
    },
    read(bot: BotRow, name: string) {
      const found = names(bot).includes(name) && shelf().find((x) => x.name === name)
      if (!found) throw Error('There is no such skill among those you read with this tool.')
      // A skill that is a folder is told with the place of its files.
      const row = library(s).own.get(found.digest)?.row
      if (!row) return found.body
      const files = entriesOf(skillStore(s).version(row.id, row.version).files)
      return tellSkill(s, { ref: row.id, name, version: row.version, files }, bot.provider)
    }
  }
}
export type Skills = ReturnType<typeof skills>
