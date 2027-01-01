import { z } from 'zod'
/** What a repository is prepared, started and tested with. */
export const commandKinds = ['setup', 'start', 'test'] as const
export type CommandKind = (typeof commandKinds)[number]
/** Shells beside a conversation use the panes below this one. Each command has its own above. */
export const shellPanes = 61
export const paneOf = (task: CommandKind) => shellPanes + commandKinds.indexOf(task)
export const taskOf = (pane: number): CommandKind | undefined => commandKinds[pane - shellPanes]
/** The conversation itself, in the screen of its agent. */
export const ownPane = shellPanes + commandKinds.length
const line = z
  .string()
  .trim()
  .max(500)
  .regex(/^[^\x00-\x1f\x7f]*$/)
/** A file below the folder, written the way Git writes it. */
export const innerFile = z
  .string()
  .min(1)
  .max(300)
  .refine(
    (x) => !/[\x00-\x1f\\]|^[/~]|^[a-z]:/i.test(x) && x.split('/').every((part) => !/^\.{0,2}$/.test(part))
  )
  .refine((x) => x.split('/')[0].toLowerCase() !== '.git')
export const commands = z.strictObject({
  setup: line,
  start: line,
  test: line,
  /** Files Git ignores that a new worktree needs as well. */
  copy: z.array(innerFile).max(20),
  /** Prepare a new worktree without being asked. */
  auto: z.boolean()
})
export type Commands = z.output<typeof commands>
export const noCommands: Commands = { setup: '', start: '', test: '', copy: [], auto: true }
export const savedCommands = commands.catch(noCommands)

/** How far the preparation of a new worktree is. Requests wait for it. */
export const preparation = z
  .object({ state: z.enum(['waiting', 'running', 'failed', 'stopped']), code: z.number().optional() })
  .nullish()
export type Preparation = NonNullable<z.output<typeof preparation>>

/** Proposals from the files at the top of a repository. The person decides which of them to keep. */
export function suggestCommands(files: string[], scripts: Record<string, unknown> = {}) {
  const has = (name: string) => files.includes(name)
  const out: Partial<Record<CommandKind, string>> = {}
  if (has('package.json')) {
    const tool = has('pnpm-lock.yaml')
      ? 'pnpm'
      : has('yarn.lock')
        ? 'yarn'
        : has('bun.lock') || has('bun.lockb')
          ? 'bun'
          : 'npm'
    out.setup = tool === 'npm' && has('package-lock.json') ? 'npm ci' : tool + ' install'
    const dev = ['dev', 'start', 'serve'].find((x) => typeof scripts[x] === 'string')
    if (dev) out.start = tool + ' run ' + dev
    if (typeof scripts.test === 'string' && !/no test specified/.test(scripts.test))
      out.test = tool + ' run test'
  } else if (has('Cargo.toml'))
    Object.assign(out, { setup: 'cargo fetch', start: 'cargo run', test: 'cargo test' })
  else if (has('go.mod'))
    Object.assign(out, { setup: 'go mod download', start: 'go run .', test: 'go test ./...' })
  else if (has('uv.lock')) Object.assign(out, { setup: 'uv sync', test: 'uv run pytest' })
  else if (has('composer.json')) out.setup = 'composer install'
  else if (has('Gemfile')) out.setup = 'bundle install'
  return out
}
/** Ignored files that usually hold local settings. */
export const looksLocal = (file: string) =>
  /(^|\/)(\.env(\.[\w.-]+)?|\.envrc|\.npmrc|\.dev\.vars|[\w.-]+\.local(\.\w+)?|local\.properties)$/.test(
    file
  ) && innerFile.safeParse(file).success
