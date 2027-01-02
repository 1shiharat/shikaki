import { useEffect, useRef, useState } from 'react'
import {
  ArrowUp,
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  Cpu,
  History,
  MessageSquare,
  RotateCcw,
  Send,
  Settings,
  Sparkles
} from 'lucide-react'
import type { Snapshot } from '../../shared/model'
import { catalog } from '../../shared/integrations/catalog'
import {
  destination,
  prompt,
  writers,
  type Discussion,
  type Entry,
  type Review
} from '../../shared/integrations/inbox'
import { fmt, providerName, tr } from '../i18n'
import { openMenu } from '../shell/menu'
import { Modal } from '../shell/modal'
import { preferencesStore } from '../shell/preferences'
import { ProviderMark } from '../shell/providerMark'
import { toast } from '../shell/toast'
import { keyOf, refOf, senderName, type Apply, type Source } from './queue'
import { modes, RuleDialog } from './rule'

const remembered = (): { provider?: string; model?: string } => {
  try {
    return JSON.parse(sessionStorage.getItem('replyAI') || '{}')
  } catch {
    return {}
  }
}
/** Pairs of a service and an AI the person has agreed to send to without looking each time. */
const agreed = (): string[] => {
  try {
    const saved: unknown = JSON.parse(preferencesStore.getItem('draftConsent') || '[]')
    return Array.isArray(saved) ? saved.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}
/** Everything the AI receives, word for word, in the order it reads it. */
function Sending({ body }: { body: string }) {
  const { instruction, tone, currentDraft, untrusted } = JSON.parse(body) as {
    instruction: string
    tone: string
    currentDraft: string
    untrusted: { subject: string; text: string }
  }
  const parts = [
    ['instruction', instruction],
    ['tone', tone],
    ['draft', currentDraft],
    ['subject', untrusted.subject],
    ['source', untrusted.text]
  ]
  return (
    <dl className="sending" data-id="aiPreview">
      {parts.map(
        ([name, text]) =>
          text && (
            <div key={name}>
              <dt>{tr(name)}</dt>
              <dd>{text}</dd>
            </div>
          )
      )}
    </dl>
  )
}
/** Writes, polishes and sends one answer. Nothing leaves before the person has seen the final text. */
export function Reply({
  item,
  account,
  sid,
  snapshot,
  apply,
  sent,
  copy,
  open,
  consult,
  setup
}: {
  item: Entry
  account?: Source
  sid: number
  snapshot: Snapshot
  apply: Apply
  sent: () => void
  copy: (text: string) => void
  open: (url: string) => void
  consult: () => void
  setup: (page: 'settings' | 'connectors' | 'providers') => void
}) {
  const [text, setText] = useState(item.preference.draft)
  const [review, setReview] = useState<Review>()
  const [instruction, setInstruction] = useState('')
  const [asking, ask] = useState(false)
  const [always, setAlways] = useState(false)
  const [busy, setBusy] = useState<'draft' | 'send' | ''>('')
  const [turns, setTurns] = useState<Discussion>([])
  const [rewritten, setRewritten] = useState<{ before: string; after: string }>()
  const [ruling, setRuling] = useState(false)
  const ready = Object.keys(writers).filter((x) => snapshot.detected.includes(x))
  const apis = [...ready, ...snapshot.configured.filter((x) => Object.hasOwn(snapshot.apis, x))]
  const [ai, setAI] = useState(() => {
    const last = remembered()
    if (last.provider && apis.includes(last.provider))
      return { provider: last.provider, model: last.model || '' }
    // An agent the person already uses writes far better than the small model on this computer.
    return { provider: ready[0] ?? (snapshot.offlineModel || !apis.length ? 'offline' : apis[0]), model: '' }
  })
  const box = useRef<HTMLTextAreaElement>(null)
  const alive = useRef(true)
  const latest = useRef(text)
  latest.current = text
  const choose = (provider: string, model = '') => {
    setAI({ provider, model })
    sessionStorage.setItem('replyAI', JSON.stringify({ provider, model }))
  }
  useEffect(() => {
    alive.current = true
    void apply({ action: 'discussion', ...refOf(item) }).then((result) => {
      if (alive.current && result?.turns) setTurns(result.turns)
    })
    return () => {
      alive.current = false
    }
  }, [])
  const offline = ai.provider === 'offline'
  const task = instruction.trim() || tr(text.trim() ? 'polishTask' : 'replyTask')
  const body = prompt(item, item.rule.tone, task, text)
  const writer = Object.hasOwn(writers, ai.provider)
  const target = writer ? writers[ai.provider] : destination(snapshot.apis[ai.provider] || '', ai.model)
  const pair = item.account + ':' + ai.provider
  const { mode } = item.rule
  const writable = !!item.recipient && !!account?.config.allowWrite
  const editable = writable && ['confirm', 'auto'].includes(mode) && !item.receipt
  const service = account?.config.service
  const tools = service === 'mcp'
  const stored = text === item.preference.draft
  const save = () => apply({ action: 'saveDraft', ...refOf(item), text })
  useEffect(() => {
    if (item.receipt || stored) return
    const timer = setTimeout(() => void save(), 550)
    return () => clearTimeout(timer)
  }, [text, stored, item.receipt])
  function cancel() {
    if (review) void apply({ action: 'cancelReply', token: review.token })
    setReview(undefined)
    requestAnimationFrame(() => box.current?.focus())
  }
  useEffect(() => {
    // The approval belongs to this exact text and address.
    if (review && (review.recipient !== item.recipient || review.text !== text || !editable)) cancel()
  }, [review, text, item.recipient, editable])
  async function inspect() {
    if (busy || !text.trim() || !editable) return
    if (await save()) setReview((await apply({ action: 'reviewReply', ...refOf(item) }))?.review)
  }
  async function deliver() {
    if (!review || busy) return
    setBusy('send')
    const result = await apply({
      action: 'send',
      ...refOf(item),
      recipient: review.recipient,
      text: review.text,
      token: review.token,
      confirmed: true
    })
    setBusy('')
    setReview(undefined)
    if (result) sent()
    else await apply({ action: 'list' })
  }
  function allow() {
    if (always) preferencesStore.setItem('draftConsent', JSON.stringify([...new Set([...agreed(), pair])]))
    void draft()
  }
  async function draft() {
    ask(false)
    setBusy('draft')
    const before = text
    try {
      if (!(await save())) return
      const data = await apply({
        action: 'draft',
        ...refOf(item),
        provider: ai.provider,
        model: ai.model,
        instruction: task,
        sid,
        localOnly: offline,
        consent: offline ? null : { provider: ai.provider, model: ai.model, destination: target, body }
      })
      if (!data || !alive.current) return
      if (data.turns) setTurns(data.turns)
      const after = data.items.find((x) => keyOf(x) === keyOf(item))?.preference.draft || ''
      // Words typed while the AI was busy win over its answer, which stays in the history.
      if (latest.current !== before) return toast(tr('keptYours'), { kind: 'info' })
      setText(after)
      setRewritten({ before, after })
      setInstruction('')
      box.current?.focus()
    } finally {
      if (alive.current) setBusy('')
    }
  }
  const able = offline ? !!snapshot.offlineModel : writer || (!!ai.model.trim() && !!target)
  const request = () => {
    if (busy || !able) return
    if (offline || agreed().includes(pair)) void draft()
    else ask(true)
  }
  if (item.receipt) return null
  if (mode === 'notify')
    return (
      <div className="dock mailDock">
        <div className="mailNote">
          <span className="grow">{tr('notifyHere').replace('{name}', senderName(item.sender))}</span>
          <button onClick={() => setRuling(true)}>{tr('changeThis')}</button>
        </div>
        {ruling && <RuleDialog {...{ item, account, apply }} close={() => setRuling(false)} />}
      </div>
    )
  // Without a way to send, writing is as far as it goes.
  const reach = modes[writable ? mode : 'draft']
  return (
    <div className="dock mailDock">
      <div className="composerBox replyBox" data-busy={busy === 'draft'}>
        <div className="replyAsk">
          <Sparkles />
          <textarea
            rows={1}
            data-id="replyInstruction"
            aria-label={tr('howToReply')}
            placeholder={tr(text.trim() ? 'howToPolish' : 'howToReply')}
            maxLength={1000}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return
              e.preventDefault()
              request()
            }}
          />
          {turns.length > 0 && (
            <button
              className="iconButton"
              title={tr('earlierDrafts')}
              aria-haspopup="menu"
              onClick={(e) =>
                openMenu(
                  e,
                  [...turns].reverse().map((turn) => ({
                    label: turn.answer.replace(/\s+/g, ' ').slice(0, 46),
                    hint: fmt(turn.at),
                    icon: <History />,
                    run: () => {
                      setRewritten({ before: text, after: turn.answer })
                      setText(turn.answer)
                    }
                  }))
                )
              }
            >
              <History />
            </button>
          )}
          <button
            className="pickButton"
            data-id="replyAI"
            title={tr('replyWith')}
            aria-haspopup="menu"
            onClick={(e) =>
              openMenu(e, [
                {
                  label: tr('thisComputer'),
                  id: 'ai-offline',
                  icon: <Cpu />,
                  checked: offline || undefined,
                  disabled: !snapshot.offlineModel,
                  run: () => choose('offline')
                },
                ...apis.map((name) => ({
                  label: providerName(name),
                  id: 'ai-' + name,
                  icon: <ProviderMark name={name} />,
                  checked: ai.provider === name || undefined,
                  run: () => choose(name, ai.provider === name ? ai.model : '')
                })),
                '-',
                { label: tr('askInChat'), icon: <MessageSquare />, run: consult },
                !snapshot.offlineModel && {
                  label: tr('addOffline'),
                  icon: <Settings />,
                  run: () => setup('settings')
                }
              ])
            }
          >
            {offline ? <Cpu /> : <ProviderMark name={ai.provider} />}
            <span className="clip">{offline ? tr('thisComputer') : providerName(ai.provider)}</span>
            <ChevronDown />
          </button>
          {!offline && !writer && (
            <input
              className="replyModel mono"
              aria-label={tr('model')}
              placeholder={tr('model')}
              value={ai.model}
              onChange={(e) => choose(ai.provider, e.target.value)}
            />
          )}
          <button
            className="iconButton askButton"
            data-id="makeDraft"
            title={tr(
              able ? (text.trim() ? 'reviseReply' : 'makeDraft') : offline ? 'needsOffline' : 'needsModel'
            )}
            disabled={!!busy || !able}
            onClick={request}
          >
            {busy === 'draft' ? <i className="spinner" /> : <ArrowUp />}
          </button>
        </div>
        {busy === 'draft' && !text && (
          <div className="writingLines" role="status" aria-label={tr('doWriting')}>
            <i />
            <i />
          </div>
        )}
        <textarea
          ref={box}
          data-id="replyText"
          aria-label={tr('draft')}
          placeholder={busy === 'draft' ? '' : tr('replyTo').replace('{name}', senderName(item.sender))}
          value={text}
          maxLength={16000}
          onBlur={() => {
            if (!stored) void save()
          }}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.repeat) {
              e.preventDefault()
              void inspect()
            }
          }}
        />
        <div className="sendBar">
          <button className="pickButton" title={tr('replyRule')} onClick={() => setRuling(true)}>
            <reach.icon />
            <span className="clip">{tr(reach.name)}</span>
          </button>
          {rewritten && rewritten.after === text && (
            <button
              className="pickButton"
              data-id="undoDraft"
              onClick={() => {
                setText(rewritten.before)
                setRewritten(undefined)
              }}
            >
              <RotateCcw />
              {tr('beforeAI')}
            </button>
          )}
          <span className="grow" />
          {text && (
            <small className="savedMark" role="status">
              {stored ? <Check /> : <i className="spinner" />}
              {tr(stored ? 'draftSaved' : 'saving')}
            </small>
          )}
          {editable ? (
            <button
              className="primary replySend"
              data-id="reviewReply"
              data-keys={navigator.platform.startsWith('Mac') ? '⌘↵' : 'Ctrl+↵'}
              title={tr('confirmHelp')}
              disabled={!!busy || !text.trim()}
              onClick={inspect}
            >
              <Send />
              {tr('checkAndSend')}
            </button>
          ) : (
            <button
              className="replySend"
              data-id="copyReply"
              disabled={!text.trim()}
              title={tr(writable ? 'draftOnlyHelp' : 'readAccess')}
              onClick={() => copy(text)}
            >
              <Copy />
              {tr('copyReply')}
            </button>
          )}
        </div>
      </div>
      {!writable && (
        <p className="mailHint">
          {tr(tools ? 'feedReplyThere' : account?.config.allowWrite ? 'noRecipient' : 'cannotReplyHere')}
          {tools && item.link && (
            <button className="quietButton" data-id="openSource" onClick={() => open(item.link)}>
              <ArrowUpRight />
              {tr('openIt')}
            </button>
          )}
          {!tools && !account?.config.allowWrite && (
            <button className="quietButton" onClick={() => setup('connectors')}>
              {tr('changeThis')}
            </button>
          )}
        </p>
      )}
      {ruling && <RuleDialog {...{ item, account, apply }} close={() => setRuling(false)} />}
      {asking && (
        <Modal
          title={tr('sendToAI').replace('{name}', providerName(ai.provider))}
          close={() => ask(false)}
          wide
          id="consentDialog"
        >
          <div className="dialogForm">
            <p>{tr('sendToAIHelp')}</p>
            {!writer && (
              <dl className="sendFacts">
                <dt>{tr('target')}</dt>
                <dd>
                  <code>{target}</code>
                </dd>
                <dt>{tr('model')}</dt>
                <dd>
                  <code>{ai.model}</code>
                </dd>
              </dl>
            )}
            <Sending body={body} />
            <label className="checkField">
              <input
                type="checkbox"
                data-id="alwaysDraft"
                checked={always}
                onChange={(e) => setAlways(e.target.checked)}
              />
              <span>
                {tr('alwaysDraft')
                  .replace('{service}', account?.config.name || '')
                  .replace('{name}', providerName(ai.provider))}
              </span>
            </label>
            <footer className="modalFoot">
              <span className="grow" />
              <button autoFocus onClick={() => ask(false)}>
                {tr('cancelChoice')}
              </button>
              <button className="primary" data-id="allowDraft" onClick={allow}>
                <Sparkles />
                {tr('sendAndDraft')}
              </button>
            </footer>
          </div>
        </Modal>
      )}
      {review && (
        <Modal title={tr('sendThis')} close={cancel} busy={busy === 'send'} wide id="sendDialog">
          <div
            className="dialogForm"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.repeat) void deliver()
            }}
          >
            <dl className="sendFacts">
              <dt>{tr('sendsTo')}</dt>
              <dd>
                <bdi>{review.recipient}</bdi>
              </dd>
              <dt>{tr('subject')}</dt>
              <dd>{review.subject}</dd>
              <dt>{tr('sendsFrom')}</dt>
              <dd className="row">
                <ProviderMark name={review.service} />
                {[service && service !== 'mcp' && catalog[service].name, review.from]
                  .filter((x, i, list) => x && list.indexOf(x) === i)
                  .join(' · ')}
              </dd>
            </dl>
            <pre className="shelfText">{review.text}</pre>
            <footer className="modalFoot">
              <small className="grow">{tr('cannotUnsend')}</small>
              <button autoFocus data-id="cancelReply" disabled={busy === 'send'} onClick={cancel}>
                {tr('back')}
              </button>
              <button className="primary" data-id="sendReply" disabled={busy === 'send'} onClick={deliver}>
                {busy === 'send' ? <i className="spinner" /> : <Send />}
                {tr(account?.config.service === 'calendar' ? 'addCalendarEvent' : 'send')}
              </button>
            </footer>
          </div>
        </Modal>
      )}
    </div>
  )
}
