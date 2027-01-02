import type { Frame } from './frames'

export { siteLevels, type Control, type SiteLevel } from '../core/browser/consent'

/** What a page may ask for beyond being shown. */
export const powers = ['camera', 'microphone', 'location', 'notifications', 'clipboard', 'screen'] as const
export type Power = (typeof powers)[number]
export type Verdict = 'allow' | 'block'
export type SitePowers = { origin: string; powers: Partial<Record<Power, Verdict>> }

/** Where a page stands. A conversation has several, told apart by a number. */
export type PageAt = { sid: number; page: number }
/** Where looks are changed: on a page of the browser, or on a file that is shown the way it looks. */
/** `round` counts how often a file was shown anew. */
export type LookAt = { sid: number; page?: number; paper?: number; round?: number }
export type PageState = PageAt & {
  /** Which of the sizes side by side it is. The others only tell whether they load. */
  frame: number
  url: string
  title: string
  loading: boolean
  back: boolean
  forward: boolean
  /** Why it could not be shown, in the words of the browser. */
  error?: string
  icon?: string
  zoom: number
  audible: boolean
  muted: boolean
  /** It was let go to save memory. Opening its address again brings it back with its history. */
  asleep?: boolean
  /** The agent opened it, and it keeps its sign-ins apart from those of the person. */
  agent?: boolean
  /** The agent uses it right now, or waits because the person took it. */
  hand?: 'works' | 'held'
  /** How many ways into this site are kept. */
  keys?: number
  /** Nothing of it stays once the last page of its kind is closed, and no agent sees it. */
  secret?: boolean
  /** How many different errors it wrote down since it loaded. */
  errors?: number
  /** The person writes notes on it, or on a picture of it. */
  noting?: import('./notes').NoteMode
}
/** One error of a page, how often it came and where from. */
export type PageTrouble = { text: string; at: string; times: number }
/** Why a page was not loaded anew by itself: something is written in it, or an agent uses it. */
export type Renewed = 'done' | 'written' | 'used'
/** Something a page waits for the person with. */
export type PageAsk = PageAt & { id: string } &
  /** `brief` pages are asked every time, because nothing about them is written down. */
  (
    | { kind: 'power'; origin: string; powers: Power[]; brief?: boolean }
    | {
        kind: 'login'
        host: string
        realm: string
        again: boolean
        known: SavedLogin[]
        /** Whether it may be kept. */
        keep: boolean
      }
    /** The link belongs to another program, such as mail. */
    | { kind: 'app'; url: string }
    /** The page has something unsaved and would lose it. */
    | { kind: 'leave' }
    /** The person has just signed in. The password stays in the main process. */
    | { kind: 'keep'; site: string; user: string; changed: boolean }
  )
export type PageAnswer =
  | { choice: 'once' | 'always' | 'never' | 'dismiss' }
  | { choice: 'login'; user: string; password: string; keep?: boolean }
  /** With one that was kept before. */
  | { choice: 'known'; login: number }
  | { choice: 'keep'; user: string }

/** A way into a site that is kept here. Its password never comes to the window by itself. */
export type SavedLogin = {
  id: number
  site: string
  user: string
  /** The area it belongs to, when the server itself asks at its door. */
  realm?: string
  made: number
  used: number
}
export type LoginBook = {
  logins: SavedLogin[]
  /** Sites that are not asked about. */
  never: string[]
  /** Asking is turned off altogether. */
  off: boolean
  /** Why nothing can be kept: there is no key of the system, or it does not open the file. */
  trouble?: 'NoKey' | 'Locked'
  /** Whether this computer can make sure who is asking to see a password. */
  proof: boolean
}

