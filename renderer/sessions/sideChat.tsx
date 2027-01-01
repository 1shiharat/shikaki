import { useEffect, useRef, useState } from 'react'
import { ArrowLeftToLine, ArrowUp, Square, SquareTerminal } from 'lucide-react'
import type { Run, Snapshot } from '../../shared/model'
import { tr } from '../i18n'
import { ProviderMark } from '../shell/providerMark'
import { Transcript } from '../conversation/transcript'
import { Question } from './question'
import { useFollow } from './follow'

/** Another conversation, shown in the work area beside the current one. */
export function SideChat({ sid, run, select }: { sid: number; run: Run; select: () => void }) {
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [body, setBody] = useState(sessionStorage.getItem('side:' + sid) ?? '')
  const busy = !!snapshot?.running.includes(sid)
  const log = useRef<HTMLDivElement>(null)
  useFollow(log, sid)
  useEffect(() => {
    sessionStorage.setItem('side:' + sid, body)
  }, [sid, body])
  useEffect(() => {
    let alive = true,
      seq = 0
    const load = async () => {
      const n = ++seq
      const value = await window.shikaki.call('state', { sid }).catch(() => undefined)
      if (alive && n === seq && value) setSnapshot(value)
    }
    void load()
    const off = window.shikaki.listen((...[kind, data]) => {
      if (kind === 'refresh' && (!data || data === sid)) void load()
      if (kind === 'chunk' && data.sid === sid)
        setSnapshot(
          (old) =>
            old && {
              ...old,
              messages: old.messages.map((m) => (m.id === data.id ? { ...m, body: m.body + data.part } : m))
            }
        )
    })
    return () => {
      alive = false
      off()
    }
  }, [sid])
  async function send() {
    if (body.trim() && (await run('send', { sid, body }))) setBody('')
  }
  return (
    <section className="sidechat">
      <div className="paneBar">
        <ProviderMark name={snapshot?.t?.provider || 'local'} />
        <b className="grow clip">{snapshot?.t?.title || tr('new')}</b>
        {busy && <i />}
        <button title={tr('swap')} data-id="swapChat" onClick={select}>
          <ArrowLeftToLine />
        </button>
      </div>
      <div className="paneScroll" ref={log}>
        <div className="column">
          {snapshot?.t && (
            <Transcript
              root={snapshot.t.root}
              messages={snapshot.messages}
              {...{ sid, run, busy }}
              provider={snapshot.t.provider}
            />
          )}
        </div>
      </div>
      {snapshot?.question && <Question sid={sid} run={run} question={snapshot.question} />}
      {snapshot?.own && (
        <p className="paneNote" data-id="away">
          <SquareTerminal />
          {tr('ownAway')}
        </p>
      )}
      <div className="sideComposer">
        <textarea
          rows={2}
          aria-label={tr('ask')}
          placeholder={tr('ask')}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
            e.preventDefault()
            void send()
          }}
        />
        {busy && (
          <button title={tr('stop')} onClick={() => run('stop', { sid })}>
            <Square />
          </button>
        )}
        <button className="primary" title={tr('send')} disabled={!body.trim()} onClick={send}>
          <ArrowUp />
        </button>
      </div>
    </section>
  )
}
