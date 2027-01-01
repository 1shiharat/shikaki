import { useEffect, useState } from 'react'
import { Check, GraduationCap, Plus, Search, X } from 'lucide-react'
import { skillLimits, type Skill } from '../../core/bots/skill'
import type { Bot } from '../../shared/bots'
import type { Run } from '../../shared/model'
import { providerName, tr } from '../i18n'
import { Card } from '../knowledge/place'
import { Modal } from '../shell/modal'

const many = 8
/** The skills a bot shall use where they fit. */
export function BotSkills({ bot, run }: { bot: Bot; run: Run }) {
  const [list, setList] = useState<Skill[]>()
  const [picking, pick] = useState(false)
  const change = (skills: string[]) => run('bots', { command: { do: 'change', id: bot.id, skills } })
  // What there is depends on the folder and on the AI, and may be another list after a conversation.
  const talked = bot.chats.reduce((sum, x) => sum + x.updated, 0)
  useEffect(() => {
    let live = true
    void run('bots', { command: { do: 'skills', id: bot.id } }).then((x) => live && setList(x?.skills ?? []))
    return () => {
      live = false
    }
  }, [bot.id, bot.provider, bot.project, talked])
  const known = new Map(list?.map((x) => [x.name, x]))
  return (
    <Card
      id="botSkills"
      title={tr('botSkills')}
      help={tr('botSkillsHelp')}
      icon={<GraduationCap />}
      count={bot.skills.length}
    >
      {bot.skills.length > 0 && (
        <ul className="skillChips">
          {bot.skills.map((x) => (
            <li key={x} data-gone={!!list && !known.has(x)} title={known.get(x)?.help || undefined}>
              <span className="clip">{x}</span>
              {list && !known.has(x) && <small>{tr('skillGone')}</small>}
              <button
                className="iconButton"
                title={tr('dropMark')}
                onClick={() => void change(bot.skills.filter((y) => y !== x))}
              >
                <X />
              </button>
            </li>
          ))}
        </ul>
      )}
      <button className="addRow" data-id="pickSkills" onClick={() => pick(true)}>
        <Plus />
        {tr('skillsPick')}
      </button>
      {picking && (
        <SkillPicker
          {...{ bot, list }}
          close={() => pick(false)}
          save={async (names) => !!(await change(names))}
        />
      )}
    </Card>
  )
}
function SkillPicker({
  bot,
  list,
  save,
  close
}: {
  bot: Bot
  list?: Skill[]
  save: (names: string[]) => Promise<boolean>
  close: () => void
}) {
  const [names, setNames] = useState(bot.skills)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const words = query.trim().toLowerCase()
  // Those chosen when it opened stand first. A line that jumps while one presses would be missed.
  const first = (x: Skill) => +!bot.skills.includes(x.name)
  const shown = (list ?? [])
    .filter((x) => !words || (x.name + '\n' + x.help).toLowerCase().includes(words))
    .sort((a, b) => first(a) - first(b))
  async function done() {
    setBusy(true)
    if (await save(names)) close()
    else setBusy(false)
  }
  return (
    <Modal title={tr('skillsPick')} close={close} busy={busy} wide id="skillPicker">
      <form
        className="dialogForm skillPicker"
        onSubmit={(e) => {
          e.preventDefault()
          void done()
        }}
      >
        {(list?.length ?? 0) >= many && (
          <label className="findBox">
            <Search />
            <input
              autoFocus
              type="search"
              data-id="skillsFind"
              placeholder={tr('skillsFind')}
              aria-label={tr('skillsFind')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                // Enter looks for something here, and does not close what one is choosing in.
                if (e.key === 'Enter' && !(e.metaKey || e.ctrlKey)) e.preventDefault()
              }}
            />
          </label>
        )}
        {list && !list.length ? (
          <p className="skillsNone">{tr('skillsNone')}</p>
        ) : (
          <div className="roomPick" role="group" aria-label={tr('botSkills')}>
            {shown.map((x) => {
              const on = names.includes(x.name)
              return (
                <button
                  type="button"
                  key={x.name}
                  data-skill={x.name}
                  aria-pressed={on}
                  title={x.help || undefined}
                  disabled={!on && names.length >= skillLimits.chosen}
                  onClick={() => setNames(on ? names.filter((y) => y !== x.name) : [...names, x.name])}
                >
                  <span className="grow">
                    <b className="clip">{x.name}</b>
                    {x.help && <small className="clip">{x.help}</small>}
                  </span>
                  <small className="skillFrom">
                    {x.from === 'library' ? tr('skillLibrary') : providerName(bot.provider)}
                  </small>
                  <i className="roomTick">{on && <Check />}</i>
                </button>
              )
            })}
            {list && !shown.length && <p className="skillsNone">{tr('empty')}</p>}
          </div>
        )}
        <div className="modalFoot">
          <small className="grow tabular">
            {names.length} / {skillLimits.chosen}
          </small>
          <button type="button" disabled={busy} onClick={close}>
            {tr('cancelChoice')}
          </button>
          <button type="submit" className="primary" data-id="saveSkills" disabled={busy || !list?.length}>
            {tr('save')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
