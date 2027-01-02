import { useState } from 'react'
import {
  ChevronRight,
  FilePen,
  ImageOff,
  FolderSearch,
  Globe,
  Hand,
  KeyRound,
  ListChecks,
  MessageCircleQuestion,
  MousePointerClick,
  Paperclip,
  Send,
  ShieldCheck,
  SquareTerminal,
  Workflow,
  Wrench
} from 'lucide-react'
import type { Run, Snapshot } from '../../shared/model'
import { tr } from '../i18n'
import { describeRequest, type PageRequest, type RequestKind } from './permission'
import { fieldsOf, toggleOption, setOther, buildAnswer, type Selection } from './selections'

type Prompt = NonNullable<Snapshot['question']>
const pageLooks: Record<PageRequest['kind'], { Icon: typeof Wrench; title: string; note?: string }> = {
  look: { Icon: Globe, title: 'askLook', note: 'askLookNote' },
  act: { Icon: MousePointerClick, title: 'askAct', note: 'askActNote' },
  send: { Icon: Send, title: 'askSend' },
  secret: { Icon: KeyRound, title: 'askSecret', note: 'askSecretNote' },
  file: { Icon: Paperclip, title: 'askFile' },
  held: { Icon: Hand, title: 'askHeld', note: 'askHeldNote' }
}
const looks: Record<Exclude<RequestKind, 'page'>, { Icon: typeof Wrench; title?: string }> = {
  flow: { Icon: Workflow, title: 'askFlow' },
  command: { Icon: SquareTerminal, title: 'askRun' },
  plan: { Icon: ListChecks, title: 'askPlan' },
  tool: { Icon: Wrench, title: 'askTool' },
  edit: { Icon: FilePen, title: 'askEdit' },
  web: { Icon: Globe, title: 'askWeb' },
  read: { Icon: FolderSearch, title: 'askRead' },
  pictures: { Icon: ImageOff, title: 'askPictures' },
  other: { Icon: ShieldCheck }
}
export function Question(props: { question: Prompt; sid: number; run: Run }) {
  return <Card key={props.question.id} {...props} />
}
function Card({ question: q, sid, run }: { question: Prompt; sid: number; run: Run }) {
  const [selections, set] = useState<Record<string, Selection>>({})
  const [sending, busy] = useState(false)
  const ask = q.kind === 'question'
  const fields = ask ? fieldsOf(q.value) : []
  const answer = buildAnswer(fields, selections)
  const request = ask ? undefined : describeRequest(q.value)
  const page = request?.page
  const look = page ? pageLooks[page.kind] : request && looks[request.kind as Exclude<RequestKind, 'page'>]
  const message =
    typeof q.value === 'object' && q.value && 'message' in q.value ? String(q.value.message) : ''
  async function send(value: number | string | null) {
    if (sending) return
    busy(true)
    try {
      await run('answer', { sid, id: q.id, value })
    } finally {
      busy(false)
    }
  }
  return (
    <section className="question" aria-label={tr(q.kind)}>
      <strong className="row" role="status">
        {look ? <look.Icon /> : <MessageCircleQuestion />}
        {message ||
          (request &&
            (look?.title ? tr(look.title).replace('{name}', () => request.title) : request.title)) ||
          tr(q.kind)}
      </strong>
      {request && (
        <div className="questionBody">
          {request.from && <p className="askFrom">{tr('askFrom').replace('{name}', request.from)}</p>}
          {request.purpose && <p>{request.purpose}</p>}
          {page?.control && <p className="askControl">{page.control}</p>}
          {page?.kind === 'look' && page.url !== page.site && <p className="mono askLink">{page.url}</p>}
          {page?.agree && <p className="askNote">{tr('askAgreeNote')}</p>}
          {page && pageLooks[page.kind].note && <p className="askNote">{tr(pageLooks[page.kind].note!)}</p>}
          {request.command && <pre className="askCommand">{request.command}</pre>}
          {request.phases.length > 0 && (
            <ol className="askPhases">
              {request.phases.map((title, i) => (
                <li key={i}>{title}</li>
              ))}
            </ol>
          )}
          {request.kind === 'flow' && <p className="askNote">{tr('askFlowNote')}</p>}
          {request.script && (
            <details>
              <summary>
                <ChevronRight className="chevron" />
                {tr('flowScript')}
              </summary>
              <pre>{request.script}</pre>
            </details>
          )}
          {request.link && <p className="mono askLink">{request.link}</p>}
          {request.input && <pre>{request.input}</pre>}
          {request.paths.length > 0 && (
            <ul className="askPaths">
              {request.paths.map((path) => (
                <li key={path} className="mono">
                  {path}
                </li>
              ))}
            </ul>
          )}
          {request.diffs.map((diff, i) => (
            <pre key={i} className="stepOutput">
              {diff.map((line, n) => (
                <div key={n} className={line[0] === '+' ? 'plus' : 'minus'}>
                  {line}
                </div>
              ))}
            </pre>
          ))}
          {request.rules.length > 0 && (
            <p className="askRules">
              {tr('allowInChatScope')}{' '}
              {request.rules.map((rule) => (
                <code key={rule}>{rule}</code>
              ))}
            </p>
          )}
          {request.raw && (
            <details>
              <summary>
                <ChevronRight className="chevron" />
                {tr('details')}
              </summary>
              <pre>{request.raw}</pre>
            </details>
          )}
        </div>
      )}
      {ask && !fields.length && <p role="alert">{tr('unsupportedQuestion')}</p>}
      <div className="questionItems">
        {fields.map((field, i) => {
          const selection = Object.hasOwn(selections, field.id)
            ? selections[field.id]
            : { values: [], other: '' }
          return (
            <fieldset key={field.id} disabled={sending}>
              <legend>
                {fields.length > 1 && (
                  <small>
                    {i + 1} / {fields.length} ·{' '}
                  </small>
                )}
                {field.title} {field.required ? '*' : ''}
              </legend>
              {field.description && <p>{field.description}</p>}
              <div className="choices">
                {field.options.map((opt) => (
                  <label key={opt.value}>
                    <input
                      type={field.multiSelect ? 'checkbox' : 'radio'}
                      name={q.id + '-' + i}
                      checked={selection.values.includes(opt.value)}
                      onChange={() =>
                        set((old) => ({ ...old, [field.id]: toggleOption(field, selection, opt.value) }))
                      }
                    />
                    <span>
                      {opt.label}
                      {opt.description && <small>{opt.description}</small>}
                    </span>
                  </label>
                ))}
              </div>
              {field.allowOther && (
                <input
                  className="answerText"
                  type={field.numeric ? 'number' : 'text'}
                  placeholder={field.options.length ? tr('otherChoice') : field.title}
                  aria-label={field.options.length ? tr('otherChoice') : field.title}
                  value={selection.other}
                  maxLength={4000}
                  onChange={(e) => {
                    const text = e.target.value
                    set((old) => ({ ...old, [field.id]: setOther(field, selection, text) }))
                  }}
                  onKeyDown={(e) => {
                    if (!e.nativeEvent.isComposing && e.key === 'Enter' && fields.length === 1 && answer)
                      void send(answer)
                  }}
                />
              )}
            </fieldset>
          )
        })}
      </div>
      <div className="row wrap questionActions">
        <button disabled={sending} onClick={() => send(null)}>
          {tr(
            ask
              ? 'skipQuestion'
              : request?.kind === 'plan'
                ? 'revisePlan'
                : page?.kind === 'held'
                  ? 'pageKeep'
                  : 'deny'
          )}
        </button>
        {q.options?.map((k, i) => (
          <button
            key={i}
            data-id={k}
            className={i ? '' : 'primary'}
            disabled={sending}
            onClick={() => send(i)}
          >
            {tr(k)}
          </button>
        ))}
        {ask && (
          <button className="primary" disabled={!answer || sending} onClick={() => send(answer)}>
            <Send />
            {tr('send')}
          </button>
        )}
      </div>
    </section>
  )
}
