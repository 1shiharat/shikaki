import { flowPlan } from '../../core/work/flow'

type Loose = Record<string, unknown>
const isRecord = (value: unknown): value is Loose =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value : undefined)

/** Longer edits are shown in full by the raw request. */
const lines = 200
/**
 * Turns what an agent asks for into the parts a person decides on: the command, the files, the edit.
 * Whatever is not understood stays available as it was sent.
 */
export function describeRequest(value: unknown) {
  const request = isRecord(value) ? value : {}
  const input = [request.rawInput, request.input].find(isRecord) ?? {}
  const page = pageRequest(request.page)
  const name = text(request.name) ?? ''
  const command = Array.isArray(input.command) ? input.command.map(String).join(' ') : text(input.command)
  const places = Array.isArray(request.locations) ? request.locations.filter(isRecord) : []
  const contents = Array.isArray(request.content) ? request.content.filter(isRecord) : []
  const changes = contents.filter((x) => x.type === 'diff')
  const paths = [
    ...[...places, ...changes].map((x) => text(x.path)),
    text(input.file_path) ?? text(input.path) ?? text(input.notebook_path)
  ].filter((x): x is string => !!x)
  const part = (value: unknown, mark: string) =>
    typeof value === 'string' && value ? value.split('\n').map((line) => mark + line) : []
  // Tools of connected servers are named after the server they come from.
  const [, server, tool] = /^mcp__(.+?)__(.+)$/.exec(name) ?? []
  const link = text(input.url) ?? (/^web/i.test(name) ? text(input.query) : undefined)
  const pictures = Array.isArray(request.pictures) ? request.pictures.map(String) : undefined
  const kind = page
    ? 'page'
    : pictures
      ? 'pictures'
      : command
        ? 'command'
        : name === 'Workflow'
          ? 'flow'
          : name === 'ExitPlanMode'
            ? 'plan'
            : server
              ? 'tool'
              : changes.length || /^(edit|write|multiedit|notebookedit)$/i.test(name)
                ? 'edit'
                : link
                  ? 'web'
                  : /^(read|glob|grep)$/i.test(name)
                    ? 'read'
                    : text(request.title)
                      ? 'other'
                      : 'tool'
  const script = text(input.script)
  const plan = kind === 'flow' && script ? flowPlan(script) : undefined
  const rules = Array.isArray(request.rules) ? request.rules.filter((x) => typeof x === 'string') : []
  return {
    kind: kind as RequestKind,
    /** What the agent calls its own request, or the tool it wants to use. */
    title: page
      ? page.site
      : kind === 'flow'
        ? plan?.name || (text(input.name) ?? 'Workflow')
        : server
          ? tool + ' · ' + server
          : (text(request.title) ?? name),
    command,
    link: page?.kind === 'send' || page?.kind === 'secret' ? page.url : link,
    /** What the agent wants to do in its browser. */
    page,
    /** Why the agent wants this, in its own words. */
    purpose: plan?.about || text(input.description),
    /** The phases of a workflow, and the program that runs them. */
    phases: plan?.phases ?? [],
    script: kind === 'flow' ? script : undefined,
    /** The subagent that wants it. */
    from: text(request.from),
    paths: page?.files ?? pictures ?? [...new Set(paths)],
    diffs: changes
      .map((x) => [...part(x.oldText, '-'), ...part(x.newText, '+')].slice(0, lines))
      .filter((x) => x.length),
    /** What stays allowed for this conversation when the person says so. */
    rules,
    /** The full input of a tool nobody can describe better. */
    input:
      kind === 'tool' && Object.keys(input).length
        ? JSON.stringify(input, null, 2).slice(0, 20000)
        : undefined,
    raw:
      page || pictures || kind === 'plan' || (kind === 'flow' && script)
        ? undefined
        : JSON.stringify(value, null, 2)
  }
}
const pageKinds = ['look', 'act', 'send', 'secret', 'file', 'held'] as const
export type PageRequest = {
  kind: (typeof pageKinds)[number]
  site: string
  url: string
  /** What is written on the control, or the key. */
  control: string
  /** The page will be told yes when it asks once more. */
  agree: boolean
  files?: string[]
}
function pageRequest(value: unknown): PageRequest | undefined {
  if (!isRecord(value)) return
  const kind = pageKinds.find((x) => x === value.kind)
  if (!kind) return
  const files = Array.isArray(value.files) ? value.files.filter((x) => typeof x === 'string') : undefined
  return {
    kind,
    site: (text(value.site) ?? '').replace(/^https?:\/\//, ''),
    url: text(value.url) ?? '',
    control: text(value.control) ?? text(value.key) ?? '',
    agree: value.agree === true,
    files
  }
}
export type RequestKind =
  'page' | 'pictures' | 'flow' | 'command' | 'plan' | 'tool' | 'edit' | 'web' | 'read' | 'other'
