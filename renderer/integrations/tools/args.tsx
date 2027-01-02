import { useState } from 'react'
import { ChevronDown, CircleAlert, Clock, Search, X } from 'lucide-react'
import type { Ask as Question } from '../../../core/agents/tools'
import { leaves } from '../../../core/inbox/reading'
import { slot, type Args, type Slot } from '../../../core/inbox/slots'
import type { ToolRow } from '../../../shared/integrations/mcp'
import { tr } from '../../i18n'
import { openMenu } from '../../shell/menu'

/** What a tool is called for people. The name for programs is in the tip. */
export const toolTitle = (tool: Pick<ToolRow, 'name' | 'title'>) => tool.title || tool.name

/** The tools of a server. Those that read come first, and those that change something cannot be chosen. */
export function ToolPick({
  tools,
  chosen,
  choose,
  label = tr('feedTool')
}: {
  tools: ToolRow[]
  chosen?: string
  choose: (tool?: ToolRow) => void
  label?: string
}) {
  const [query, search] = useState('')
  const current = tools.find((x) => x.name === chosen)
  if (current)
    return (
      <section className="feedPart" data-part="tool">
        <h3>{label}</h3>
        <div className="chosenTool">
          <b className="clip" title={current.name}>
            {toolTitle(current)}
          </b>
          <small className="clip grow">{current.help}</small>
          <button type="button" className="quietButton" data-id="otherTool" onClick={() => choose()}>
            {tr('changeThis')}
          </button>
        </div>
      </section>
    )
  const words = query.trim().toLowerCase().split(/\s+/)
  const shown = tools.filter((x) => {
    const all = [x.name, x.title, x.help].join(' ').toLowerCase()
    return words.every((word) => all.includes(word))
  })
  return (
    <section className="feedPart" data-part="tool">
      <h3>{label}</h3>
      {tools.length > 6 && (
        <div className="toolSearch">
          <Search />
          <input
            type="search"
            aria-label={tr('feedFindTool')}
            placeholder={tr('feedFindTool')}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </div>
      )}
      <div className="toolList" role="group" aria-label={label}>
        {shown.map((x) => (
          <button
            type="button"
            key={x.name}
            data-tool={x.name}
            data-mark={x.mark}
            title={x.name}
            disabled={x.mark === 'writes'}
            onClick={() => choose(x)}
          >
            <b className="clip">{toolTitle(x)}</b>
            <small className="clip grow">{x.mark === 'writes' ? tr('feedWrites') : x.help}</small>
            {x.mark !== 'writes' && (
              <small className="toolMark">{tr(x.mark === 'reads' ? 'feedReads' : 'feedUnmarked')}</small>
            )}
          </button>
        ))}
        {!shown.length && <p className="quiet">{tr('feedNoTools')}</p>}
      </div>
    </section>
  )
}
const wordNames = { today: 'feedToday', now: 'feedNow', last: 'feedLast', ago: 'feedAgo' }
const formNames = { day: 'feedAsDay', iso: 'feedAsTime', seconds: 'feedAsNumber' }
export const slotName = ({ $slot, form, days }: Slot) =>
  tr(wordNames[$slot]).replace('{n}', String(days ?? 1)) + ' · ' + tr(formNames[form])
/** The way most tools of this kind write a moment, going by the name of the field. */
function usualForm({ name, help, kind }: Question): Slot['form'] {
  const words = (name + ' ' + help).toLowerCase()
  if (kind === 'number' || /unix|epoch|seconds|oldest|latest|(?:^|_)ts\b/.test(words)) return 'seconds'
  return /iso|rfc|date-?time|timestamp|time_?m(?:in|ax)/.test(words) ? 'iso' : 'day'
}
export const argText = (value: unknown): string => {
  const word = slot.safeParse(value)
  if (word.success) return slotName(word.data)
  if (typeof value === 'object' && value !== null && '$item' in value && Array.isArray(value.$item))
    return tr('feedFromItem').replace('{name}', value.$item.join(' › '))
  return typeof value === 'string' ? value : JSON.stringify(value)
}
/** Whether every question that has to be answered is. */
export const answered = (asks: Question[], args: Args) =>
  asks.every(
    (x) => !x.required || x.preset !== undefined || (args[x.name] !== undefined && args[x.name] !== '')
  )

