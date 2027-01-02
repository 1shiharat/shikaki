import { useState } from 'react'
import { Folder, FolderSymlink, GitBranch, MonitorDown, RefreshCw, TriangleAlert, Undo2 } from 'lucide-react'
import type { Run } from '../../shared/model'
import type {
  Agreed,
  KeptCopy,
  LeftOut,
  Occupied,
  PlaceState,
  Question,
  SkillReply,
  SpotName
} from '../../shared/skills'
import { fmt, tr } from '../i18n'
import { Counted } from '../git/counted'
import { useInitialLoad } from '../shell/initialLoad'
import { verify } from '../shell/controls'
import { Modal } from '../shell/modal'
import { ProviderMark } from '../shell/providerMark'
import { toast } from '../shell/toast'
import { LeftOutList, RunList } from './parts'

/** Programs are called by their names in every language. */
export const spotNames: Record<SpotName, string> = {
  claude: 'Claude Code',
  agents: 'Codex',
  antigravity: 'Antigravity'
}
const marks: Record<SpotName, string> = { claude: 'claude', agents: 'codex', antigravity: 'antigravity' }
const words: Record<PlaceState['state'], { text: string; tone?: string }> = {
  none: { text: 'placeNone' },
  latest: { text: 'placeLatest', tone: 'done' },
  behind: { text: 'placeBehind', tone: 'open' },
  changed: { text: 'placeChanged', tone: 'review' },
  both: { text: 'placeBoth', tone: 'review' },
  foreign: { text: 'placeForeign', tone: 'review' },
  same: { text: 'placeSame', tone: 'open' },
  taken: { text: 'placeTaken', tone: 'review' },
  link: { text: 'placeLink', tone: 'review' },
  missing: { text: 'placeMissing', tone: 'review' }
}

const platform = navigator.platform
/** Every system calls the program that shows folders by its own name. */
const reveal = platform.startsWith('Mac')
  ? 'revealMac'
  : platform.startsWith('Win')
    ? 'revealWindows'
    : 'revealOther'
const over: Record<Agreed, string> = {
  changed: 'placeOverChanged',
  folder: 'placeOverOther',
  link: 'placeOverLink',
  same: 'placeOverSame',
  files: 'placeOverFiles',
  taken: 'placeOverTaken'
}
/** What the person said yes to on the way to putting it there. */
type Going = { place: PlaceState; agreed: Agreed[]; beside?: boolean; trust?: string }
const Names = ({ list }: { list: string[] }) => (
  <span title={list.join('\n')}>
    {list.slice(0, 3).join(', ')}
    {list.length > 3 && ' …'}
  </span>
)

