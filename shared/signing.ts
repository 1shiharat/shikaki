/** Where a field lies in its page, in the pixels of the page. */
export type FieldSpot = { x: number; y: number; width: number; height: number }
/** What a page of the person tells about signing in. The site is never taken from here, but from its frame. */
export type FromSignIn =
  /** Somebody pressed the button with a password in the field. */
  | { do: 'entered'; user: string; password: string; fresh: boolean }
  /** Only a name so far. Some sites ask for the password on their next page. */
  | { do: 'named'; user: string }
  /** The person took a link to somewhere else, so whatever was typed says nothing. */
  | { do: 'leaving' }
  /** The fields went away without a new page. */
  | { do: 'left' }
  /** The answer to `look`: whether the page still asks for a password. */
  | { do: 'seen'; asks: boolean }
  | { do: 'choose'; at: FieldSpot }
  | { do: 'away' }
  | { do: 'key'; key: 'up' | 'down' | 'take' }
  | { do: 'filled'; token: number; ok: boolean }
export type ToSignIn =
  | { do: 'look' }
  /** Whether a list hangs below the field, so that the arrows belong to it. */
  | { do: 'list'; open: boolean }
  | { do: 'fill'; token: number; site: string; user: string; password: string }
