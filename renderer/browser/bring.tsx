import { useEffect, useState } from 'react'
import { Check, FileText, Globe, KeyRound, Laptop, Search, Trash2, TriangleAlert } from 'lucide-react'
import { belongings, type Belonging, type Brought, type FoundBrowser } from '../../shared/browser'
import { locale, tr } from '../i18n'
import { Modal } from '../shell/modal'
import { SiteIcon } from './kept'

let show: ((open: boolean) => void) | undefined
/** Brings bookmarks and more from another browser. Nothing is looked for before the person asks. */
export const openBring = () => show?.(true)
export function BringHost() {
  const [open, set] = useState(false)
  useEffect(() => {
    show = set
    return () => {
      show = undefined
    }
  }, [])
  return open && <Bring close={() => set(false)} />
}
const names: Record<Belonging, string> = {
  marks: 'bookmarks',
  past: 'browserPast',
  logins: 'logins',
  signIns: 'signIns'
}
const helps: Record<Belonging, string> = {
  marks: 'bringMarksHelp',
  past: 'bringPastHelp',
  logins: 'bringLoginsHelp',
  signIns: 'bringSignInsHelp'
}
/** These are locked by the other browser, and the system asks before it gives the key. */
const locked = (x: Belonging) => x === 'logins' || x === 'signIns'
const reasons: Record<string, string> = {
  empty: 'bringEmpty',
  Refused: 'bringRefused',
  NoKey: 'bringNoKey',
  Unreadable: 'bringUnreadable',
  NoStore: 'loginsNoKey',
  Locked: 'loginsLocked'
}
const count = new Intl.NumberFormat(locale)

