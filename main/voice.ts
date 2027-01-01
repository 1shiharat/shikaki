import { execFile, spawn, type ChildProcess, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import { z } from 'zod'
import { inputs, type Payload } from '../shared/ipc'
import type { Events } from '../shared/model'
import { isFiller, pauseAfter } from '../shared/speech'

const heard = z.union([
  z.object({ ready: z.literal(true) }),
  z.object({ turn: z.number() }),
  z.object({ level: z.number().min(0).max(1) }),
  z.object({ text: z.string().max(20000), final: z.boolean() }),
  z.object({ error: z.enum(['denied', 'noMic', 'language', 'engine']) })
])
type Call = {
  sid: number
  proc: ChildProcessWithoutNullStreams
  ears: 'on' | 'hold' | 'off'
  /** Turns the ears were asked to begin and those they did, so that late words are not taken twice. */
  asked: number
  begun: number
  settled: string
  draft: string
  timer?: NodeJS.Timeout
  quiet?: NodeJS.Timeout
  idle?: NodeJS.Timeout
  audible: boolean
}

/** What the agent is told while its answers are read aloud. */
export const spokenNote = `(The person is talking, and hears your answer read aloud.
- Answer the way people speak, in one to three sentences. Begin with the result.
- Headings, tables, code and addresses are not read. Put them on the screen if they help, and say the point.
- Before work that takes long, say in one sentence what you are about to do.
- The words come from speech recognition. Read past likely mishearings, and ask briefly when it matters.)\n\n`

/** Hears the person, for one dictation or for a whole conversation. Nothing leaves this computer. */
export function voice({
  file,
  events,
  busy,
  mac = process.platform === 'darwin',
  waits = { quiet: 8000, idle: 300000 }
}: {
  file: string
  events: Events
  /** Whether the conversation works on something, which nobody has to fill with talk. */
  busy: (sid: number) => boolean
  mac?: boolean
  waits?: { quiet: number; idle: number }
}) {
  let mic: ChildProcess | undefined
  let call: Call | undefined

  function end(reason: 'person' | 'idle' | 'locked' | 'denied' | 'noMic' | 'language' | 'engine') {
    if (!call) return
    const { sid, proc, timer, quiet, idle } = call
    call = undefined
    clearTimeout(timer)
    clearTimeout(quiet)
    clearTimeout(idle)
    proc.kill()
    events('talk', { sid, kind: 'ended', reason })
  }
  function tell(to: Call, word: 'on' | 'hold' | 'off' | 'next') {
    clearTimeout(to.timer)
    to.settled = to.draft = ''
    if (word === 'on' || word === 'next') to.asked++
    to.proc.stdin.write(word + '\n')
  }
  function awake(to: Call) {
    clearTimeout(to.idle)
    to.idle = setTimeout(() => {
      if (call !== to) return
      if (busy(to.sid) || to.ears === 'hold') return awake(to)
      end('idle')
    }, waits.idle)
  }
  function understood(from: Call, text: string, final: boolean) {
    if (from.ears !== 'on' || from.begun < from.asked) return
    const draft = from.settled + text
    if (final)
      from.settled = draft + (/[\p{Script=Latin}\p{Script=Hangul}\p{N}.,!?]$/u.test(draft) ? ' ' : '')
    if (!draft.trim() || draft === from.draft) return
    from.draft = draft
    awake(from)
    events('talk', { sid: from.sid, kind: 'draft', text: draft })
    clearTimeout(from.timer)
    from.timer = setTimeout(() => {
      if (call !== from) return
      tell(from, 'next')
      events(
        'talk',
        isFiller(draft)
          ? { sid: from.sid, kind: 'draft', text: '' }
          : { sid: from.sid, kind: 'said', text: draft.trim() }
      )
    }, pauseAfter(draft))
  }
  function start(sid: number, lang: string) {
    if (mic || call || !mac) throw Error('Voice')
    const proc = spawn(file, ['--listen', lang])
    const mine: Call = {
      sid,
      proc,
      ears: 'on',
      asked: 1,
      begun: 0,
      settled: '',
      draft: '',
      audible: false
    }
    call = mine
    // It may already be gone when it is told something.
    proc.stdin.on('error', () => undefined)
    proc.stderr.resume()
    proc.on('error', () => call === mine && end('engine'))
    proc.on('close', () => call === mine && end('engine'))
    createInterface({ input: proc.stdout }).on('line', (line) => {
      if (call !== mine) return
      let said: z.output<typeof heard>
      try {
        said = heard.parse(JSON.parse(line))
      } catch {
        return end('engine')
      }
      if ('error' in said) return end(said.error)
      if ('ready' in said) {
        awake(mine)
        mine.quiet = setTimeout(
          () => mine.ears === 'on' && events('talk', { sid, kind: 'quiet' }),
          waits.quiet
        )
        return events('talk', { sid, kind: 'ready' })
      }
      if ('turn' in said) return void mine.begun++
      if ('text' in said) return understood(mine, said.text, said.final)
      if (said.level > 0.004 && !mine.audible) {
        mine.audible = true
        clearTimeout(mine.quiet)
      }
      events('talk', { sid, kind: 'level', value: said.level })
    })
  }
  return {
    /** The note for the agent of a conversation, while the person talks with it. */
    note: (sid: number) => (call?.sid === sid ? spokenNote : ''),
    locked: () => end('locked'),
    close: () => {
      mic?.kill()
      call?.proc.kill()
    },
    actions: {
      voice: [
        inputs.voice,
        (p: Payload<'voice'>) => {
          if (p.stop) {
            mic?.kill()
            return ''
          }
          if (mic || call || !mac) throw Error('Voice')
          return new Promise<string>((ok, no) => {
            const proc = execFile(file, [p.lang], { timeout: 45000, maxBuffer: 100000 }, (e, t) => {
              if (proc === mic) mic = undefined
              if (e && !proc.killed) no(Error('Voice'))
              else ok(t.trim())
            })
            mic = proc
          })
        }
      ] as const,
      talk: [
        inputs.talk,
        (p: Payload<'talk'>) => {
          if (p.act === 'start') return start(p.sid, p.lang)
          if (!call || call.sid !== p.sid) return
          if (p.act === 'end') return end('person')
          if (call.ears === p.ears) return
          call.ears = p.ears
          tell(call, p.ears)
          if (p.ears === 'on') awake(call)
        }
      ] as const
    }
  }
}
