import {
  Check,
  Globe,
  ListChecks,
  MessageSquareText,
  Palette,
  Puzzle,
  Sparkles,
  SquareTerminal,
  Wrench
} from 'lucide-react'
import { playbook, tool, type Artifact, type Release } from '../../core/playbooks/library'
import { Markdown } from '../sessions/markdown'
import { tr } from '../i18n'

export type Kind = Artifact['kind']
export const kinds = {
  skill: Sparkles,
  playbook: ListChecks,
  tool: Wrench,
  plugins: Puzzle,
  theme: Palette
} as const
export const kindList = Object.keys(kinds) as Kind[]

const parse = <T,>(body: string, read: (value: unknown) => T | undefined) => {
  try {
    return read(JSON.parse(body))
  } catch {
    return undefined
  }
}
export const readSteps = (body: string) => parse(body, (x) => playbook.safeParse(x).data)
export const readTool = (body: string) => parse(body, (x) => tool.safeParse(x).data)

/** What goes into the prompt box. A playbook is stored as data but reads as a numbered list. */
export function asPrompt(item: Pick<Artifact, 'kind' | 'body' | 'name'>) {
  const plan = item.kind === 'playbook' ? readSteps(item.body) : undefined
  if (!plan) return item.body
  const extra = [...plan.skills, ...plan.tools]
  return [
    item.name,
    plan.steps.map((x, i) => `${i + 1}. ${x}`).join('\n'),
    extra.length > 0 && tr('usesThese') + ': ' + extra.join(', ')
  ]
    .filter(Boolean)
    .join('\n\n')
}
/** The permissions of an item in words, with the address or the program it reaches. */
export function Reach({ item }: { item: Pick<Release, 'permissions' | 'kind'> }) {
  const [first, second] = item.permissions
  const [Icon, text] =
    first === 'instructions'
      ? ([MessageSquareText, tr('reachWords')] as const)
      : first === 'network'
        ? ([Globe, tr('reachNetwork') + ' · ' + second] as const)
        : first === 'executable'
          ? ([SquareTerminal, tr('reachProgram') + ' · ' + second] as const)
          : item.kind === 'theme'
            ? ([Palette, tr('reachTheme')] as const)
            : ([Puzzle, item.permissions.map((x) => tr(x)).join(' · ')] as const)
  return (
    <p className="reach">
      <Icon />
      <span>{text}</span>
    </p>
  )
}
/** The body of an item the way a person would read it. */
export function Content({ item }: { item: Pick<Artifact, 'kind' | 'body'> }) {
  if (item.kind === 'skill')
    return (
      <div className="shelfText">
        <Markdown text={item.body} />
      </div>
    )
  const plan = item.kind === 'playbook' ? readSteps(item.body) : undefined
  if (plan)
    return (
      <div className="shelfText">
        <ol className="planSteps">
          {plan.steps.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ol>
        {plan.skills.length + plan.tools.length > 0 && (
          <div className="planUses">
            {[...plan.skills, ...plan.tools].map((x) => (
              <span key={x} className="stateTag">
                <Check />
                {x}
              </span>
            ))}
          </div>
        )}
      </div>
    )
  const spec = item.kind === 'tool' ? readTool(item.body) : undefined
  if (spec)
    return (
      <code className="codeLine">
        {spec.kind === 'stdio'
          ? [spec.command, ...spec.args].join(' ')
          : (spec.kind === 'http' ? spec.method + ' ' : '') + spec.url}
      </code>
    )
  const colors =
    item.kind === 'theme' &&
    parse(item.body, (x) =>
      x && typeof x === 'object'
        ? Object.values(x).filter((v): v is string => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v))
        : undefined
    )
  if (colors)
    return (
      <div className="shelfColors">
        {colors.map((x, i) => (
          <i key={i} style={{ background: x }} title={x} />
        ))}
      </div>
    )
  return <pre className="shelfText">{item.body}</pre>
}
