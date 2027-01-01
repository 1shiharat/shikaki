import { useEffect, useMemo, useRef, useState } from 'react'
import type { Payload } from '../../shared/ipc'
import type { Snapshot } from '../../shared/model'
import { tr } from '../i18n'
import { talkCall, type Reply, type Talk } from './call'
import { systemMouth, voiceSettings } from './mouth'

type Lang = Extract<Payload<'talk'>, { act: 'start' }>['lang']
const { call, listen } = window.shikaki

/** What the agent answered after the latest words of the person. */
export function replyIn({ messages, running, queue, question }: Snapshot, sid: number, after: number): Reply {
  const own = messages.filter((m) => m.id > after)
  const busy = running.includes(sid) || queue.some((x) => x.sid === sid && !x.held)
  return {
    text: own
      .filter((m) => m.role === 'assistant')
      .map((m) => m.body)
      .join('\n\n'),
    running: busy,
    over: !busy && own.some((m) => m.role !== 'user' && m.role !== 'added'),
    ask: question?.id
  }
}
/** Talks with the conversation on screen. Leaving it ends the talk, so that no microphone stays open unseen. */
export function useTalk({
  sid,
  lang,
  snapshot,
  send,
  keep
}: {
  sid: number
  lang: string
  snapshot?: Snapshot
  send: (text: string) => Promise<boolean>
  keep: (text: string) => void
}) {
  const [talk, setTalk] = useState<Talk>({ phase: 'idle', draft: '', micOff: false, quiet: false })
  const now = useRef({ send, keep, snapshot })
  now.current = { send, keep, snapshot }
  const after = useRef(0)
  const level = useRef(0)
  const own = useMemo(() => {
    const mark = () => (after.current = now.current.snapshot?.messages.at(-1)?.id ?? 0)
    const mouth = systemMouth(lang, () => one.settle())
    const one = talkCall({
      ears: (ears) => void call('talk', { act: 'ears', sid, ears }).catch(() => undefined),
      mouth,
      send: (text) => {
        mark()
        return now.current.send(text)
      },
      keep: (text) => now.current.keep(text),
      silent: () => voiceSettings().silent,
      say: (what) => tr(what === 'ask' ? 'talkAsk' : what === 'rest' ? 'talkRest' : 'talkNothing'),
      changed: setTalk
    })
    return {
      ...one,
      typed: () => {
        mark()
        one.typed()
      }
    }
  }, [sid, lang])
  useEffect(() => {
    const stop = listen((...[kind, data]) => {
      if (kind !== 'talk' || data.sid !== sid) return
      if (data.kind === 'ready') own.ready()
      if (data.kind === 'quiet') own.quiet()
      if (data.kind === 'draft') own.draft(data.text)
      if (data.kind === 'said') void own.said(data.text)
      if (data.kind === 'level') {
        level.current = data.value
        own.level(data.value)
      }
      if (data.kind === 'ended') own.end(data.reason === 'person' ? undefined : data.reason)
    })
    return () => {
      stop()
      if (own.state().phase === 'idle') return
      own.end()
      void call('talk', { act: 'end', sid }).catch(() => undefined)
    }
  }, [own])
  useEffect(() => {
    if (snapshot?.t?.id === sid) own.reply(replyIn(snapshot, sid, after.current))
  }, [snapshot, talk.phase])
  return {
    ...talk,
    own,
    /** How loud it is just now. Read for every frame, and therefore not part of what is drawn anew. */
    level,
    start: () => {
      if (own.state().phase !== 'idle') return
      own.start()
      void call('talk', { act: 'start', sid, lang: lang as Lang }).catch(() => own.end('engine'))
    },
    end: () => {
      own.end()
      void call('talk', { act: 'end', sid }).catch(() => undefined)
    }
  }
}
export type TalkState = ReturnType<typeof useTalk>
