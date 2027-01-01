import { useEffect, useState } from 'react'
import { ChevronRight, RefreshCw, Search, Settings2 } from 'lucide-react'
import type { AgentCommand, Run } from '../../shared/model'
import type { ToolSource, ToolSources } from '../../shared/servers'
import { tr } from '../i18n'
import { Modal } from '../shell/modal'
import { Counted } from '../git/counted'

const states = { on: 'toolOn', wait: 'toolWait', login: 'toolLogin', failed: 'toolFailed', off: 'toolOff' }
const reasons = { read: 'toolsRead', rules: 'toolsRules', provider: 'toolsProvider' }

/** What the agent of a conversation can reach: its servers of tools, and what can be asked for with a slash. */
export function Sources({
  sid,
  run,
  commands,
  close,
  settings,
  use
}: {
  sid: number
  run: Run
  commands: AgentCommand[]
  close: () => void
  settings: () => void
  use: (command: string) => void
}) {
  const [found, setFound] = useState<ToolSources>()
  const [failed, setFailed] = useState(false)
  const [query, setQuery] = useState('')
  const load = () =>
    void run('toolSources', { sid }).then((x) => {
      if (x) setFound(x)
      setFailed(!x)
    })
  useEffect(load, [sid])
  // One that is still on its way tells nobody when it arrives.
  const moving = !!found?.live && found.sources.some((x) => x.state === 'wait')
  useEffect(() => {
    if (!moving) return
    const timer = setInterval(load, 1500)
    return () => clearInterval(timer)
  }, [moving])
  const words = query.trim().toLowerCase()
  const shown = commands.filter((x) => !words || (x.name + ' ' + x.description).toLowerCase().includes(words))
  return (
    <Modal title={tr('tools')} close={close} wide id="toolSources">
      <div className="sources">
        <section>
          <header>
            <h3>{tr('servers')}</h3>
            <button className="quietButton" data-id="serverSettings" onClick={settings}>
              <Settings2 />
              {tr('settings')}
            </button>
          </header>
          {!found && !failed && <i className="spinner" />}
          {failed && <p className="quiet">{tr('toolsUnread')}</p>}
          {found?.without && <p className="quiet">{tr(reasons[found.without])}</p>}
          {found && !found.without && !found.sources.length && <p className="quiet">{tr('toolsNone')}</p>}
          {found && !found.without && !found.live && found.sources.length > 0 && (
            <p className="quiet">{tr('toolsNext')}</p>
          )}
          <ul>
            {found?.sources.map((x) => (
              <Source
                key={x.name}
                source={x}
                live={found.live}
                again={async () => {
                  // Why it failed stands in its row, so no message has to cover the page.
                  const next = await window.shikaki
                    .call('relink', { sid, name: x.name })
                    .catch(() => undefined)
                  if (next) setFound(next)
                  else load()
                }}
              />
            ))}
          </ul>
        </section>
        <section>
          <header>
            <h3>
              {tr('toolSkills')} <em className="tabular">{commands.length || ''}</em>
            </h3>
            {commands.length > 8 && (
              <label className="sourceSearch">
                <Search />
                <input
                  type="search"
                  aria-label={tr('toolSkills')}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              </label>
            )}
          </header>
          {!shown.length && <p className="quiet">{tr(commands.length ? 'noHits' : 'toolSkillsNone')}</p>}
          <div className="sourceSkills">
            {shown.map((x) => (
              <button key={x.name} title={x.description} onClick={() => use('/' + x.name + ' ')}>
                <code>/{x.name}</code>
                <span className="clip">{x.description}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
    </Modal>
  )
}
function Source({
  source: x,
  live,
  again
}: {
  source: ToolSource
  live: boolean
  again: () => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  return (
    <li data-state={x.state}>
      <div>
        <button
          className="sourceTitle"
          aria-expanded={x.tools.length ? open : undefined}
          disabled={!x.tools.length}
          onClick={() => setOpen(!open)}
        >
          <ChevronRight />
          <i />
          <b className="clip">{x.name}</b>
          <small>
            {x.state === 'on' ? <Counted name="toolCount" n={x.tools.length} /> : tr(states[x.state])}
            {!x.own && ' · ' + tr('toolsTheirs')}
          </small>
        </button>
        {live && x.state !== 'off' && (
          <button
            className="iconButton"
            data-id="relink"
            title={tr('toolAgain') + ' · ' + x.name}
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              await again()
              setBusy(false)
            }}
          >
            <RefreshCw className={busy ? 'spin' : undefined} />
          </button>
        )}
      </div>
      {x.trouble && x.state !== 'on' && <p>{x.trouble === 'SSE' ? tr('serverOld') : x.trouble}</p>}
      {x.state === 'login' && <p>{tr('toolLoginHelp')}</p>}
      {open && (
        <ul>
          {x.tools.map((name) => (
            <li key={name}>
              <code>{name}</code>
            </li>
          ))}
        </ul>
      )}
    </li>
  )
}
