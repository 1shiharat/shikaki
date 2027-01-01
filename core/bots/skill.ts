/** Ways of working that are written down: in the library of Shikaki, or where the agent keeps its own. */
export type Skill = { name: string; help: string; from: 'library' | 'agent' }
export const skillLimits = {
  /** How many one bot is given, and how much of their descriptions it is told. */
  chosen: 64,
  name: 120,
  help: 240,
  told: 4000
}
/** What manages a conversation is no way of working, though the agents list it beside the others. */
const managing = new Set(
  'approve bug clear compact context cost debug diff exit feedback goal help hooks init insights login logout memory new permissions plan quit release-notes reload-skills resume status stats todos undo upgrade usage'.split(
    ' '
  )
)
export const isSkill = (name: string, provider: string) =>
  !managing.has(name) && !(provider === 'codex' && name === 'review')

/** What a bot is told of the skills the person chose for it. */
export function skillsOf(list: Skill[], quoted: (text: string) => string) {
  if (!list.length) return []
  const lines: string[] = []
  let used = 0
  for (const x of list) {
    const help = x.help.replace(/\s+/g, ' ').trim()
    const name = `- ${quoted(x.name)}${x.from === 'library' ? ' (read it with “read_skill”)' : ''}`
    const line =
      help && used + name.length + help.length < skillLimits.told ? `${name}: ${quoted(help)}` : name
    used += line.length + 1
    lines.push(line)
  }
  return [
    '## Skills the person chose for you\nBefore work that one of them fits, read it and do as it says. Those without a note are skills of your own program. When one is not there, go on without it.\n' +
      lines.join('\n')
  ]
}