/** Where else on this computer the skill can be used, and how what lies there compares to it. */
export function SkillPlaces({
  id,
  version,
  run,
  edited,
  took
}: {
  id: string
  version: number
  run: Run
  /** Something is not saved yet, so it is not what would be put there. */
  edited: boolean
  /** Changes made there came back into the skill, or have to be decided. */
  took: (spot: SpotName, reply: SkillReply) => void
}) {
  const { data, setData, placeholder } = useInitialLoad<{ places: PlaceState[]; copies: KeptCopy[] }>(
    () =>
      run('skills', { do: 'places', id }).then(
        (x) => x?.places && { places: x.places, copies: x.copies ?? [] }
      ),
    id + ':' + version
  )
  const [busy, wait] = useState<string>()
  const [ask, question] = useState<Going & Question>()
  const [taken, occupied] = useState<Going & { by: Occupied }>()
  const [left, setLeft] = useState<LeftOut[]>()
  const act = async (key: string, work: () => Promise<SkillReply | undefined>) => {
    wait(key)
    const reply = await work()
    wait(undefined)
    setData((old) => old && { places: reply?.places ?? old.places, copies: reply?.copies ?? old.copies })
    return reply
  }
  /** Every step that could take something away from the person is asked about, with the name of it. */
  async function put(going: Going) {
    const { place, ...rest } = going
    const { spot } = place
    const reply = await act(spot, () => run('skills', { do: 'place', id, spot, ...rest }))
    if (!reply) return
    question(reply.ask && { ...going, ...reply.ask })
    occupied(reply.occupied && { ...going, by: reply.occupied })
    if (reply.ask || reply.occupied) return
    toast(tr('placeDone').replace('{app}', spotNames[spot]) + (reply.kept ? ' ' + tr('placeKept') : ''), {
      kind: 'done'
    })
  }
  async function takeOut(place: PlaceState, sure = false): Promise<void> {
    const { spot } = place
    const reply = await act(spot, () => run('skills', { do: 'unplace', id, spot, sure }))
    if (reply?.occupied) {
      const text = tr('placeOutChanged')
        .replace('{name}', () => place.name ?? '')
        .replace('{app}', spotNames[spot])
      if (await verify(text, true, tr('placeOut'), tr('cancelChoice'), true)) await takeOut(place, true)
    } else if (reply)
      toast(tr(reply.rest ? 'placeGoneRest' : 'placeGone').replace('{app}', spotNames[spot]), {
        kind: 'done'
      })
  }
  const bring = async ({ spot }: PlaceState) => {
    const reply = await act(spot, () => run('skills', { do: 'bringBack', id, spot }))
    if (!reply) return
    setLeft(reply.left?.length ? reply.left : undefined)
    took(spot, reply)
  }
  const copy = async (x: KeptCopy, what: 'putBack' | 'throwAway') => {
    const reply = await act(x.id, () => run('skills', { do: what, copy: x.id }))
    if (reply && what === 'putBack') toast(tr('placeCopyBack'), { kind: 'done' })
  }
  if (!data) return placeholder
  return (
    <div className="skillPlaces">
      <p>{tr('placesHelp')}</p>
      {edited && (
        <p className="notice">
          <TriangleAlert />
          <span>{tr('placeSaved')}</span>
        </p>
      )}
      {left && <LeftOutList list={left} close={() => setLeft(undefined)} />}
      <ul className="groupBody">
        {data.places.map((x) => {
          const { text, tone } = words[x.state]
          const working = busy === x.spot
          const changed = x.state === 'changed' || x.state === 'both'
          return (
            <li key={x.spot} className="setting" data-spot={x.spot} data-place={x.state}>
              <span className="settingIcon">
                <ProviderMark name={marks[x.spot]} />
              </span>
              <span className="settingText">
                <b>
                  {spotNames[x.spot]}{' '}
                  <span className="stateTag" data-state={tone}>
                    {tr(text)
                      .replace('{n}', String(x.version ?? ''))
                      .replace('{name}', () => x.by ?? '')}
                  </span>
                </b>
                <small>
                  <code>{x.folder + (x.name ? (x.folder.includes('\\') ? '\\' : '/') + x.name : '')}</code>
                </small>
                {!x.known && <small>{tr('placeUnknown')}</small>}
                {!!x.changes?.length && (
                  <small>
                    <Counted name="placeChangedFiles" n={x.changes.length} /> <Names list={x.changes} />
                  </small>
                )}
                {!!x.extra?.length && (
                  <small>
                    <Counted name="placeExtraFiles" n={x.extra.length} /> <Names list={x.extra} />
                  </small>
                )}
              </span>
              <span className="settingControl">
                {working && <i className="spinner" />}
                {(changed || !!x.extra?.length) && (
                  <button
                    data-id="placeBring"
                    disabled={!!busy || edited}
                    title={tr(edited ? 'skillSaveFirst' : 'placeBringHelp')}
                    onClick={() => void bring(x)}
                  >
                    {tr(changed ? 'placeBring' : 'placeBringExtra')}
                  </button>
                )}
                {x.version !== undefined && (
                  <button data-id="placeOut" disabled={!!busy} onClick={() => void takeOut(x)}>
                    {tr('placeOut')}
                  </button>
                )}
                {x.state !== 'latest' && (
                  <button
                    data-id="placeIn"
                    className={['none', 'behind', 'missing'].includes(x.state) ? 'primary' : ''}
                    disabled={!!busy}
                    onClick={() => void put({ place: x, agreed: [] })}
                  >
                    {x.state === 'behind' ? (
                      <RefreshCw />
                    ) : x.state === 'link' ? (
                      <FolderSymlink />
                    ) : (
                      <MonitorDown />
                    )}
                    {tr(
                      x.state === 'behind'
                        ? 'placeUpdate'
                        : changed
                          ? 'placeBack'
                          : x.state === 'missing'
                            ? 'placeAgain'
                            : x.state === 'none' || x.state === 'taken'
                              ? 'placeIn'
                              : x.state === 'same'
                                ? 'placeManage'
                                : 'placeOver'
                    )}
                  </button>
                )}
              </span>
            </li>
          )
        })}
      </ul>
      {data.copies.length > 0 && (
        <section data-id="skillCopies">
          <h3>{tr('placeCopies')}</h3>
          <p>{tr('placeCopiesHelp')}</p>
          <ul className="groupBody">
            {data.copies.map((x) => (
              <li key={x.id} className="setting" data-copy={x.id}>
                <span className="settingIcon">
                  <ProviderMark name={marks[x.spot]} />
                </span>
                <span className="settingText">
                  <b>{fmt(x.created)}</b>
                  <small>
                    <code>{x.folder}</code>
                  </small>
                  <small>
                    {x.paths.length ? (
                      <>
                        <Counted name="placeCopyFiles" n={x.paths.length} /> <Names list={x.paths} />
                      </>
                    ) : (
                      tr('placeCopyWhole')
                    )}
                  </small>
                </span>
                <span className="settingControl">
                  {busy === x.id && <i className="spinner" />}
                  <button
                    data-id="copyReveal"
                    onClick={() => void run('skills', { do: 'reveal', copy: x.id })}
                  >
                    {tr(reveal)}
                  </button>
                  <button data-id="copyTrash" disabled={!!busy} onClick={() => void copy(x, 'throwAway')}>
                    {tr('trash')}
                  </button>
                  <button data-id="copyBack" disabled={!!busy} onClick={() => void copy(x, 'putBack')}>
                    <Undo2 />
                    {tr('restore')}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {taken && (
        <OccupiedAsk
          {...taken}
          busy={!!busy}
          close={() => occupied(undefined)}
          go={(beside) =>
            void put({
              place: taken.place,
              agreed: beside ? taken.agreed : [...taken.agreed, taken.by.why],
              beside: beside || taken.beside,
              trust: taken.trust
            })
          }
        />
      )}
      {ask && (
        <Modal title={tr('skillRunsAsk')} close={() => question(undefined)} busy={!!busy} wide id="skillAsk">
          <div className="dialogForm">
            <p>{tr('placeAskHelp').replace('{app}', spotNames[ask.place.spot])}</p>
            <RunList runs={ask.runs} />
            <footer className="modalFoot">
              <span className="grow" />
              <button autoFocus onClick={() => question(undefined)}>
                {tr('cancelChoice')}
              </button>
              <button
                className="primary"
                data-id="skillTrust"
                disabled={!!busy}
                onClick={() => {
                  const { place, agreed, beside, trust } = ask
                  void put({ place, agreed, beside, trust })
                }}
              >
                {tr('placeTrust')}
              </button>
            </footer>
          </div>
        </Modal>
      )}
    </div>
  )
}
/** Something is in the way. What it is, and what becomes of it, is said before the person decides. */
function OccupiedAsk({
  place,
  by,
  busy,
  close,
  go
}: Going & { by: Occupied; busy: boolean; close: () => void; go: (beside?: boolean) => void }) {
  const said = (key: string) =>
    tr(key)
      .replace('{app}', spotNames[place.spot])
      .replace('{folder}', () => place.name ?? '')
      .replace('{name}', () => by.by ?? place.name ?? '')
  return (
    <Modal
      title={spotNames[place.spot] + ' · ' + (place.name ?? '')}
      close={close}
      busy={busy}
      id="skillOccupied"
    >
      <div className="dialogForm" data-why={by.why}>
        <p>{said(over[by.why])}</p>
        {!!by.paths?.length && (
          <ul className="occupiedPaths">
            {by.paths.map((x) => (
              <li key={x}>
                <code>{x}</code>
              </li>
            ))}
          </ul>
        )}
        {by.git && (
          <p className="notice" data-id="occupiedGit">
            <GitBranch />
            <span>{tr('placeGit')}</span>
          </p>
        )}
        <footer className="modalFoot">
          <span className="grow" />
          <button autoFocus disabled={busy} onClick={close}>
            {tr('cancelChoice')}
          </button>
          {by.beside && (
            <button className="primary" data-id="placeBeside" disabled={busy} onClick={() => go(true)}>
              <Folder />
              {tr('placeBeside').replace('{name}', () => by.beside!)}
            </button>
          )}
          <button
            className={by.beside ? '' : by.why === 'same' ? 'primary' : 'primary danger'}
            data-id="placeYes"
            disabled={busy}
            onClick={() => go()}
          >
            {tr(by.why === 'taken' ? 'placeInstead' : by.why === 'same' ? 'placeManage' : 'placeOver')}
          </button>
        </footer>
      </div>
    </Modal>
  )
}
