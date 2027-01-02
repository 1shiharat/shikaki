import { z } from 'zod'
import { limits, type SkillEntry } from '../core/skills/paths'
import type { FileChange } from '../core/skills/merge'
import type { RunPart } from '../core/skills/runs'
import type { Artifact, Release } from '../core/playbooks/library'

/** A skill of this computer by its id, or a release of the library by its digest. */
export const skillRef = z.string().regex(/^(?:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|[a-f0-9]{64})$/)
const id = z.string().uuid()
const path = z.string().min(1).max(limits.path)
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const entry = z.strictObject({
  path,
  hash: digest,
  size: z.number().int().min(0).max(limits.file),
  program: z.boolean()
})
/** A file the way it is kept already, or words that were only written now. */
const draft = z.union([
  entry,
  z.strictObject({ path, text: z.string().max(limits.text), program: z.boolean() })
])
const drafts = z.array(draft).min(1).max(limits.files)
/** How many skills can be looked at and taken at once. */
export const most = 300
const note = z.string().trim().max(limits.note)
const place = z.string().min(1).max(4096)
export const spots = ['claude', 'agents', 'antigravity'] as const
/** Older places that are only read. */
export const oldSpots = ['codex', 'antigravityOld'] as const
/**
 * Why a place is not free: the person changed what was put there, another folder or a link has the name, the same
 * files lie there but did not come from here, single files of the person are in the way, or another skill has it.
 */
const agreed = ['changed', 'folder', 'link', 'same', 'files', 'taken'] as const
export type Agreed = (typeof agreed)[number]
const version = z.number().int().positive()
const trust = z.string().length(64).optional()

export const skillCommand = z.discriminatedUnion('do', [
  z.strictObject({ do: z.literal('list') }),
  z.strictObject({ do: z.literal('open'), ref: skillRef }),
  z.strictObject({ do: z.literal('file'), hash: entry.shape.hash, path }),
  z.strictObject({
    do: z.literal('make'),
    name: z.string().trim().min(1).max(120),
    description: z.string().max(1200),
    body: z.string().max(limits.text)
  }),
  z.strictObject({ do: z.literal('copy'), ref: skillRef }),
  /** Brings files from the disk into a change that is not saved yet. */
  z.strictObject({ do: z.literal('add'), paths: z.array(place).min(1).max(limits.files) }),
  z.strictObject({ do: z.literal('pick'), what: z.enum(['files', 'folder', 'file', 'archive']) }),
  z.strictObject({
    do: z.literal('save'),
    ref: skillRef,
    from: version,
    files: drafts,
    note,
    sure: z.boolean(),
    /** The release whose changes are in it now. */ base: digest.optional(),
    /** Both sides were joined, so it is fine when nothing of this one is left. */ joined: z
      .boolean()
      .optional(),
    /** It also settles what was changed in the folder of this AI. */ spot: z.enum(spots).optional()
  }),
  z.strictObject({ do: z.literal('restore'), id, n: version }),
  /** Joins a newer release of the organization with the own copy, or passes over it. */
  z.strictObject({ do: z.literal('follow'), id, skip: z.boolean() }),
  /** Makes the text that is sent to the organization. Nothing leaves before the person sends it. */
  z.strictObject({ do: z.literal('offer'), id, note }),
  z.strictObject({ do: z.literal('enable'), ref: skillRef, on: z.boolean() }),
  z.strictObject({ do: z.enum(['drop', 'back']), id }),
  z.strictObject({
    do: z.literal('export'),
    ref: skillRef,
    n: version.optional(),
    how: z.enum(['zip', 'folder', 'file']),
    path: path.optional()
  }),
  z.strictObject({ do: z.literal('seen') }),
  z.strictObject({
    do: z.literal('look'),
    from: z.discriminatedUnion('kind', [
      z.strictObject({ kind: z.literal('paths'), paths: z.array(place).min(1).max(limits.files) }),
      z.strictObject({ kind: z.literal('pick'), folder: z.boolean() }),
      z.strictObject({ kind: z.literal('github'), url: z.string().trim().min(3).max(500) }),
      z.strictObject({ kind: z.literal('text'), text: z.string().min(1).max(limits.text) }),
      z.strictObject({
        kind: z.literal('spot'),
        spot: z.enum([...spots, ...oldSpots]),
        names: z.array(z.string().min(1).max(255)).min(1).max(limits.files)
      })
    ])
  }),
  z.strictObject({
    do: z.literal('take'),
    stage: id,
    picks: z
      .array(z.strictObject({ key: z.string().max(limits.path), into: skillRef.optional() }))
      .min(1)
      .max(most),
    trust
  }),
  z.strictObject({ do: z.literal('leave'), stage: id }),
  z.strictObject({ do: z.literal('places'), id }),
  z.strictObject({
    do: z.literal('place'),
    id,
    spot: z.enum(spots),
    /** What the person was asked about and said yes to. */ agreed: z
      .array(z.enum(agreed))
      .max(agreed.length),
    /** Into a folder of another name, next to the one that is taken. */ beside: z.boolean().optional(),
    trust
  }),
  z.strictObject({ do: z.literal('unplace'), id, spot: z.enum(spots), sure: z.boolean() }),
  z.strictObject({ do: z.literal('bringBack'), id, spot: z.enum(spots) }),
  /** Something that had to make room: back to its place, shown in its folder, or thrown away. */
  z.strictObject({ do: z.enum(['putBack', 'reveal', 'throwAway']), copy: id })
])
export type SkillCommand = z.input<typeof skillCommand>
export type SkillDraft = z.output<typeof draft>
export type SpotName = (typeof spots)[number]
export type AnySpot = SpotName | (typeof oldSpots)[number]

