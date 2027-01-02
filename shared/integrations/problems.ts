/** Why signing in or reading did not work, as far as the person can do something about it. */
export const problems = [
  'stopped',
  'denied',
  'late',
  'client',
  'expired',
  'scope',
  'disabled',
  'network',
  'busy',
  'launch',
  'keys',
  'unsaved',
  // Of a server of tools.
  'serverGone',
  'serverChanged',
  'serverStart',
  'serverStopped',
  'toolGone',
  'toolChanged',
  'toolWrites',
  'needsKey',
  'needsLogin',
  'slow',
  'large',
  'toolFailed',
  'unreadable',
  'valueMissing',
  'readerSilent',
  'rules'
] as const
export type Problem = (typeof problems)[number]
/** What helps, for everything that can go wrong with a server of tools. There is always exactly one way. */
export type Fix = 'server' | 'check' | 'tool' | 'args' | 'key' | 'again'
const fixes: Partial<Record<Problem, Fix>> = {
  serverGone: 'server',
  rules: 'server',
  serverChanged: 'check',
  toolGone: 'tool',
  toolChanged: 'tool',
  toolWrites: 'tool',
  needsKey: 'key',
  needsLogin: 'key',
  large: 'args',
  unreadable: 'args',
  valueMissing: 'args'
}
export const fixOf = (problem: Problem): Fix => fixes[problem] ?? 'again'
/** Only the name of the problem travels to the window, never the answer of a service. */
export class Trouble extends Error {
  /** What a server of tools said itself, for the one place that shows it. */
  constructor(
    readonly problem: Problem,
    readonly detail = ''
  ) {
    super('Authorization: ' + problem)
  }
}
export function problemOf(error: unknown): Problem | undefined {
  const name = /Authorization: (\w+)/.exec(error instanceof Error ? error.message : String(error))?.[1]
  return problems.find((x) => x === name)
}