/** One field for each thing the tool asks for. A moment that moves along comes from the small menu. */
export function ArgFields({
  asks,
  args,
  change,
  item
}: {
  asks: Question[]
  args: Args
  change: (args: Args) => void
  /** One of the list, whose values can be handed on. */
  item?: unknown
}) {
  const [all, showAll] = useState(false)
  const set = (name: string, value: unknown) => {
    const { [name]: _, ...rest } = args
    change(value === undefined ? rest : { ...rest, [name]: value })
  }
  const inUse = (x: Question) => x.required || args[x.name] !== undefined
  const shown = all || asks.length <= 5 ? asks : asks.filter(inUse)
  const menu = (e: React.MouseEvent, x: Question) => {
    const now = slot.safeParse(args[x.name])
    const form = now.success ? now.data.form : usualForm(x)
    const word = ($slot: Slot['$slot'], days?: number) => ({
      label: tr(wordNames[$slot]).replace('{n}', String(days)),
      id: 'slot-' + $slot + (days ?? ''),
      checked: (now.success && now.data.$slot === $slot && now.data.days === days) || undefined,
      run: () => set(x.name, { $slot, form, ...(days && { days }) })
    })
    const places = item === undefined ? [] : leaves(item).slice(0, 12)
    openMenu(e, [
      ...places.map(({ where, value }) => ({
        label: where.join(' › '),
        id: 'item-' + where.join('.'),
        hint: String(value).slice(0, 24),
        run: () => set(x.name, { $item: where })
      })),
      places.length > 0 && '-',
      word('today'),
      word('now'),
      word('last'),
      ...[1, 3, 7, 30].map((days) => word('ago', days)),
      ...(now.success
        ? [
            '-' as const,
            ...(['day', 'iso', 'seconds'] as const).map((way) => ({
              label: tr(formNames[way]),
              id: 'form-' + way,
              checked: form === way || undefined,
              run: () => set(x.name, { ...now.data, form: way })
            }))
          ]
        : [])
    ])
  }
  return (
    <section className="feedPart" data-part="args">
      <h3>{tr('feedArgs')}</h3>
      {!asks.length && <p className="quiet">{tr('feedNoArgs')}</p>}
      <div className="argFields">
        {shown.map((x) => {
          const value = args[x.name]
          const special =
            typeof value === 'object' && value !== null && ('$slot' in value || '$item' in value)
          return (
            <div key={x.name} className="argField" data-arg={x.name}>
              <label className="field">
                <span>
                  {x.name}
                  {x.required && <em title={tr('required')}>*</em>}
                </span>
                {special ? (
                  <output className="slotChip">
                    <Clock />
                    <span className="clip">{argText(value)}</span>
                  </output>
                ) : (
                  <Plain ask={x} value={value} set={(next) => set(x.name, next)} />
                )}
              </label>
              {special ? (
                <button
                  type="button"
                  className="iconButton"
                  title={tr('feedOwnValue')}
                  onClick={() => set(x.name, undefined)}
                >
                  <X />
                </button>
              ) : null}
              {['text', 'number', 'other'].includes(x.kind) && (
                <button
                  type="button"
                  className="iconButton"
                  data-id="slotMenu"
                  title={tr(item === undefined ? 'feedSlots' : 'feedSlotsItem')}
                  aria-haspopup="menu"
                  onClick={(e) => menu(e, x)}
                >
                  {special ? <ChevronDown /> : <Clock />}
                </button>
              )}
              {x.help && <small>{x.help}</small>}
            </div>
          )
        })}
      </div>
      {shown.length < asks.length && (
        <button type="button" className="quietButton unfoldLine" onClick={() => showAll(true)}>
          {tr('feedMoreArgs').replace('{n}', String(asks.length - shown.length))}
        </button>
      )}
    </section>
  )
}
/** Text stays text. Only where the tool asks for something else is it read as that. */
function Plain({ ask: x, value, set }: { ask: Question; value: unknown; set: (value: unknown) => void }) {
  const [typed, type] = useState(() =>
    value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value)
  )
  const hint = x.preset === undefined || x.preset === null ? '' : String(x.preset)
  if (x.kind === 'choice' || x.kind === 'switch')
    return (
      <select
        name={x.name}
        value={value === undefined ? '' : String(value)}
        onChange={(e) =>
          set(
            e.target.value === ''
              ? undefined
              : x.kind === 'switch'
                ? e.target.value === 'true'
                : e.target.value
          )
        }
      >
        <option value="">{hint || '—'}</option>
        {(x.kind === 'switch' ? ['true', 'false'] : x.choices).map((y) => (
          <option key={y} value={y}>
            {x.kind === 'switch' ? tr(y === 'true' ? 'feedOn' : 'feedOff') : y}
          </option>
        ))}
      </select>
    )
  return (
    <input
      name={x.name}
      inputMode={x.kind === 'number' ? 'decimal' : undefined}
      spellCheck={false}
      placeholder={hint}
      value={typed}
      onChange={(e) => {
        const text = e.target.value
        type(text)
        set(text === '' ? undefined : x.kind === 'text' ? text : read(text))
      }}
    />
  )
}
function read(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text // Half written, or simply a word.
  }
}
/** A tool that does not say that it only reads. The person decides with its name and everything it gets in view. */
export const Unmarked = ({ tool }: { tool: string }) => (
  <p className="notice" data-id="unmarkedTool">
    <CircleAlert />
    <span>{tr('feedUnmarkedHelp').replace('{name}', () => tool)}</span>
  </p>
)
