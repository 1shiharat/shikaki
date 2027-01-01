/** What Shikaki keeps for every conversation: about the person, and about one folder. */
export const limits = {
  /** Everything that is told to an AI at once. */
  premise: 19500,
  instructions: 8000,
  /** One thing about the folder, how many there may be, and how much of them is told. */
  memory: 300,
  memories: 200,
  told: 3000,
  /** One thing about the person, all of them, and those nobody wrote. */
  own: 200,
  ownTotal: 5000,
  ownAuto: 2500,
  sources: 200,
  sourceText: 500000,
  file: 25 * 1024 * 1024,
  title: 160,
  /** Days that something forgotten or removed can be brought back. */
  keep: 30,
  /** Days that a passing thing about the person is kept, unless another day is chosen. */
  passing: 7
}
/** In the order in which they are told. */
export const memoryKinds = ['rule', 'decision', 'todo', 'open', 'fact'] as const
export type MemoryKind = (typeof memoryKinds)[number]
/** What Shikaki may notice about the person. */
export const ownKinds = ['style', 'self', 'work', 'plan'] as const
export type OwnKind = (typeof ownKinds)[number]
/** How a folder learns from its conversations. */
export const learning = ['suggest', 'auto', 'off'] as const
export type Learning = (typeof learning)[number]

export type Memory = {
  id: number
  kind: MemoryKind | OwnKind
  body: string
  pinned: boolean
  /** The last moment it holds. Without one it stays. */
  until?: number
  source: 'own' | 'auto' | 'import'
  /** Nobody has looked at it yet. */
  open: boolean
  created: number
  updated: number
  /** The conversation it comes from. */
  sid?: number
}
export type Source = {
  id: number
  kind: 'file' | 'url' | 'note' | 'answer'
  title: string
  origin: string
  size: number
  state: 'ready' | 'partial' | 'empty' | 'failed'
  enabled: boolean
  created: number
  checked: number
}

/** The same thing in other words of punctuation, width or case. */
export const plain = (text: string) =>
  text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '')
export const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()
export function clip(text: string, max: number) {
  if (text.length <= max) return text
  // Half of a pair would arrive as a broken character.
  const end = /[\ud800-\udbff]$/.test(text.slice(0, max - 1)) ? max - 2 : max - 1
  return text.slice(0, end).trimEnd() + '…'
}
