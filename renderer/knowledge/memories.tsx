import { useRef, useState, type ReactNode } from 'react'
import { Check, Pencil, Plus, X } from 'lucide-react'
import {
  limits,
  memoryKinds,
  ownKinds,
  type Memory,
  type MemoryKind,
  type OwnKind
} from '../../core/knowledge/model'
import { locale, tr } from '../i18n'
import { ago } from '../sidebar/state'

type Kind = MemoryKind | OwnKind
export const kindLabels: Record<Kind, string> = {
  rule: 'kindRule',
  decision: 'kindDecision',
  todo: 'kindTodo',
  open: 'kindOpen',
  fact: 'kindFact',
  style: 'ownStyle',
  self: 'ownSelf',
  work: 'ownWork',
  plan: 'ownPlan'
}
const isOwn = (kind: Kind) => ownKinds.some((x) => x === kind)
export const day = (time: number) =>
  new Date(time).toLocaleDateString(locale, { month: 'short', day: 'numeric', year: yearOf(time) })
// The year only matters when it is another one.
const yearOf = (time: number) =>
  new Date(time).getFullYear() === new Date().getFullYear() ? undefined : ('numeric' as const)

/** Writes one thing to remember, new or anew. */
function Editor({
  kind: first,
  body = '',
  own,
  placeholder,
  save,
  cancel
}: {
  kind: Kind
  body?: string
  own: boolean
  placeholder?: string
  save: (value: { kind: Kind; body: string }) => Promise<unknown>
  cancel: () => void
}) {
  const [text, setText] = useState(body)
  const [kind, setKind] = useState<Kind>(first)
  const [saving, setSaving] = useState(false)
  const max = own ? limits.own : limits.memory
  const ready = !!text.trim() && !saving
  async function submit() {
    if (!ready) return
    setSaving(true)
    const done = await save({ kind, body: text.trim() })
    // A failure keeps what was written.
    if (done) cancel()
    else setSaving(false)
  }
  return (
    <form
      className="memoryEditor"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <textarea
        autoFocus
        rows={2}
        maxLength={max}
        value={text}
        placeholder={placeholder}
        aria-label={tr('memoryText')}
        onFocus={(e) => e.target.setSelectionRange(text.length, text.length)}
        onChange={(e) => setText(e.target.value.replace(/\n/g, ' '))}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Enter') {
            e.preventDefault()
            void submit()
          }
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            cancel()
          }
        }}
      />
      <div className="row">
        <select aria-label={tr('memoryKind')} value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          {(own ? ownKinds : memoryKinds).map((x) => (
            <option key={x} value={x}>
              {tr(kindLabels[x])}
            </option>
          ))}
        </select>
        <span className="grow" />
        {text.length > max * 0.7 && (
          <small className="tabular">
            {text.length} / {max}
          </small>
        )}
        <button type="button" className="quietButton" onClick={cancel}>
          {tr('cancelChoice')}
        </button>
        <button type="submit" className="primary" disabled={!ready} data-busy={saving}>
          {tr('save')}
        </button>
      </div>
    </form>
  )
}
/** One thing that is remembered. Pressing the text corrects it in place. */
export function MemoryRow({
  item,
  change,
  children,
  mark
}: {
  item: Memory
  change: (value: { kind: Kind; body: string }) => Promise<unknown>
  /** What else can be done with it. */
  children?: ReactNode
  mark?: ReactNode
}) {
  const [editing, edit] = useState(false)
  if (editing)
    return (
      <li className="memoryRow" data-editing="true">
        <Editor
          kind={item.kind}
          body={item.body}
          own={isOwn(item.kind)}
          save={change}
          cancel={() => edit(false)}
        />
      </li>
    )
  return (
    <li className="memoryRow" data-memory={item.id} data-open={item.open}>
      <button className="memoryText" title={tr('edit')} onClick={() => edit(true)}>
        <span>{item.body}</span>
        <small>
          <em data-kind={item.kind}>{tr(kindLabels[item.kind])}</em>
          {item.until
            ? tr('holdsUntil').replace('{day}', day(item.until - 1))
            : ago(item.updated, Date.now(), locale)}
          {item.open && ' · ' + tr('memoryUnseen')}
          {mark}
        </small>
      </button>
      <span className="memoryActions">{children}</span>
    </li>
  )
}
/** Something an AI noticed. It is only kept once the person agrees. */
export function OfferRow({
  item,
  about,
  keep,
  dismiss
}: {
  item: Memory
  about?: string
  keep: (value?: { kind: Kind; body: string }) => Promise<unknown>
  dismiss: () => Promise<unknown>
}) {
  const [editing, edit] = useState(false)
  const [answered, answer] = useState<'kept' | 'dismissed'>()
  const act = async (state: 'kept' | 'dismissed', work: () => Promise<unknown>) => {
    answer(state)
    if (!(await work())) answer(undefined)
  }
  if (editing)
    return (
      <li className="offerRow" data-editing="true">
        <Editor
          kind={item.kind}
          body={item.body}
          own={isOwn(item.kind)}
          save={(value) => keep(value)}
          cancel={() => edit(false)}
        />
      </li>
    )
  return (
    <li className="offerRow" data-memory={item.id} data-answer={answered} inert={!!answered}>
      <p>{item.body}</p>
      <div className="row">
        <small className="grow clip">
          <em data-kind={item.kind}>{tr(kindLabels[item.kind])}</em>
          {[about, item.until && tr('holdsUntil').replace('{day}', day(item.until - 1))]
            .filter(Boolean)
            .join(' · ')}
        </small>
        <button className="iconButton" title={tr('edit')} onClick={() => edit(true)}>
          <Pencil />
        </button>
        <button className="quietButton" data-id="dismissOffer" onClick={() => act('dismissed', dismiss)}>
          <X />
          {tr('offerNo')}
        </button>
        <button className="offerYes" data-id="keepOffer" onClick={() => act('kept', () => keep())}>
          <Check />
          {tr('offerYes')}
        </button>
      </div>
    </li>
  )
}
export function AddMemory({
  own,
  add
}: {
  own: boolean
  add: (value: { kind: Kind; body: string }) => Promise<unknown>
}) {
  const [open, setOpen] = useState(false)
  // Somebody who writes one thing often has a second one, so the field stays open.
  const [count, next] = useState(0)
  const button = useRef<HTMLButtonElement>(null)
  if (!open)
    return (
      <button ref={button} className="addRow" data-id="addMemory" onClick={() => setOpen(true)}>
        <Plus />
        {tr('memoryAdd')}
      </button>
    )
  return (
    <div className="memoryRow" data-editing="true">
      <Editor
        key={count}
        kind={own ? 'style' : 'rule'}
        own={own}
        placeholder={tr(own ? 'memoryOwnExample' : 'memoryExample')}
        save={async (value) => {
          const done = await add(value)
          if (done) next(count + 1)
          return undefined
        }}
        cancel={() => setOpen(false)}
      />
    </div>
  )
}
