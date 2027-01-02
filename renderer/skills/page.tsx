import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Building2,
  Copy,
  CornerDownLeft,
  Download,
  Ellipsis,
  FolderOutput,
  Info,
  Play,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  TriangleAlert
} from 'lucide-react'
import { limits, skillFile, type SkillEntry } from '../../core/skills/paths'
import type { Draft } from '../../core/skills/tree'
import type { LibraryState } from '../../shared/playbooks/actions'
import type { Run, Snapshot } from '../../shared/model'
import type { SkillClash, SkillDetail, SkillReply, SpotName } from '../../shared/skills'
import { counted, tr } from '../i18n'
import type { Send } from '../playbooks/editor'
import { Publish, stateOf } from '../playbooks/item'
import { useUnsaved, verify } from '../shell/controls'
import { useInitialLoad } from '../shell/initialLoad'
import { openMenu } from '../shell/menu'
import { Modal } from '../shell/modal'
import { toast } from '../shell/toast'
import { ClashDialog, type Sides } from './clash'
import { useDraft } from './draft'
import { SkillFiles } from './files'
import { authorOf, SkillHistory } from './history'
import { OfferDialog } from './offer'
import { Origin, RunList } from './parts'
import { SkillPlaces, spotNames } from './places'

type Props = {
  run: Run
  snapshot: Snapshot
  /** The library it belongs to, for what an organization decides about it. */
  state: LibraryState
  send: Send
  /** Goes back to the list. */
  back: () => void
  /** Takes the skill into the conversation. */
  use: (skill: { ref: string; name: string }) => void
  /** Another one took its place, such as a copy of it. */
  show: (ref: string) => void
  /** Something about it changed that the list shows as well. */
  touched: () => void
}
/** One skill with everything that belongs to it, in the place of the list it was opened from. */
export function SkillPage({ refId, ...props }: Props & { refId: string }) {
  const { data, placeholder } = useInitialLoad<SkillDetail>(
    () => props.run('skills', { do: 'open', ref: refId }).then((x) => x?.detail),
    refId
  )
  return data ? (
    <Skill first={data} {...props} />
  ) : (
    <div className="sheet skillPage">
      <div>
        <button className="quietButton" data-id="skillBack" onClick={props.back}>
          <ArrowLeft />
          {tr('library')}
        </button>
      </div>
      {placeholder}
    </div>
  )
}
type Tab = 'files' | 'history' | 'places' | 'team'
type Clash = {
  from: number
  files: SkillEntry[]
  clashes: SkillClash[]
  note: string
  sides: Sides
  /** What was written here, when that is one of the sides. */
  sent?: Draft[]
  spot?: SpotName
  /** The release that is joined with the own copy. */
  base?: string
}
const entriesOf = (x: SkillDetail) => (x.versions.find((y) => y.n === x.version) ?? x.versions[0]).files

