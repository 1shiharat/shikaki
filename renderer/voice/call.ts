import { speechPlan } from '../../shared/speech'
import type { Payload } from '../../shared/ipc'

export type Phase = 'idle' | 'connecting' | 'listening' | 'processing' | 'speaking'
export type Trouble = 'idle' | 'locked' | 'denied' | 'noMic' | 'language' | 'engine'
export type Talk = {
  phase: Phase
  /** What was understood so far of the words that are being said. */
  draft: string
  micOff: boolean
  /** The microphone is open and gives nothing. */
  quiet: boolean
  /** Why the conversation ended by itself. */
  ended?: Trouble
}
export type Reply = {
  /** Everything the agent said after the words of the person. */
  text: string
  running: boolean
  /** It is over, also when it failed or said nothing. */
  over: boolean
  /** Something waits for a decision on the screen. */
  ask?: string
}
export type Mouth = {
  speak: (text: string) => void
  stop: () => void
  busy: () => boolean
}
type Parts = {
  /** Tells the ears. They hold still while something is read, so that they do not hear it. */
  ears: (ears: Extract<Payload<'talk'>, { act: 'ears' }>['ears']) => void
  mouth: Mouth
  send: (text: string) => Promise<boolean>
  /** Words that could not be sent are not lost. */
  keep: (text: string) => void
  silent: () => boolean
  say: (what: 'ask' | 'rest' | 'nothing') => string
  changed: (talk: Talk) => void
}
const still: Talk = { phase: 'idle', draft: '', micOff: false, quiet: false }

/** One spoken conversation: hear, send, read the answer, and hear again. */
export function talkCall({ ears, mouth, send, keep, silent, say, changed }: Parts) {
  let state = still
  let hearing: 'on' | 'hold' | 'off' = 'on'
  let turn: { plan: ReturnType<typeof speechPlan>; hushed: boolean; ran: boolean; asked?: string } | undefined
  const on = () => state.phase !== 'idle' && state.phase !== 'connecting'

  function update(next: Partial<Talk>) {
    const before = state
    state = { ...state, ...next }
    if ((Object.keys(state) as (keyof Talk)[]).some((key) => state[key] !== before[key])) changed(state)
  }
  /** The phase and the ears follow from what goes on, and are set nowhere else. */
  function settle() {
    if (!on()) return
    const speaking = mouth.busy()
    const phase = state.draft ? 'listening' : speaking ? 'speaking' : turn ? 'processing' : 'listening'
    const wanted = state.micOff ? 'off' : speaking ? 'hold' : 'on'
    if (wanted !== hearing) {
      hearing = wanted
      ears(wanted)
    }
    update({ phase })
  }
  function read(lines: string[]) {
    if (turn?.hushed || silent()) return
    for (const line of lines) mouth.speak(line)
  }
  function begin() {
    mouth.stop()
    turn = { plan: speechPlan(), hushed: false, ran: false }
  }
  return {
    state: () => state,
    start: () => {
      hearing = 'on'
      turn = undefined
      update({ ...still, phase: 'connecting', ended: undefined })
    },
    ready: () => {
      if (state.phase === 'connecting') update({ phase: 'listening' })
    },
    quiet: () => on() && update({ quiet: true }),
    level: (value: number) => value > 0.004 && state.quiet && update({ quiet: false }),
    draft(text: string) {
      if (!on() || hearing !== 'on') return
      update({ draft: text, quiet: false })
      settle()
    },
    async said(text: string) {
      if (!on()) return
      update({ draft: '' })
      begin()
      const mine = turn
      settle()
      if (await send(text)) return
      keep(text)
      if (turn === mine) turn = undefined
      settle()
    },
    /** Words that were typed are answered aloud as well. */
    typed() {
      if (!on()) return
      begin()
      settle()
    },
    /** Follows the answer while it grows. */
    reply({ text, running, over, ask }: Reply) {
      if (!on() || !turn) return
      if (running) turn.ran = true
      const done = !running && (over || (turn.ran && !!text))
      read(turn.plan.next(text, done))
      if (ask && ask !== turn.asked) {
        turn.asked = ask
        read([say('ask')])
      }
      if (done) {
        if (turn.plan.full()) read([say('rest')])
        else if (!text.trim()) read([say('nothing')])
        turn = undefined
      }
      settle()
    },
    /** Stops reading. The rest of this answer is left to the eyes. */
    hush() {
      if (turn) turn.hushed = true
      mouth.stop()
      settle()
    },
    /** The mouth fell silent or began. */
    settle,
    mic(off: boolean) {
      if (!on()) return
      update({ micOff: off, draft: '', quiet: false })
      settle()
    },
    end(reason?: Trouble) {
      if (state.phase === 'idle') return
      turn = undefined
      mouth.stop()
      update({ ...still, ended: reason })
    },
    dismiss: () => update({ ended: undefined, quiet: false })
  }
}
export type TalkCall = ReturnType<typeof talkCall>
