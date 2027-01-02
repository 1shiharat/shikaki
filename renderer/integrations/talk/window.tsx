import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp, CircleAlert, Check, Square, SquarePen } from 'lucide-react'
import { ability } from '../../../shared/abilities'
import type { Reader } from '../../../shared/integrations/mcp'
import type { Press, Talk, TalkCommand, TalkItem } from '../../../shared/integrations/talk'
import { locale, tr } from '../../i18n'
import { Markdown } from '../../sessions/markdown'
import { AiChip } from '../../sessions/modelBar'
import { Modal } from '../../shell/modal'
import { preferencesStore } from '../../shell/preferences'
import type { Place } from '../tools/form'
import { TalkCard } from './cards'

const examples = ['feedTalkMine', 'feedTalkComments', 'feedTalkTomorrow', 'feedTalkLook']
/** What was typed stays when the window is closed. */
let draft = ''
const savedAI = (): Reader | undefined => {
  try {
    const { provider, model, effort } = JSON.parse(preferencesStore.getItem('linkAI') || '{}')
    return provider ? { provider, model: model || '', effort: effort || '' } : undefined
  } catch {
    return undefined
  }
}
/** What the AI did, in one line. Its own name for it is only in the tip. */
function Step({ item: { tool, state, count, about = '' } }: { item: Extract<TalkItem, { by: 'step' }> }) {
  const told: Record<string, [busy: string, done?: string]> = {
    list_connections: ['feedStepOverview', 'feedStepOverviewDone'],
    find_servers: ['feedStepLook', count ? 'feedStepFound' : count === 0 ? 'feedStepFoundNone' : undefined],
    list_tools: ['feedStepTools', count === undefined ? undefined : 'feedStepToolsDone'],
    try_tool: ['feedStepTry'],
    propose: ['feedStepPropose']
  }
  const [busy, done] = told[tool] ?? ['loading']
  const text = state === 'busy' ? busy : state === 'done' ? done : 'feedStepFailed'
  // The card that follows says it better.
  if (!text) return null
  return (
    <p className="askStep" data-state={state} title={tool} role="status">
      {state === 'busy' ? <i className="spinner" /> : state === 'done' ? <Check /> : <CircleAlert />}
      {tr(text)
        .replace('{n}', String(count ?? ''))
        .replace('{name}', () => about)}
    </p>
  )
}
/** A conversation with an AI that can only look and propose. Everything else is a button of the person. */
export function TalkDialog({
  close,
  openInbox,
  ...place
}: Place & { close: () => void; openInbox: () => void }) {
  const { run, snapshot, providers } = place
  const [talk, setTalk] = useState<Talk>()
  const [text, write] = useState(draft)
  const [chosen, choose] = useState(savedAI)
  const fit = (x: string) => ability(x).only && x !== 'offline'
  const usable = snapshot.ready.filter(fit)
  const first = usable.find((x) => !Object.hasOwn(snapshot.apis, x))
  const ai =
    chosen && usable.includes(chosen.provider)
      ? chosen
      : first
        ? { provider: first, model: '', effort: '' }
        : undefined
  const box = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  draft = text
  const act = async (command: TalkCommand) => {
    const now = await run('linkTalk', { command })
    if (now) setTalk(now)
    return !!now
  }
  useEffect(() => {
    const off = window.shikaki.listen((...[kind, data]) => {
      if (kind === 'linkTalk') setTalk(data)
    })
    void act({ do: 'open' })
    return off
  }, [])
  const items = talk?.items ?? []
  const busy = !!talk?.busy
  const last = items.at(-1)
  const card = items.findLast((x) => x.by === 'card')
  // A card can also change while words stand below it.
  const end = [
    last?.id,
    last?.by === 'step' ? last.state : last && last.by !== 'card' && last.text.length,
    card?.id,
    card?.rev
  ].join()
  useLayoutEffect(() => {
    const show = () => {
      const box = log.current
      if (!box) return
      box.scrollTop = box.scrollHeight
      // What waits for a decision is seen from its beginning, also when words follow it.
      const card = [...box.querySelectorAll('.linkCard')].at(-1)
      const above = card ? box.getBoundingClientRect().top - card.getBoundingClientRect().top : 0
      if (above > 0) box.scrollTop -= above + 12
    }
    show()
    // Once more when the card has its full height.
    const timer = setTimeout(show, 200)
    return () => clearTimeout(timer)
  }, [end, busy])
  useEffect(() => {
    // The button that was pressed is gone with its card. The next key must still reach the window.
    if (document.activeElement === document.body || document.activeElement?.matches('dialog'))
      box.current?.focus()
  }, [end, busy])
  const canSend = !!text.trim() && !!ai && !busy
  const send = () => {
    if (!canSend || !ai) return
    const said = text.trim()
    write('')
    void act({ do: 'say', text: said, ai, lang: locale, sid: snapshot.t?.id })
  }
  const press = (item: string, rev: number, what: Press) =>
    void act({ do: 'press', item, rev, what, ai, lang: locale, sid: snapshot.t?.id })
  const fill = (words: string) => {
    write(words)
    box.current?.focus()
  }
  return (
    <Modal
      title={tr('askToLink')}
      close={close}
      id="talkDialog"
      large
      kept
      aside={
        <>
          {items.length > 0 && (
            <button
              className="quietButton"
              data-id="freshTalk"
              title={tr('feedTalkFresh')}
              onClick={() => void act({ do: 'fresh' })}
            >
              <SquarePen />
              <span>{tr('feedTalkFresh')}</span>
            </button>
          )}
          <span className="grow" />
          <AiChip
            {...{ snapshot, run, fit }}
            value={ai}
            manageAccounts={providers}
            connect={providers}
            choose={(next) => {
              choose(next)
              preferencesStore.setItem('linkAI', JSON.stringify(next))
            }}
          />
        </>
      }
    >
      <div className="linkTalk">
        <div className="askLog" ref={log} role="log" aria-label={tr('conversation')}>
          {talk && !items.length && (
            <div className="askStart">
              <p>{tr('feedTalkStart')}</p>
              <div className="chips">
                {examples.map((x) => (
                  <button key={x} data-id={x} onClick={() => fill(tr(x))}>
                    {tr(x)}
                  </button>
                ))}
              </div>
              {!usable.length && (
                <div className="snagCard" data-id="noTalkAI">
                  <div>
                    <CircleAlert />
                    <span>{tr('feedTalkNoAI')}</span>
                    <button onClick={providers}>{tr('connectAI')}</button>
                  </div>
                </div>
              )}
            </div>
          )}
          {items.map((x) =>
            x.by === 'step' ? (
              <Step key={x.id} item={x} />
            ) : x.by === 'card' ? (
              <TalkCard
                key={x.id}
                {...{ ...place, ai, openInbox }}
                item={x}
                busy={busy}
                press={(what) => press(x.id, x.rev, what)}
              />
            ) : (
              <article key={x.id} className={(x.by === 'person' ? 'user' : 'assistant') + ' entry'}>
                <div className="entryBody">
                  {x.by === 'person' ? <div className="userText">{x.text}</div> : <Markdown text={x.text} />}
                </div>
              </article>
            )
          )}
          {busy && (last?.by === 'person' || (last?.by === 'card' && last.over)) && (
            <p className="askStep" role="status">
              <i className="spinner" />
              {tr('feedTalkThinking')}
            </p>
          )}
        </div>
        <div className="composerBox">
          <textarea
            ref={box}
            rows={1}
            data-id="talkText"
            aria-label={tr('askToLink')}
            placeholder={tr('feedTalkHint')}
            maxLength={4000}
            value={text}
            onChange={(e) => write(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                send()
              }
              // One step leads to what waits for a decision, wherever it stands above.
              const main = [...(log.current?.querySelectorAll('.askCard') ?? [])]
                .at(-1)
                ?.querySelector<HTMLElement>('[data-main]:enabled')
              if (e.key !== 'Tab' || e.shiftKey || text || !main) return
              e.preventDefault()
              main.focus()
            }}
          />
          <div className="sendBar">
            <small className="grow clip">
              {tr(ai || !usable.length ? 'feedTalkPromise' : 'feedPickFirst')}
            </small>
            {busy ? (
              <button
                className="stopButton"
                data-id="stopTalk"
                title={tr('stop')}
                onClick={() => void act({ do: 'stop' })}
              >
                <Square />
              </button>
            ) : (
              <button
                className="sendButton primary"
                data-id="sendTalk"
                title={tr('send')}
                disabled={!canSend}
                onClick={send}
              >
                <ArrowUp />
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  )
}