export type SkillSource = {
  kind: 'made' | 'text' | 'file' | 'github' | 'spot' | 'copy' | 'organization'
  /** The address, the name of the file or of the skill it came from. */
  from?: string
}
export type SkillCard = {
  ref: string
  /** Only what is kept on this computer as a folder has one. */
  id?: string
  name: string
  description: string
  tags: string[]
  version: number
  /** Whose it is: made here, or handed out by the organization. */
  group: 'mine' | 'shared'
  author: string
  enabled: boolean
  /** Whether the rules allow it at all. */
  usable: boolean
  recommended: boolean
  files: number
  note: string
  created: number
  updated: number
  times: number
  used: number
  placed: SpotName[]
}
export type SkillVersion = {
  n: number
  author: string
  note: string
  created: number
  files: SkillEntry[]
  /** The release this version is, when the library keeps it. */
  hash?: string
  state?: Release['state']
}
export type SkillDetail = SkillCard & {
  source?: SkillSource
  versions: SkillVersion[]
  /** A newer release of what this copy was made from. */
  newer?: { ref: string; version: number; note: string }
  /** The organization has one of this name, and nobody knows how the two belong together. */
  apart?: { ref: string; version: number }
  /** What it could do on a computer. */
  runs: RunPart[]
}
export type SkillFile = { text?: string; image?: string; size: number }
export type LeftOut = { path: string; why: 'private' | 'link' | 'name' | 'large' | 'unreadable' }
/** A file both sides changed. With `text` the places are marked in it, otherwise one side has to be chosen. */
export type SkillClash = {
  path: string
  ours?: SkillEntry
  theirs?: SkillEntry
  text?: string
  /** Whether the joined file can run, which one of the two may have changed. */
  program?: boolean
}
export type Brought = {
  key: string
  name: string
  description: string
  files: { path: string; size: number; program: boolean }[]
  left: LeftOut[]
  trouble?: string
  /** One of the same name that is here already, as a folder or as a plain text. */
  there?: { ref: string; name: string; same: boolean }
}
export type Question = { trust: string; runs: RunPart[] }
export type PlaceState = {
  spot: SpotName
  /** Where the skills of this AI lie. */
  folder: string
  /** Whether the AI seems to be used on this computer. */
  known: boolean
  state: 'none' | 'latest' | 'behind' | 'changed' | 'both' | 'foreign' | 'same' | 'link' | 'taken' | 'missing'
  version?: number
  name?: string
  /** Files that were put there and are not as they were. */
  changes?: string[]
  /** Files the person put beside them. They stay where they are. */
  extra?: string[]
  /** The other skill that lies there. */
  by?: string
}
export type Occupied = {
  why: Agreed
  paths?: string[]
  /** The folder has a history of Git in it. */
  git?: boolean
  by?: string
  /** A folder name that is still free. */
  beside?: string
}
/** Something of the person that had to make room in the folder of an AI. Without paths it was all of it. */
export type KeptCopy = { id: string; spot: SpotName; folder: string; paths: string[]; created: number }
export type Offer = {
  artifact: Artifact
  /** What is different from the release it was made from, or everything when it is new. */
  changes: FileChange[]
  /** Why it cannot be sent as it is, and the files that stand in the way. */
  trouble?: 'large' | 'binary' | 'behind' | 'apart'
  paths: string[]
}
export type SkillReply = {
  list?: SkillCard[]
  detail?: SkillDetail
  file?: SkillFile
  entries?: SkillEntry[]
  left?: LeftOut[]
  /** What an archive from outside could do, to be looked at before it takes the place of everything. */
  runs?: RunPart[]
  /** Places that look like a password or a key. */
  secrets?: { path: string; line: number }[]
  /** Somebody saved in between, or both sides changed the same. */
  joined?: { from: number; files: SkillEntry[]; clashes: SkillClash[]; base?: string }
  offer?: Offer
  stage?: {
    id: string
    source: SkillSource
    found: Brought[]
    /** Skills beyond those that can be looked at at once. */
    more?: number
  }
  ask?: Question
  taken?: string[]
  seen?: { spot: AnySpot; folder: string; names: string[] }[]
  places?: PlaceState[]
  occupied?: Occupied
  /** What is kept of everything that had to make room, the latest first. */
  copies?: KeptCopy[]
  /** Other files were in the folder, so it stays. */
  rest?: boolean
  /** Where something was written to, or the name of a copy that is kept now. */
  kept?: string
}