/** What was under the pointer when the menu was asked for. */
export type PageMenu = PageAt & {
  x: number
  y: number
  link: string
  image: string
  selection: string
  editable: boolean
}
export type Download = {
  id: number
  name: string
  url: string
  file: string
  /** 0 when the server does not tell. */
  size: number
  got: number
  state: 'held' | 'running' | 'paused' | 'done' | 'failed' | 'cancelled'
  began: number
  ended?: number
  /** Not written down, and gone from the list together with the pages it came from. */
  secret?: boolean
}
export const downloadActions = [
  'keep',
  'pause',
  'resume',
  'cancel',
  'forget',
  'open',
  'reveal',
  'clear'
] as const
export type DownloadAction = (typeof downloadActions)[number]

/** A picture of one page, and what it was taken of. */
export type PageShot = PageAt & { url: string; src: string; screen?: Frame }
/** Page 0 is the one every conversation had before there were several. */
export const pageLimit = 2 ** 31 - 1

/** A page as its agent knows it. */
export type PageNow = {
  page: number
  url: string
  title: string
  loading: boolean
  /** Opened by the agent, and not by the person. */
  own: boolean
  held: boolean
  error?: string
}
export const presses = ['click', 'double', 'right', 'hover'] as const
export const scrolls = ['down', 'up', 'top', 'bottom', 'here'] as const
/** What an agent does with a page. `origin` is the site it was allowed for, and nothing happens on another. */
export type PageWork = { sid: number } & (
  | { do: 'pages' }
  | { do: 'end' }
  /** `free` waits until the person has given the page back. */
  | { do: 'now' | 'release' | 'free'; page: number }
  | { do: 'open'; url: string; page?: number }
  | { do: 'go'; page: number; to: 'back' | 'forward' | 'reload' | 'close' }
  | ({ page: number; origin: string } & (
      | { do: 'read'; from?: number; find?: string; room?: number }
      | { do: 'control'; ref: number | 'focus' }
      | {
          do: 'press'
          ref: number
          name: string
          how: (typeof presses)[number]
          agree: boolean
          say?: string
        }
      | { do: 'fill'; ref: number; name: string; value: string }
      | { do: 'key'; key: string; agree: boolean }
      | { do: 'scroll'; ref?: number; to: (typeof scrolls)[number] }
      | { do: 'wait'; text?: string; gone?: boolean; ms: number }
      | { do: 'picture'; ref?: number; width?: number }
      | { do: 'attach'; ref?: number; files: string[] }
      | { do: 'console' }
    ))
)
/** What became of it. */
export type PageDone = {
  now: PageNow
  /** What the page asked or said meanwhile. */
  said?: string[]
  /** Pages that opened because of it. */
  opened?: number[]
  /** Files that wait until the person keeps them. */
  files?: string[]
  value?: string
  /** The page wants a file now. */
  chooser?: boolean
}

/** One time the person was somewhere. */
export type Visit = { id: number; url: string; title: string; at: number }
/** Something the person keeps. A folder has no address. Folder 0 is the top. */
export type Mark = { id: number; parent: number; title: string; url?: string }
export type MarkChange =
  | { do: 'add'; title: string; url?: string; parent?: number }
  | { do: 'edit'; id: number; title: string; url?: string }
  | { do: 'remove'; id: number }
  /** Without `before` it goes to the end. */
  | { do: 'move'; id: number; parent: number; before?: number }

/** Another browser on this computer, one line for each person who uses it. */
/** `opens` tells whether its passwords can be read here at all. */
export type FoundBrowser = { id: string; browser: string; name: string; opens: boolean }
export const belongings = ['marks', 'past', 'logins', 'signIns'] as const
export type Belonging = (typeof belongings)[number]
/** How much of each arrived. */
export type Brought = Partial<Record<Belonging, number>> & {
  /** What could not be read, with the reason in the words of the system. */
  failed?: Partial<Record<Belonging, string>>
  full?: boolean
  /** Where the person seems to be signed in. They choose which of them come along. */
  sites?: string[]
  /** How many were locked in a way that cannot be opened here. */
  shut?: number
  /** How many were not taken in, because of what they are or what is here already. */
  left?: number
  /** They came from a file in which anybody can read them. */
  open?: boolean
}
