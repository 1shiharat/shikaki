import { ChevronDown, ListChecks, SlidersHorizontal, X } from 'lucide-react'
import type { Run, Snapshot, Thread, Trait } from '../../shared/model'
import { sortModes } from '../../shared/modes'
import { tr } from '../i18n'
import { openMenu } from '../shell/menu'

type Props = { snapshot: Snapshot; thread: Thread; run: Run }
/** What the app has words for. Everything else is called what the agent calls it. */
const names: Record<string, string> = { mode: 'traitMode', style: 'traitStyle', agent: 'traitAgent' }
const words: Record<string, [label: string, help: string]> = {
  Proactive: ['styleProactive', 'styleProactiveHelp'],
  Concise: ['styleConcise', 'styleConciseHelp'],
  Explanatory: ['styleExplanatory', 'styleExplanatoryHelp'],
  Learning: ['styleLearning', 'styleLearningHelp']
}
const nameOf = (trait: Trait) => (names[trait.id] ? tr(names[trait.id]) : trait.name || trait.id)
function look(trait: Trait, value: string) {
  const known = trait.id === 'style' ? words[value] : undefined
  const option = trait.options.find((x) => x.value === value)
  return known
    ? { label: tr(known[0]), help: tr(known[1]) }
    : { label: option?.name || value, help: option?.help }
}
/** How the agent answers and who answers, next to the model. */
export function TraitRows({ snapshot, thread, run }: Props) {
  const { traits, chosen, access } = snapshot
  const rows = traits.filter((x) => x.id !== 'mode' && (x.id !== 'agent' || access !== 'read'))
  if (!rows.length) return null
  return (
    <div className="pickTraits">
      {rows.map((trait) => {
        const value = trait.options.some((x) => x.value === chosen[trait.id]) ? chosen[trait.id] : ''
        const { help } = look(trait, value)
        const standard =
          trait.standard && trait.standard !== 'default' ? look(trait, trait.standard).label : ''
        return (
          <label key={trait.id}>
            <span>{nameOf(trait)}</span>
            <select
              data-trait={trait.id}
              value={value}
              title={help}
              onChange={(e) => void run('trait', { sid: thread.id, id: trait.id, value: e.target.value })}
            >
              <option value="">{tr('standard') + (standard && ' · ' + standard)}</option>
              {trait.options
                .filter((x) => x.value !== trait.standard)
                .map((x) => (
                  <option key={x.value} value={x.value}>
                    {look(trait, x.value).label}
                  </option>
                ))}
            </select>
            {help && <small>{help}</small>}
            {trait.id === 'agent' && snapshot.messages.length > 0 && <small>{tr('traitAgentLater')}</small>}
          </label>
        )
      })}
    </div>
  )
}
/** The mode an agent works in. Planning first is a switch, other agents bring a list of their own. */
export function ModeChip({ snapshot, thread, run }: Props) {
  const { chosen, access } = snapshot
  const trait = snapshot.traits.find((x) => x.id === 'mode')
  const choose = (value: string) => void run('trait', { sid: thread.id, id: 'mode', value })
  const { plan, rest } = sortModes(trait?.options ?? [])
  if (access === 'read') return null
  // What it asks about is decided next to this, where the person allows things, and nowhere else.
  if (chosen.mode === 'plan' && (plan || ['claude', 'codex'].includes(thread.provider)))
    return (
      <button
        className="accessChip modeChip"
        data-id="planOff"
        title={tr('planFirstHelp') + ' ' + tr('planOff')}
        onClick={() => choose('')}
      >
        <ListChecks />
        <span>{tr('planFirst')}</span>
        <X />
      </button>
    )
  if (!trait || rest.length < 2) return null
  const usual = rest.some((x) => x.value === trait.standard) ? trait.standard! : rest[0].value
  const now = rest.some((x) => x.value === chosen.mode) ? chosen.mode : usual
  return (
    <button
      className="accessChip"
      data-id="mode"
      title={tr('traitModeHelp')}
      aria-haspopup="menu"
      onClick={(e) =>
        openMenu(
          e,
          rest.map((x) => ({
            id: 'mode-' + x.value,
            label: x.name || x.value,
            detail: x.help,
            checked: x.value === now,
            run: () => choose(x.value === usual ? '' : x.value)
          }))
        )
      }
    >
      <SlidersHorizontal />
      <span className="clip">{look(trait, now).label || tr('traitMode')}</span>
      <ChevronDown />
    </button>
  )
}
