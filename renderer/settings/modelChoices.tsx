import { useRef, useState } from 'react'
import { Plus, RotateCcw, Search } from 'lucide-react'
import { defaults, modelTitle, pickerModels, validModel } from '../../shared/modelChoices'
import type { Snapshot } from '../../shared/model'
import { ProviderMark } from '../shell/providerMark'
import { providerName, tr } from '../i18n'

/** A searchable checklist. Typing something that is not listed offers to add it. */
export function Choices({
  title,
  provider,
  name,
  initial,
  candidates,
  policy = false,
  names,
  change
}: {
  title: string
  provider?: string
  name: 'models' | 'providers'
  initial: string[]
  candidates: string[]
  policy?: boolean
  names?: Snapshot['modelNames']
  /** For pages that keep the choice themselves instead of reading it from a form. */
  change?: (list: string[]) => void
}) {
  const [edited, remember] = useState<string[]>()
  const select = (list?: string[]) => {
    remember(list)
    change?.(list ?? initial)
  }
  const [query, search] = useState('')
  const field = useRef<HTMLInputElement>(null)
  const selected = edited ?? initial
  const typed = query.trim()
  const list = [...new Set([...initial, ...candidates, ...selected])]
  const labelOf = (id: string) =>
    provider ? modelTitle({ modelNames: names }, provider, id) : name === 'providers' ? providerName(id) : id
  const shown = list.filter((id) => (labelOf(id) + ' ' + id).toLowerCase().includes(typed.toLowerCase()))
  const full = selected.length >= 500
  const canAdd = validModel(typed) && !list.includes(typed) && !full
  const toggle = (id: string) =>
    select(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id])
  function add() {
    select([typed, ...selected])
    search('')
    field.current?.focus()
  }
  return (
    <fieldset className="picklist">
      <legend>{title}</legend>
      {selected.map((value) => (
        <input key={value} type="hidden" name={name} value={value} />
      ))}
      <div className="choiceBar">
        <label className="sideSearch">
          <Search />
          <input
            ref={field}
            type="search"
            aria-label={tr(name === 'models' ? 'findModel' : 'findProvider')}
            placeholder={tr(name === 'models' ? 'findModel' : 'findProvider')}
            maxLength={200}
            value={query}
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return
              if (e.key === 'Enter') {
                e.preventDefault()
                if (shown.length === 1) toggle(shown[0])
                else if (canAdd) add()
              }
              if (e.key === 'Escape' && query) {
                e.stopPropagation()
                search('')
              }
            }}
          />
        </label>
        <small aria-live="polite" className="tabular">
          {selected.length ? selected.length + ' / ' + list.length : tr(policy ? 'all' : 'auto')}
        </small>
        <button
          type="button"
          className="quietButton"
          hidden={policy && !selected.length}
          disabled={!policy && !edited}
          onClick={() => {
            select(policy ? [] : undefined)
            search('')
          }}
        >
          <RotateCcw />
          {tr(policy ? 'clearPicked' : 'restore')}
        </button>
      </div>
      <div className="choiceList">
        {shown.map((id) => {
          const chosen = selected.includes(id)
          const label = labelOf(id)
          return (
            <label key={id} data-chosen={chosen}>
              <input
                type="checkbox"
                checked={chosen}
                disabled={!chosen && full}
                onChange={() => toggle(id)}
              />
              {name === 'providers' && <ProviderMark name={id} />}
              <span>
                {label}
                {provider && label !== id && <small>{id}</small>}
              </span>
            </label>
          )
        })}
        {canAdd && (
          <button type="button" className="addChoice" onClick={add}>
            <Plus />
            <span>
              {tr('addItem')} · <b>{typed}</b>
            </span>
          </button>
        )}
        {!shown.length && !canAdd && <p>{tr(typed ? 'invalid' : 'typeModel')}</p>}
      </div>
      {!policy && <small>{tr('modelChoicesHelp')}</small>}
    </fieldset>
  )
}

export function ModelChoices({ provider, data }: { provider: string; data: Snapshot }) {
  const detected = data.detectedModels?.[provider] || []
  const initial = pickerModels(data, provider).filter(validModel).slice(0, 500)
  const candidates = [
    ...detected,
    ...(defaults[provider] || []),
    ...(data.recentModels[provider] || [])
  ].filter(validModel)
  return (
    <Choices
      title={tr('pickerModels')}
      name="models"
      provider={provider}
      names={data.modelNames}
      initial={initial}
      candidates={candidates}
    />
  )
}