function Skill({
  first,
  run,
  snapshot,
  state,
  send,
  back,
  use,
  show,
  touched
}: Props & { first: SkillDetail }) {
  const [detail, setDetail] = useState(first)
  const [tab, setTab] = useState<Tab>(() =>
    // Whoever has to decide about a proposal wants to know what it changes.
    state.entries.some((x) => x.digest === first.ref && x.state === 'review') ? 'history' : 'files'
  )
  const [selected, select] = useState(skillFile)
  const [busy, wait] = useState(false)
  const [clash, setClash] = useState<Clash>()
  const [runs, showRuns] = useState(false)
  const [offering, offer] = useState(false)
  const draft = useDraft(entriesOf(first))
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => title.current?.focus(), [])
  const edited = draft.changes.length > 0
  useUnsaved(edited)
  const { ref, id } = detail
  const mine = detail.group === 'mine'
  const item = state.entries.find((x) =>
    mine && id
      ? state.local.includes(x.digest) && x.kind === 'skill' && x.name === detail.name
      : x.digest === ref
  )
  const badge = item && !mine ? stateOf(item, detail.enabled) : undefined
  const org = snapshot.org
  const waits = !mine && item?.state === 'review'
  const team = !mine && !!item && !!org?.rights.includes('publish')
  async function act<T>(work: () => Promise<T>) {
    wait(true)
    try {
      return await work()
    } finally {
      wait(false)
    }
  }
  /** Shows what is kept now. What was written since it was sent goes on as it is. */
  function settle(next: SkillDetail, sent?: Draft[]) {
    setDetail(next)
    draft.rebase(entriesOf(next), sent)
    touched()
  }
  /** Saves everything at once. What looks like a key, or was saved meanwhile, is asked about first. */
  async function save(
    files: Draft[],
    note: string,
    from = detail.version,
    {
      sent = files,
      ...rest
    }: { sent?: Draft[]; spot?: SpotName; base?: string; sure?: boolean; joined?: boolean } = {}
  ): Promise<boolean> {
    const long = files.find((x) => 'text' in x && x.text.length > limits.text)
    if (long) {
      toast(
        tr('skillTextLarge').replace('{name}', () => long.path),
        { kind: 'error' }
      )
      return false
    }
    const reply = await act(() =>
      run('skills', { do: 'save', ref, from, files, note, ...rest, sure: !!rest.sure })
    )
    if (reply?.secrets) {
      const where = reply.secrets
        .slice(0, 5)
        .map((x) => `${x.path}:${x.line}`)
        .concat(reply.secrets.length > 5 ? counted('skillMoreFiles', reply.secrets.length - 5) : [])
        .join('\n')
      if (
        !(await verify(
          tr('skillSecrets') + '\n' + where,
          true,
          tr('skillSaveAnyway'),
          tr('cancelChoice'),
          true
        ))
      )
        return false
      return save(files, note, from, { ...rest, sent, sure: true })
    }
    if (reply?.joined) {
      const { from: now, files: joined, clashes } = reply.joined
      if (!clashes.length) return save(joined, note, now, { ...rest, sent, joined: true })
      setClash({
        from: now,
        files: joined,
        clashes,
        note,
        sent,
        sides: { ours: tr('skillSideDraft'), theirs: 'v' + now }
      })
      return false
    }
    if (!reply?.detail) return false
    settle(reply.detail, sent)
    toast(tr('skillSaved').replace('{n}', String(reply.detail.version)), { kind: 'done' })
    return true
  }
  /** Changes made in the folder of an AI came back. Both sides changed the same place when they have to be joined. */
  function took(spot: SpotName, reply: SkillReply) {
    if (reply.joined)
      return setClash({
        from: reply.joined.from,
        files: reply.joined.files,
        clashes: reply.joined.clashes,
        note: '← ' + spot,
        sides: { ours: 'v' + reply.joined.from, theirs: spotNames[spot] },
        spot
      })
    if (!reply.detail) return
    const same = reply.detail.version === detail.version
    toast(tr(same ? 'placeNothingNew' : 'placeBrought').replace('{name}', spotNames[spot]), { kind: 'done' })
    settle(reply.detail)
  }
  /** The organization went on meanwhile. What both changed in the same place is decided by the person. */
  async function follow(skip: boolean) {
    const newer = (detail.newer ?? detail.apart)!
    const reply = await act(() => run('skills', { do: 'follow', id: id!, skip }))
    if (reply?.joined)
      return setClash({
        ...reply.joined,
        note: '⇣ v' + newer.version,
        sides: {
          ours: tr('skillSideOwn'),
          theirs: tr('skillSideTeam').replace('{n}', String(newer.version))
        }
      })
    if (!reply?.detail) return
    settle(reply.detail)
    toast(tr(skip ? 'skillPassed' : 'skillFollowed').replace('{n}', String(newer.version)), { kind: 'done' })
  }
  const restore = async (n: number) => {
    const before = detail.version
    const reply = await act(() => run('skills', { do: 'restore', id: id!, n }))
    if (!reply?.detail) return
    settle(reply.detail)
    toast(tr('skillRestored').replace('{n}', String(n)).replace('{m}', String(reply.detail.version)), {
      kind: 'done',
      action: { label: tr('undoStep'), run: () => void restoreTo(before) }
    })
  }
  const restoreTo = async (n: number) => {
    const reply = await run('skills', { do: 'restore', id: id!, n })
    if (reply?.detail) settle(reply.detail)
  }
  const exportOf = async (how: 'zip' | 'folder' | 'file', n?: number, path?: string) => {
    const reply = await run('skills', { do: 'export', ref, how, n, path })
    if (reply?.kept)
      toast(
        tr('skillExported').replace('{path}', () => reply.kept!),
        { kind: 'done' }
      )
  }
  async function toggle() {
    const on = !detail.enabled
    const ok = mine
      ? await act(() => run('skills', { do: 'enable', ref, on }))
      : await act(() => send({ action: on ? 'enable' : 'disable', hash: ref }))
    if (!ok) return
    setDetail((old) => ({ ...old, enabled: on }))
    touched()
  }
  async function copy() {
    if (edited && !(await verify(tr('discard'), true, tr('discardEdits'), tr('cancelChoice'), true))) return
    const reply = await act(() => run('skills', { do: 'copy', ref }))
    if (!reply?.detail) return
    touched()
    show(reply.detail.ref)
    toast(
      tr('skillCopied').replace('{name}', () => reply.detail!.name),
      { kind: 'done' }
    )
  }
  async function remove() {
    const text = tr(id ? 'skillDropAsk' : 'forgetHelp').replace('{name}', () => detail.name)
    if (!(await verify(text, true, tr('skillDrop'), tr('cancelChoice'), true))) return
    const ok = id
      ? await act(() => run('skills', { do: 'drop', id }))
      : await act(() => send({ action: 'forget', hash: ref }))
    if (!ok) return
    touched()
    back()
    toast(
      tr('skillDropped').replace('{name}', () => detail.name),
      {
        kind: 'done',
        ...(id && {
          action: {
            label: tr('undoStep'),
            run: () => void run('skills', { do: 'back', id }).then((x) => x && touched())
          }
        })
      }
    )
  }
  const leave = async () => {
    if (edited && !(await verify(tr('discard'), true, tr('discardEdits'), tr('cancelChoice'), true))) return
    back()
  }
  const tabs: [Tab, string][] = [
    ['files', 'files'],
    ['history', 'history'],
    ['places', 'skillHere'],
    ...(team ? ([['team', 'skillTeam']] as [Tab, string][]) : [])
  ]
  return (
    <div className="sheet skillPage" data-id="skillPage" data-ref={ref}>
      <header className="skillTop">
        <button className="quietButton" data-id="skillBack" onClick={() => void leave()}>
          <ArrowLeft />
          {tr('library')}
        </button>
        <div className="skillTitle">
          <div className="grow">
            <h1 ref={title} tabIndex={-1}>
              {detail.name}
            </h1>
            <p>{detail.description || tr('noDescription')}</p>
            <div className="row wrap skillMeta">
              <small>
                {[authorOf(detail.author), 'v' + detail.version].join(' · ')}
                {edited && ' · ' + tr('skillUnsaved')}
              </small>
              {badge && (
                <span className="stateTag" data-state={badge.state}>
                  {tr(badge.text)}
                </span>
              )}
              {detail.tags.map((x) => (
                <span className="stateTag" key={x}>
                  {x}
                </span>
              ))}
              {detail.source?.from && <Origin text={detail.source.from} />}
              {detail.runs.length > 0 && (
                <button className="quietButton" data-id="skillRuns" onClick={() => showRuns(true)}>
                  <Play />
                  {tr('skillRuns')}
                </button>
              )}
            </div>
          </div>
          <div className="pageActions">
            <button
              className="iconButton"
              title={tr('actions')}
              data-id="skillMenu"
              aria-haspopup="menu"
              onClick={(e) =>
                openMenu(e, [
                  {
                    id: 'skillCopy',
                    label: tr(mine ? 'skillDuplicate' : 'skillOwnCopy'),
                    detail: tr(mine ? 'skillDuplicateHelp' : 'skillOwnCopyHelp'),
                    icon: <Copy />,
                    run: () => void copy()
                  },
                  mine &&
                    !!id &&
                    !!org?.schema && {
                      id: 'skillOffer',
                      label: tr('skillOffer'),
                      detail: tr(edited ? 'skillSaveFirst' : 'skillOfferHelp'),
                      icon: <Building2 />,
                      disabled: edited,
                      run: () => offer(true)
                    },
                  '-',
                  {
                    id: 'skillZip',
                    label: tr('skillExportZip'),
                    icon: <Download />,
                    run: () => void exportOf('zip')
                  },
                  {
                    id: 'skillFolder',
                    label: tr('skillExportFolder'),
                    icon: <FolderOutput />,
                    run: () => void exportOf('folder')
                  },
                  '-',
                  ...(!mine && detail.usable
                    ? ([1, -1] as const).map((rating) => ({
                        label: tr(rating > 0 ? 'helped' : 'notHelped'),
                        icon: rating > 0 ? <ThumbsUp /> : <ThumbsDown />,
                        run: () =>
                          void send({ action: 'feedback', hash: ref, rating }).then(
                            (x) => x && toast(tr('thanksRating'), { kind: 'done' })
                          )
                      }))
                    : []),
                  mine && {
                    id: 'skillDrop',
                    label: tr('skillDrop'),
                    icon: <Trash2 />,
                    danger: true,
                    run: () => void remove()
                  }
                ])
              }
            >
              <Ellipsis />
            </button>
            <button
              data-id="toggleItem"
              disabled={busy || !detail.usable || (detail.enabled && item?.mode === 'required')}
              title={tr(
                !detail.usable
                  ? 'skillGone'
                  : item?.mode === 'required'
                    ? 'required'
                    : detail.enabled
                      ? 'skillOffHelp'
                      : 'skillOnHelp'
              )}
              onClick={() => void toggle()}
            >
              {tr(detail.enabled ? 'stopUsing' : 'startUsing')}
            </button>
            <button
              className="primary"
              data-id="useSkill"
              disabled={!detail.usable}
              onClick={() => use({ ref, name: detail.name })}
            >
              <CornerDownLeft />
              {tr('skillUse')}
            </button>
          </div>
        </div>
      </header>
      {!mine && !waits && (
        <p className="notice" data-kind="info">
          <Info />
          <span>{tr('skillOrgHelp')}</span>
          <button data-id="skillOwn" disabled={busy} onClick={() => void copy()}>
            {tr('skillOwnCopy')}
          </button>
        </p>
      )}
      {detail.apart && (
        <div className="notice" data-id="skillApart">
          <TriangleAlert />
          <div>
            <b>{tr('skillApart').replace('{n}', String(detail.apart.version))}</b>
            <p>{tr('skillApartHelp')}</p>
          </div>
          <button
            data-id="skillSkip"
            disabled={busy}
            title={tr('skillSkipHelp')}
            onClick={() => void follow(true)}
          >
            {tr('skillSkip')}
          </button>
          <button
            data-id="skillCompare"
            disabled={busy || edited}
            title={tr(edited ? 'skillSaveFirst' : 'skillApartHelp')}
            onClick={() => void follow(false)}
          >
            {tr('skillCompare')}
          </button>
        </div>
      )}
      {detail.newer && (
        <div className="notice" data-kind="info" data-id="skillNewer">
          <Download />
          <div>
            <b>{tr('skillNewer').replace('{n}', String(detail.newer.version))}</b>
            <p>{detail.newer.note || tr('skillNewerHelp')}</p>
          </div>
          <button
            data-id="skillSkip"
            disabled={busy}
            title={tr('skillSkipHelp')}
            onClick={() => void follow(true)}
          >
            {tr('skillSkip')}
          </button>
          <button
            className="primary"
            data-id="skillFollow"
            disabled={busy || edited}
            title={tr(edited ? 'skillSaveFirst' : 'skillNewerHelp')}
            onClick={() => void follow(false)}
          >
            {tr('skillFollow')}
          </button>
        </div>
      )}
      {waits && (
        <p className="notice" data-id="skillWaits">
          <Info />
          <span>{tr(team ? 'skillWaitsTeam' : 'skillWaits')}</span>
        </p>
      )}
      <div className="segments skillTabs" role="tablist" aria-label={detail.name}>
        {tabs.map(([x, label], i) => (
          <button
            key={x}
            role="tab"
            data-tab={x}
            aria-selected={tab === x}
            aria-pressed={tab === x}
            tabIndex={tab === x ? 0 : -1}
            onClick={() => setTab(x)}
            onKeyDown={(e) => {
              const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
              if (!by) return
              e.preventDefault()
              const next = tabs[(i + by + tabs.length) % tabs.length][0]
              setTab(next)
              e.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-tab=${next}]`)?.focus()
            }}
          >
            {tr(label)}
            {x === 'history' && <small>{detail.versions.length}</small>}
          </button>
        ))}
      </div>
      {tab === 'files' && (
        <SkillFiles
          {...{ draft, selected, select, run, busy }}
          locked={!mine}
          save={(note) => save(draft.latest(), note)}
          exportFile={(path) => void exportOf('file', undefined, path)}
        />
      )}
      {tab === 'history' && (
        <SkillHistory
          {...{ detail, edited, busy }}
          restore={id ? (n) => void restore(n) : undefined}
          exportOf={(n, how) => void exportOf(how, n)}
        />
      )}
      {tab === 'places' &&
        (id ? (
          <SkillPlaces {...{ id, run, edited }} version={detail.version} took={took} />
        ) : (
          <div className="emptyCard">
            <FolderOutput />
            <p>{tr(mine ? 'placeNeedsFolder' : 'placeNeedsCopy')}</p>
            <button
              className="primary"
              data-id="skillGrow"
              disabled={busy || edited}
              title={edited ? tr('skillSaveFirst') : undefined}
              onClick={() => void (mine ? save(draft.files, '', detail.version, { sure: true }) : copy())}
            >
              {tr(mine ? 'skillGrow' : 'skillOwnCopy')}
            </button>
          </div>
        ))}
      {tab === 'team' && team && (
        <Publish
          key={ref}
          {...{ item, run, busy, send }}
          own={item.author === org?.person}
          rights={org?.rights ?? []}
          close={() => {
            touched()
            back()
          }}
        />
      )}
      {runs && (
        <Modal title={tr('skillRuns')} close={() => showRuns(false)} wide id="skillRunsDialog">
          <div className="dialogForm">
            <p>{tr('skillRunsHelp')}</p>
            <RunList runs={detail.runs} />
          </div>
        </Modal>
      )}
      {offering && id && <OfferDialog {...{ id, run, send }} close={() => offer(false)} />}
      {clash && (
        <ClashDialog
          key={clash.from}
          clashes={clash.clashes}
          sides={clash.sides}
          close={() => setClash(undefined)}
          done={(files) =>
            save([...clash.files, ...files.flatMap((x) => x.file ?? [])], clash.note, clash.from, {
              spot: clash.spot,
              base: clash.base,
              // Without words of the person in it, what is written here now has nothing to do with it.
              sent: clash.sent ?? draft.saved,
              joined: true
            })
          }
        />
      )}
    </div>
  )
}
