declare var text: string,
  link: string,
  fronted: boolean,
  mockCopy: string,
  exerciseCalls: { key: string; p: unknown }[]
declare module '*.mjs' {
  export function inspectSource(file: string, data: Buffer): void
  export function unsafe(file: string, text: string): boolean
}
declare module '../scripts/mac-*' {
  export const secretNames: string[]
  export function signingInputs(env: Record<string, string | undefined>): { team: string } | null
  export function entitlementsFor(app: string, file: string, team?: string): string[]
  export function identityFor(output: string, team: string): string
  export function notarize(
    file: string,
    auth: string[],
    options: { tool: (...args: string[]) => string; pause: (ms: number) => Promise<void>; now: () => number }
  ): Promise<string>
}
