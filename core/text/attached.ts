/** What a stored request says last: the names of the files and skills that went with it. */
const mark = '\n📎 '
/** Stands before the name of a skill, so that it is not taken for a file. */
const skillMark = '✦ '
type Named = { name: string; skill?: unknown }

export function withNames(body: string, files: Named[]) {
  if (!files.length) return body
  return (
    body + mark + files.map((x) => (x.skill ? skillMark : '') + x.name.replaceAll(' · ', ' ')).join(' · ')
  )
}
/** What was sent along of them as a skill. */
export const skillsIn = <T>(files: { skill?: T }[]) => files.flatMap((x) => x.skill ?? [])
export function namesIn(text: string) {
  const [body, line] = text.split(/\n📎 (?=[^\n]*$)/)
  const names = line?.split(' · ') ?? []
  return {
    body,
    files: names.filter((x) => !x.startsWith(skillMark)),
    skills: names.filter((x) => x.startsWith(skillMark)).map((x) => x.slice(skillMark.length))
  }
}
