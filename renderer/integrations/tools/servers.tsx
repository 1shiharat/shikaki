import { useEffect, useId, useRef, useState } from 'react'
import { Globe, KeyRound, Play, ScanSearch, SquareTerminal } from 'lucide-react'
import type { LedgerRow, SeenRow } from '../../../shared/integrations/mcp'
import { tr } from '../../i18n'
import { Fold } from '../../settings/parts'
import { froms } from '../../settings/servers'
import type { Ask } from './ask'

export const kindIcon = { program: <SquareTerminal />, url: <Globe /> }
type Shown = Pick<LedgerRow, 'place' | 'keys' | 'kind' | 'settings'>
/** The names of what it is given and nobody is shown. */
const hidden = ({ keys, settings }: Pick<Shown, 'keys' | 'settings'>) =>
  keys.filter((x) => !settings.some((y) => y.name === x))
/** All that would start or be reached, in full, with its settings and the names of the keys it gets. */
export function Whole({ place, keys, settings, kind }: Shown) {
  const secret = hidden({ keys, settings })
  return (
    <div className="wholePlace">
      <small>{tr(kind === 'program' ? 'feedRuns' : 'feedReaches')}</small>
      <code>{place}</code>
      {settings.length > 0 && (
        <>
          <small>{tr('feedSettingsGiven')}</small>
          <code data-id="settingsGiven">{settings.map((x) => x.name + '=' + x.value).join('\n')}</code>
        </>
      )}
      {secret.length > 0 && (
        <small>
          {tr('feedKeysGiven')} <span className="mono">{secret.join(', ')}</span>
        </small>
      )}
    </div>
  )
}
/** What was found on this computer. Nothing of it starts before its whole line was shown and agreed to. */
export function FoundServers({
  rows,
  busy,
  bring
}: {
  rows: SeenRow[]
  busy?: boolean
  bring: (row: SeenRow) => void
}) {
  const [open, show] = useState<string>()
  const base = useId()
  const list = useRef<HTMLUListElement>(null)
  useEffect(() => {
    if (!open) return
    // Once it has unfolded, so that its button can be seen as well.
    const timer = setTimeout(
      () => list.current?.querySelector('[data-open=true]')?.scrollIntoView({ block: 'nearest' }),
      220
    )
    return () => clearTimeout(timer)
  }, [open])
  return (
    <ul className="foundServers" ref={list}>
      {rows.map((x, n) => {
        const key = x.file + '\n' + x.name
        const shown = open === key
        return (
          <li key={key} data-known={x.known} data-server={x.name}>
            <div>
              {kindIcon[x.kind]}
              <b className="clip">{x.name}</b>
              <small className="clip grow" title={x.file}>
                {froms[x.from]}
              </small>
              {x.known ? (
                <small>{tr('feedAdded')}</small>
              ) : (
                <button
                  type="button"
                  data-id="useServer"
                  data-main
                  aria-expanded={shown}
                  aria-controls={base + n}
                  disabled={busy}
                  onClick={() => show(shown ? undefined : key)}
                >
                  {tr('feedUse')}
                </button>
              )}
            </div>
            <div id={base + n}>
              <Fold open={shown}>
                <Whole {...x} />
                <div className="cardActions">
                  <small className="grow">{tr('serverTrust')}</small>
                  <button
                    type="button"
                    className="primary"
                    data-id="bringServer"
                    disabled={busy}
                    onClick={() => bring(x)}
                  >
                    {busy && <i className="spinner" />}
                    {tr('feedBring')}
                  </button>
                </div>
              </Fold>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
/** The only place for a key. It goes into the vault and comes back to nobody, least of all to an AI. */
export function KeyField({
  server,
  name = '',
  busy,
  give,
  drop
}: {
  server: LedgerRow
  name?: string
  busy?: boolean
  give: (name: string, value: string) => void
  drop: () => void
}) {
  const [called, call] = useState(
    name || hidden(server)[0] || (server.kind === 'url' ? 'Authorization' : 'API_KEY')
  )
  const [value, setValue] = useState('')
  return (
    <form
      className="serverKey"
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault()
        if (!called.trim() || !value.trim()) return
        give(called.trim(), value.trim())
        setValue('')
      }}
    >
      <small className="keyGoes">
        {tr('feedKeyGoes').replace('{name}', () => server.name)}{' '}
        <span className="mono" data-id="keyGoes">
          {server.place}
        </span>
      </small>
      <div className="keyPair">
        <label className="field">
          {tr('feedKeyName')}
          <input
            className="mono"
            name="keyName"
            value={called}
            maxLength={200}
            spellCheck={false}
            onChange={(e) => call(e.target.value)}
          />
        </label>
        <label className="field">
          {tr('feedKey')}
          <input
            type="password"
            name="keyValue"
            data-main
            autoComplete="off"
            maxLength={8000}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </label>
      </div>
      <div className="cardActions">
        <small className="grow">{tr('feedKeyHelp')}</small>
        <button type="button" data-id="dropKey" disabled={busy} onClick={drop}>
          {tr('feedTalkDrop')}
        </button>
        <button
          className="primary"
          data-id="giveKey"
          data-main
          disabled={busy || !called.trim() || !value.trim()}
        >
          {busy ? <i className="spinner" /> : <KeyRound />}
          {tr('feedGiveKey')}
        </button>
      </div>
    </form>
  )
}
/** Chooses a server of the ledger, or brings one from the settings of this computer. */
export function ServerPick({
  sid,
  ask,
  busy,
  rows,
  setRows,
  chosen,
  choose
}: {
  sid?: number
  ask: Ask
  busy: boolean
  rows?: LedgerRow[]
  setRows: (rows: LedgerRow[]) => void
  chosen?: LedgerRow
  choose: (row?: LedgerRow) => void
}) {
  const [seen, setSeen] = useState<SeenRow[]>()
  const look = async () => setSeen((await ask({ do: 'seen', sid }))?.seen)
  const bring = async ({ name, file, print }: SeenRow) => {
    const reply = await ask({ do: 'bring', sid, name, file, print })
    if (!reply?.servers) return
    setRows(reply.servers)
    setSeen(undefined)
    choose(reply.servers.find((x) => x.id === reply.server))
  }
  if (chosen)
    return (
      <section className="feedPart" data-part="server">
        <h3>{tr('feedServer')}</h3>
        <div className="chosenTool">
          {kindIcon[chosen.kind]}
          <b className="clip">{chosen.name}</b>
          <small className="clip grow" title={chosen.place}>
            {chosen.place}
          </small>
          <button type="button" className="quietButton" data-id="otherServer" onClick={() => choose()}>
            {tr('changeThis')}
          </button>
        </div>
      </section>
    )
  return (
    <section className="feedPart" data-part="server">
      <h3>{tr('feedServer')}</h3>
      {rows && rows.length > 0 && (
        <div className="toolList" role="group" aria-label={tr('feedServer')}>
          {rows.map((x) => (
            <button type="button" key={x.id} data-server={x.name} onClick={() => choose(x)}>
              {kindIcon[x.kind]}
              <b className="clip">{x.name}</b>
              <small className="clip grow">{x.place}</small>
            </button>
          ))}
        </div>
      )}
      {rows?.length === 0 && !seen && <p className="quiet">{tr('feedNoServers')}</p>}
      {seen ? (
        seen.length ? (
          <FoundServers rows={seen} busy={busy} bring={(x) => void bring(x)} />
        ) : (
          <p className="quiet">{tr('serversTakeNone')}</p>
        )
      ) : (
        <button
          type="button"
          className="quietButton unfoldLine"
          data-id="findServers"
          disabled={busy}
          onClick={() => void look()}
        >
          {busy ? <i className="spinner" /> : <ScanSearch />}
          {tr('feedFind')}
        </button>
      )}
    </section>
  )
}
/** The first start of a server, which nothing else skips. */
export function StartServer({
  server,
  busy,
  start
}: {
  server: LedgerRow
  busy: boolean
  start: () => void
}) {
  return (
    <div className="linkCard" data-card="start">
      <Whole {...server} />
      <div className="cardActions">
        <small className="grow">{tr('serverTrust')}</small>
        <button type="button" className="primary" data-id="startServer" disabled={busy} onClick={start}>
          {busy ? <i className="spinner" /> : <Play />}
          {tr('feedStart')}
        </button>
      </div>
    </div>
  )
}