function Bring({ close }: { close: () => void }) {
  const { call } = window.shikaki
  const [found, setFound] = useState<FoundBrowser[]>()
  const [from, setFrom] = useState('')
  const [what, setWhat] = useState<Belonging[]>(['marks', 'past'])
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Brought>()
  const [failed, setFailed] = useState(false)
  // What was read is not kept waiting once nobody can choose any more.
  const waiting = !!result?.sites?.length
  useEffect(
    () => () => {
      if (waiting) void call('bringSignIns', { sites: [] }).catch(() => undefined)
    },
    [waiting]
  )
  async function work<T>(job: () => Promise<T>) {
    setBusy(true)
    setFailed(false)
    try {
      return await job()
    } catch {
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  const look = async () => {
    const list = await work(() => call('findBrowsers'))
    if (!list) return
    setFound(list)
    setFrom(list[0]?.id ?? '')
  }
  const file = async () => {
    const done = await work(() => call('bringFile'))
    if (done) setResult(done)
  }
  const bin = async () => {
    const gone = await work(async () => {
      await call('trashBrought')
      return true
    })
    if (gone) setResult((old) => old && { ...old, open: false })
  }
  const opens = !!found?.find((x) => x.id === from)?.opens
  const wanted = what.filter((x) => opens || !locked(x))
  const take = async () => {
    const done = await work(() => call('bring', { from, what: wanted }))
    if (done) setResult(done)
  }
  const parts = result ? belongings.filter((x) => x in result || result.failed?.[x]) : []
  return (
    <Modal title={tr('bringTitle')} close={close} busy={busy} id="bring">
      {result?.sites?.length ? (
        <ChooseSites
          sites={result.sites}
          busy={busy}
          choose={async (sites) => {
            const count = await work(() => call('bringSignIns', { sites }))
            if (count !== undefined) setResult({ ...result, sites: undefined, signIns: count })
          }}
        />
      ) : result ? (
        <div className="bringDone">
          <ul>
            {parts.map((x) => (
              <li key={x} data-failed={!!result.failed?.[x]}>
                {result.failed?.[x] ? <TriangleAlert /> : <Check />}
                <b>{tr(names[x])}</b>
                <span className="tabular">
                  {result.failed?.[x]
                    ? reasons[result.failed[x]]
                      ? tr(reasons[result.failed[x]])
                      : tr('bringFailed') + ' ' + result.failed[x]
                    : result[x]
                      ? tr(x === 'signIns' ? 'bringSites' : 'bringCount').replace('{n}', () =>
                          count.format(result[x]!)
                        )
                      : tr('bringNoNew')}
                </span>
              </li>
            ))}
          </ul>
          {result.full && <p className="warnText">{tr(result.logins ? 'loginsFull' : 'marksFull')}</p>}
          {!!result.left && <p>{tr('bringLeft').replace('{n}', () => count.format(result.left!))}</p>}
          {!!result.shut && <p>{tr('bringShut').replace('{n}', () => count.format(result.shut!))}</p>}
          {!!result.signIns && <p>{tr('bringSignInsNote')}</p>}
          {result.open && (
            <div className="bringOpenFile">
              <TriangleAlert />
              <p>{tr('bringOpenFile')}</p>
              <button data-id="trashBrought" disabled={busy} onClick={() => void bin()}>
                <Trash2 />
                {tr('bringTrash')}
              </button>
            </div>
          )}
          <footer>
            <button onClick={() => setResult(undefined)}>{tr('back')}</button>
            <button className="primary" autoFocus onClick={close}>
              {tr('done')}
            </button>
          </footer>
        </div>
      ) : !found ? (
        <div className="bringWays">
          <button data-id="findBrowsers" disabled={busy} onClick={() => void look()}>
            <Laptop />
            <b>{tr('bringHere')}</b>
            <span>{tr('bringHereHelp')}</span>
          </button>
          <button data-id="bringFile" disabled={busy} onClick={() => void file()}>
            <FileText />
            <b>{tr('bringFrom')}</b>
            <span>{tr('bringFromHelp')}</span>
          </button>
          {failed && <p className="warnText">{tr('failed')}</p>}
        </div>
      ) : !found.length ? (
        <div className="paneEmpty">
          <Globe />
          <b>{tr('noBrowsers')}</b>
          <p>{tr('noBrowsersHelp')}</p>
          <button onClick={() => void file()}>
            <FileText />
            {tr('bringFrom')}
          </button>
        </div>
      ) : (
        <form
          className="bringForm"
          onSubmit={(e) => {
            e.preventDefault()
            void take()
          }}
        >
          <fieldset>
            <legend>{tr('bringWhose')}</legend>
            {found.map((x) => (
              <label key={x.id}>
                <input type="radio" name="from" checked={from === x.id} onChange={() => setFrom(x.id)} />
                <b>{x.browser}</b>
                <span className="clip">{x.name}</span>
              </label>
            ))}
          </fieldset>
          <fieldset>
            <legend>{tr('bringWhat')}</legend>
            {belongings.map((x) => (
              <label key={x} data-off={!opens && locked(x)}>
                <input
                  type="checkbox"
                  data-what={x}
                  disabled={!opens && locked(x)}
                  checked={wanted.includes(x)}
                  onChange={(e) =>
                    setWhat((old) => (e.target.checked ? [...old, x] : old.filter((y) => y !== x)))
                  }
                />
                <b>{tr(names[x])}</b>
                <span>{tr(helps[x])}</span>
              </label>
            ))}
          </fieldset>
          {wanted.some(locked) ? (
            <div className="bringKey">
              <KeyRound />
              <p>{tr(busy ? 'bringKeyWait' : 'bringKey')}</p>
            </div>
          ) : (
            <p>{tr(opens ? 'bringOnce' : 'bringElsewhere')}</p>
          )}
          {failed && <p className="warnText">{tr('failed')}</p>}
          <footer>
            <button type="button" disabled={busy} onClick={() => setFound(undefined)}>
              {tr('back')}
            </button>
            <button className="primary" data-id="bringNow" disabled={busy || !wanted.length}>
              {busy && <i className="spinner" />}
              {tr('bringNow')}
            </button>
          </footer>
        </form>
      )}
    </Modal>
  )
}
/** A sign-in is worth as much as its password, so each site is chosen by hand. */
function ChooseSites({
  sites,
  busy,
  choose
}: {
  sites: string[]
  busy: boolean
  choose: (sites: string[]) => Promise<void>
}) {
  const [chosen, setChosen] = useState<string[]>([])
  const [words, setWords] = useState('')
  const list = sites.filter((x) => x.includes(words.trim().toLowerCase()))
  return (
    <form
      className="bringForm"
      onSubmit={(e) => {
        e.preventDefault()
        void choose(chosen)
      }}
    >
      <p>{tr('bringWhich')}</p>
      <label className="shelfSearch">
        <Search />
        <input
          type="search"
          aria-label={tr('bringSiteSearch')}
          placeholder={tr('bringSiteSearch')}
          value={words}
          onChange={(e) => setWords(e.target.value)}
        />
      </label>
      <fieldset className="bringSites">
        {list.slice(0, 200).map((site) => (
          <label key={site}>
            <input
              type="checkbox"
              data-site={site}
              checked={chosen.includes(site)}
              onChange={(e) =>
                setChosen((old) => (e.target.checked ? [...old, site] : old.filter((x) => x !== site)))
              }
            />
            <SiteIcon url={'https://' + site + '/'} />
            <b className="clip">{site}</b>
          </label>
        ))}
        {!list.length && <p>{tr('loginsNone')}</p>}
      </fieldset>
      <footer>
        <button type="button" disabled={busy} onClick={() => void choose([])}>
          {tr('bringNoSites')}
        </button>
        <button className="primary" data-id="bringSites" disabled={busy || !chosen.length}>
          {busy && <i className="spinner" />}
          {tr('bringTheseSites').replace('{n}', () => count.format(chosen.length))}
        </button>
      </footer>
    </form>
  )
}
