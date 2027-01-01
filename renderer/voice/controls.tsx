import { useEffect, useRef } from 'react'
import { AudioLines, ChevronDown, Hand, Mic, MicOff, RotateCw, Volume2, VolumeX, X } from 'lucide-react'
import { tr } from '../i18n'
import { openMenu } from '../shell/menu'
import type { Trouble } from './call'
import { rates, saveVoice, voicesFor, voiceSettings } from './mouth'
import type { TalkState } from './useTalk'

const troubles: Record<Trouble, string> = {
  idle: 'talkIdle',
  locked: 'talkLocked',
  denied: 'talkDenied',
  noMic: 'talkNoMic',
  language: 'talkLanguage',
  engine: 'talkEngine'
}
/** Writes how loud it is straight to the element, so that nothing is drawn anew for it. */
function useLoudness(talk: TalkState) {
  const box = useRef<HTMLDivElement>(null)
  const { phase, micOff, level } = talk
  useEffect(() => {
    let frame = 0
    let shown = 0
    const paint = () => {
      const wanted = phase === 'listening' && !micOff ? Math.min(1, level.current ** 0.6) : 0
      // It rises at once and falls slowly, like the needle of a meter.
      shown += (wanted - shown) * (wanted > shown ? 0.45 : 0.12)
      box.current?.style.setProperty('--loud', shown.toFixed(3))
      frame = requestAnimationFrame(paint)
    }
    paint()
    return () => cancelAnimationFrame(frame)
  }, [phase, micOff])
  return box
}
/** The light above the input: who has the word, and how loud. */
export function TalkGlow({ talk }: { talk: TalkState }) {
  const box = useLoudness(talk)
  return (
    <div className="talkGlow" ref={box} data-phase={talk.micOff ? 'off' : talk.phase} aria-hidden="true">
      <i />
      <i />
      <i />
    </div>
  )
}
export const talkHint = ({ phase, micOff, draft }: TalkState) =>
  draft ||
  tr(
    phase === 'connecting'
      ? 'talkConnecting'
      : phase === 'processing'
        ? 'talkProcessing'
        : phase === 'speaking'
          ? 'talkSpeaking'
          : micOff
            ? 'talkMuted'
            : 'talkListening'
  )
export function TalkStart({ talk }: { talk: TalkState }) {
  return (
    <button className="sendButton primary talkStart" data-id="talk" title={tr('talk')} onClick={talk.start}>
      <AudioLines />
    </button>
  )
}
export function TalkControls({ talk, lang }: { talk: TalkState; lang: string }) {
  const { phase, micOff, own } = talk
  const box = useLoudness(talk)
  function menu(e: React.MouseEvent) {
    const settings = voiceSettings()
    const change = (next: Partial<typeof settings>) => {
      saveVoice({ ...settings, ...next })
      if (next.silent) own.hush()
    }
    const chosen = settings.voices[lang]
    openMenu(e, [
      {
        label: tr('talkSystemVoice'),
        id: 'voiceSystem',
        checked: !chosen,
        run: () => change({ voices: { ...settings.voices, [lang]: '' } })
      },
      ...voicesFor(lang)
        .slice(0, 8)
        .map((x) => ({
          label: x.name,
          checked: chosen === x.voiceURI,
          run: () => change({ voices: { ...settings.voices, [lang]: x.voiceURI } })
        })),
      '-',
      ...rates.map((rate) => ({
        label: tr('talkRate').replace('{rate}', String(rate)),
        id: 'rate-' + rate,
        checked: settings.rate === rate,
        run: () => change({ rate })
      })),
      '-',
      {
        label: tr('talkSilent'),
        id: 'talkSilent',
        detail: tr('talkSilentHelp'),
        icon: settings.silent ? <VolumeX /> : <Volume2 />,
        checked: settings.silent,
        run: () => change({ silent: !settings.silent })
      }
    ])
  }
  return (
    <div className="talkControls" ref={box}>
      {phase === 'speaking' && (
        <button className="talkHush" data-id="talkHush" title={tr('talkHushHelp')} onClick={own.hush}>
          <Hand />
          {tr('talkHush')}
        </button>
      )}
      {phase !== 'connecting' && (
        <>
          <button
            className="iconButton"
            data-id="talkMic"
            aria-pressed={micOff}
            title={tr(micOff ? 'talkMicOn' : 'talkMicOff')}
            onClick={() => own.mic(!micOff)}
          >
            {micOff ? <MicOff /> : <Mic />}
          </button>
          <button
            className="iconButton talkMenu"
            data-id="talkSettings"
            title={tr('talkSettings')}
            onClick={menu}
          >
            <ChevronDown />
          </button>
        </>
      )}
      <button className="talkEnd" data-id="talkEnd" data-phase={phase} onClick={talk.end}>
        <span className="talkBars" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        {tr(phase === 'connecting' ? 'cancelChoice' : 'talkEnd')}
      </button>
    </div>
  )
}
/** Why it ended, or why nothing is heard. */
export function TalkNotice({ talk }: { talk: TalkState }) {
  const text = talk.ended ? tr(troubles[talk.ended]) : talk.quiet ? tr('talkQuiet') : ''
  if (!text) return null
  return (
    <div className="talkNotice" role="alert">
      <MicOff />
      <span>{text}</span>
      {talk.ended && (
        <button data-id="talkAgain" onClick={talk.start}>
          <RotateCw />
          {tr('tryAgain')}
        </button>
      )}
      <button className="iconButton" title={tr('close')} onClick={talk.own.dismiss}>
        <X />
      </button>
    </div>
  )
}
