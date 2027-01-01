import { z } from 'zod'
import type { PhoneAction, PhoneAsk, PhoneReply, Refusal } from './phone'

/** The words the system shows for the app: in its menu, next to the clock and in a dialog. */
export const systemWords = [
  'aboutApp',
  'update',
  'settings',
  'services',
  'hideApp',
  'hideOthers',
  'menuShowAll',
  'quitApp',
  'menuFile',
  'new',
  'botNew',
  'open',
  'past',
  'export',
  'closeWindow',
  'edit',
  'menuUndo',
  'menuRedo',
  'cut',
  'copy',
  'menuPaste',
  'menuPastePlain',
  'selectAll',
  'menuView',
  'toggleSidebar',
  'files',
  'changes',
  'terminal',
  'browser',
  'zoomIn',
  'zoomOut',
  'fullScreen',
  'menuGo',
  'palette',
  'searchChat',
  'today',
  'inbox',
  'schedule',
  'library',
  'hub',
  'back',
  'forward',
  'menuWindow',
  'minimize',
  'menuZoom',
  'toFront',
  'quickOpen',
  'openApp',
  'menuWorking'
] as const
export type SystemWord = (typeof systemWords)[number]
export type SystemWords = Record<SystemWord, string>
/** A key for the whole computer always has a modifier, so that it takes no letter away from other programs. */
export const systemKey = z
  .string()
  .max(60)
  .regex(
    /^$|^(?:(?:CommandOrControl|Control|Alt|Shift|Super)\+){1,4}(?:[A-Z0-9]|F\d{1,2}|Space|[,./;'[\]\\`=-])$/
  )
  .refine((x) => !x || /CommandOrControl|Control|Alt|Super/.test(x) || /\+F\d/.test(x))
export const presence = z.strictObject({
  words: z.strictObject(
    Object.fromEntries(systemWords.map((x) => [x, z.string().min(1).max(80)])) as Record<
      SystemWord,
      z.ZodString
    >
  ),
  /** The shortcuts of the window, to be shown in the menu. */
  keys: z.record(z.string().max(20), z.string().max(4)),
  /** Stay next to the clock, and go on when the window is closed. */
  tray: z.boolean(),
  /** Keep the computer awake while an answer is being written. */
  awake: z.boolean(),
  /** The key that opens the small window from anywhere. Empty when nobody asked for it. */
  quick: systemKey
})
export type Presence = z.output<typeof presence>
/** What became of the key. Another program may hold it already. */
export type PresenceReply = { quick: 'off' | 'on' | 'taken' }

const picture = z
  .string()
  .max(2700000)
  .regex(/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/)
export const mostPictures = 5
export const pictures = z.array(picture).max(mostPictures)
/** A part of the screen, or why there is none. Both are left out when the person changed their mind. */
export type Grabbed = { picture?: string; trouble?: 'denied' | 'missing' }
/** What the small window does besides talking. For that it has no more than a paired phone. */
export const quickInputs = {
  hide: z.strictObject({}),
  /** Shows a conversation in the main window. */
  open: z.strictObject({ sid: z.number().int().positive().optional() }),
  grab: z.strictObject({}),
  allowGrab: z.strictObject({}),
  copy: z.strictObject({ code: z.string().max(400000) }),
  link: z.strictObject({ url: z.url({ protocol: /^https?$/ }).max(8192) }),
  /** Makes room for a conversation. */
  grow: z.strictObject({ on: z.boolean() })
}
export type QuickAction = keyof typeof quickInputs
type QuickReply = {
  hide: void
  open: void
  grab: Grabbed
  allowGrab: void
  copy: void
  link: void
  grow: void
}
export type QuickAnswer<T> = { value: T } | { refused: Refusal }
export type QuickBridge = {
  act: <K extends QuickAction>(action: K, body: z.input<(typeof quickInputs)[K]>) => Promise<QuickReply[K]>
  ask: <K extends PhoneAction>(
    action: K,
    body: PhoneAsk<K>,
    pictures?: string[]
  ) => Promise<QuickAnswer<PhoneReply[K]>>
  /** The window was opened again, or the person went to another one. */
  listen: (fn: (kind: 'shown' | 'left') => void) => void
}
