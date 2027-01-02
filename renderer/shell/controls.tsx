import { useEffect, useId, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { tr } from '../i18n'
type FormField = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
function isField(input: EventTarget): input is FormField {
  return (
    input instanceof HTMLInputElement ||
    input instanceof HTMLTextAreaElement ||
    input instanceof HTMLSelectElement
  )
}
function fieldValue(input: FormField) {
  if (input.type === 'password') return !!input.value
  if (input instanceof HTMLInputElement && ['checkbox', 'radio'].includes(input.type)) return input.checked
  return input.value
}
const unsaved = new Set<string>()
/** For edits that live in the state of a page instead of a form field. */
export function useUnsaved(changed: boolean) {
  const id = useId()
  useEffect(() => {
    if (changed) unsaved.add(id)
    else unsaved.delete(id)
    return () => {
      unsaved.delete(id)
    }
  }, [changed, id])
}
const initialFields = new WeakMap<FormField, string | boolean>()
export function hasUnsentChanges() {
  if (unsaved.size) return true
  return Array.from(document.querySelectorAll<FormField>(':is(.pageView, .modal) [data-unsent]')).some(
    (input) => initialFields.get(input) !== fieldValue(input)
  )
}

export function beginField(input: EventTarget) {
  if (isField(input) && !input.dataset.unsent) initialFields.set(input, fieldValue(input))
}
let revision = 0
export function changeField(input: EventTarget, organization: boolean) {
  if (
    isField(input) &&
    input.type !== 'search' &&
    !input.dataset.autosave &&
    (input.form || (organization && !(input instanceof HTMLSelectElement)))
  )
    input.dataset.unsent = String(++revision)
}
// A response acknowledges only the edits that were actually submitted.
export function acknowledgeForm(form: HTMLFormElement) {
  const submitted = Array.from(form.querySelectorAll<FormField>('[data-unsent]'), (field) => ({
    field,
    revision: field.dataset.unsent
  }))
  return () => {
    for (const { field, revision } of submitted) {
      if (field.dataset.unsent !== revision) continue
      delete field.dataset.unsent
      initialFields.set(field, fieldValue(field))
    }
  }
}
/** Asks before going on. The safe answer has the focus, and the first sentence reads as the question. */
export function verify(
  text: string,
  decision = true,
  accept = tr('approve'),
  cancel = tr('close'),
  danger = false
) {
  return new Promise<boolean>((resolve) => {
    const dialog = document.createElement('dialog'),
      row = document.createElement('div'),
      title = document.createElement('b')
    const lead = /^.+?(?:[。？！]|[?!.](?=\s)|(?=\n)|$)/.exec(text)?.[0] ?? text
    const rest = text.slice(lead.length).trim()
    title.textContent = lead
    dialog.className = 'verify'
    dialog.ariaLabel = lead
    dialog.append(title)
    if (rest) {
      const body = document.createElement('p')
      body.textContent = rest
      body.id = 'decision-' + crypto.randomUUID()
      dialog.setAttribute('aria-describedby', body.id)
      dialog.append(body)
    }
    row.className = 'row'
    for (const yes of decision ? [false, true] : [false]) {
      const button = document.createElement('button')
      button.dataset.id = yes ? 'acceptDecision' : 'cancelDecision'
      button.textContent = yes ? accept : cancel
      if (yes) button.className = danger ? 'primary danger' : 'primary'
      button.onclick = () => dialog.close(yes ? 'ok' : '')
      row.append(button)
    }
    dialog.append(row)
    dialog.onclick = (e) => {
      if (e.target === dialog && decision) {
        const box = dialog.getBoundingClientRect()
        const inside =
          e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom
        if (!inside) dialog.close('')
      }
    }
    dialog.onclose = () => {
      dialog.remove()
      resolve(dialog.returnValue === 'ok')
    }
    document.body.append(dialog)
    dialog.showModal()
  })
}
export function Batch<T>({
  values,
  render
}: {
  values: T[]
  render: (v: T, index: number) => React.ReactNode
}) {
  const [page, setPage] = useState(0)
  const n = 20,
    last = Math.ceil(values.length / n) - 1,
    p = Math.max(0, Math.min(last, page))
  if (!values.length) return <p className="blank">{tr('nothing')}</p>
  return (
    <>
      {last > 0 && (
        <div className="pageNav row">
          <button onClick={() => setPage(p - 1)} disabled={!p} title={tr('previous')}>
            <ChevronLeft />
          </button>
          {p * n + 1}–{Math.min((p + 1) * n, values.length)} / {values.length}
          <button onClick={() => setPage(p + 1)} disabled={p >= last} title={tr('nextHit')}>
            <ChevronRight />
          </button>
        </div>
      )}
      {values.slice(n * p, n * p + n).map(render)}
    </>
  )
}
