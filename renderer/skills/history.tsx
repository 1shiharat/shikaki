import { useEffect, useMemo, useState } from 'react'
import { Download, Ellipsis, FileDiff, RotateCcw } from 'lucide-react'
import { patchOf } from '../../core/skills/lines'
import { changesOf } from '../../core/skills/merge'
import type { SkillDetail, SkillVersion } from '../../shared/skills'
import { locale, tr } from '../i18n'
import { Patch } from '../git/patch'
import { ago } from '../sidebar/state'
import { openMenu } from '../shell/menu'
import { textOf } from './draft'
import { spotNames } from './places'
import { markWords, signs } from './tree'

/** What was done in a version, in the words of whoever did it, or in ours when the app did it for them. */
function said(version: SkillVersion, first: boolean) {
  const back = /^↺ v(\d+)$/.exec(version.note)?.[1]
  if (back) return tr('skillRestoredFrom').replace('{n}', back)
  const spot = /^← (\w+)$/.exec(version.note)?.[1]
  if (spot && Object.hasOwn(spotNames, spot))
    return tr('skillTakenFrom').replace('{name}', spotNames[spot as keyof typeof spotNames])
  const team = /^⇣ v(\d+)$/.exec(version.note)?.[1]
  if (team) return tr('skillFollowedNote').replace('{n}', team)
  return version.note || tr(first ? 'skillFirstVersion' : 'skillNoNote')
}
export const authorOf = (author: string) => (author === 'local' ? tr('you') : author)

/** Every version that was saved, what it changed, and the way back to it. */
export function SkillHistory({
  detail,
  edited,
  busy,
  restore,
  exportOf
}: {
  detail: SkillDetail
  /** Something is not saved yet, and going back would pass over it. */
  edited: boolean
  busy: boolean
  /** Only what is kept here can go back. */
  restore?: (n: number) => void
  exportOf: (n: number, how: 'zip' | 'folder') => void
}) {
  const { versions } = detail
  const [n, show] = useState(versions[0].n)
  const [against, setAgainst] = useState<'before' | 'now'>('before')
  const [path, setPath] = useState<string>()
  const at = Math.max(
    0,
    versions.findIndex((x) => x.n === n)
  )
  const version = versions[at]
  const current = versions.find((x) => x.n === detail.version) ?? versions[0]
  const older = versions[at + 1]
  const newest = version === current
  const compared = newest || against === 'before' ? older : current
  // Going back would turn what is there now into this version, so that is the direction it is shown in.
  const [from, to] = newest || against === 'before' ? [older, version] : [current, version]
  const changes = useMemo(() => changesOf(from?.files ?? [], to.files), [from, to])
  const chosen = changes.find((x) => x.path === path) ?? changes[0]
  const [patch, setPatch] = useState<{ key: string; text?: string }>()
  const key = [from?.n, to.n, chosen?.path].join(' ')
  useEffect(() => {
    if (!chosen) return setPatch({ key })
    let live = true
    const old = from?.files.find((x) => x.path === (chosen.from ?? chosen.path))
    const now = to.files.find((x) => x.path === chosen.path)
    void Promise.all([textOf(old), textOf(now)]).then(([a, b]) => {
      if (!live) return
      const readable = (!old || a !== undefined) && (!now || b !== undefined)
      setPatch({
        key,
        ...(readable && { text: patchOf(chosen.path, old ? a : undefined, now ? b : undefined) })
      })
    })
    return () => {
      live = false
    }
  }, [key])
  const now = Date.now()
  return (
    <div className="skillHistory">
      <ol className="versionList" aria-label={tr('versions')}>
        {versions.map((x, i) => (
          <li key={x.n}>
            <button
              aria-current={x === version ? 'true' : undefined}
              data-version={x.n}
              onClick={() => {
                show(x.n)
                setPath(undefined)
              }}
            >
              <span className="row">
                <b>v{x.n}</b>
                {x === current && x.state !== 'review' && (
                  <span className="stateTag" data-state="done">
                    {tr('skillNow')}
                  </span>
                )}
                {x.state === 'review' && (
                  <span className="stateTag" data-state="review">
                    {tr('waitsApproval')}
                  </span>
                )}
                <span className="grow" />
                {x.created > 0 && (
                  <small title={new Date(x.created).toLocaleString(locale)}>
                    {ago(x.created, now, locale)}
                  </small>
                )}
              </span>
              <span className="versionNote">{said(x, i === versions.length - 1)}</span>
              <small className="clip">{authorOf(x.author)}</small>
            </button>
          </li>
        ))}
      </ol>
      <section className="versionView" aria-label={'v' + version.n}>
        <header className="paneBar">
          {newest || !older ? (
            <b className="grow">{tr(older ? 'skillThisVersion' : 'skillBeginning')}</b>
          ) : (
            <div className="segments" role="group" aria-label={tr('diff')}>
              {(['before', 'now'] as const).map((x) => (
                <button key={x} data-against={x} aria-pressed={against === x} onClick={() => setAgainst(x)}>
                  {x === 'before' ? tr('skillThisVersion') : tr('skillIfRestored')}
                </button>
              ))}
            </div>
          )}
          <span className="grow" />
          {restore && !newest && (
            <button
              data-id="skillRestore"
              disabled={busy || edited}
              title={edited ? tr('skillSaveFirst') : tr('skillRestoreHelp')}
              onClick={() => restore(version.n)}
            >
              {busy ? <i className="spinner" /> : <RotateCcw />}
              {tr('skillRestore')}
            </button>
          )}
          <button
            className="iconButton"
            title={tr('actions')}
            aria-haspopup="menu"
            onClick={(e) =>
              openMenu(
                e,
                (['zip', 'folder'] as const).map((how) => ({
                  label: tr(how === 'zip' ? 'skillExportZip' : 'skillExportFolder'),
                  icon: <Download />,
                  run: () => exportOf(version.n, how)
                }))
              )
            }
          >
            <Ellipsis />
          </button>
        </header>
        {restore && !newest && edited && <p className="skillHint">{tr('skillSaveFirst')}</p>}
        {changes.length ? (
          <>
            <ul className="versionFiles">
              {changes.map((x) => (
                <li key={x.path}>
                  <button aria-pressed={x === chosen} onClick={() => setPath(x.path)} data-mark={x.kind}>
                    <i className="changeMark" title={tr(markWords[x.kind])}>
                      {signs[x.kind]}
                    </i>
                    <span className="clip">{x.from ? `${x.from} → ${x.path}` : x.path}</span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="versionPatch">
              {patch?.key !== key ? (
                <div className="skeletonLines" role="status" aria-label={tr('loading')}>
                  <i />
                  <i />
                  <i />
                </div>
              ) : patch.text ? (
                <Patch text={patch.text} name={chosen.path} reverse={false} />
              ) : (
                <p className="blank">
                  {tr(
                    patch.text === undefined
                      ? 'skillNoView'
                      : chosen.kind === 'program'
                        ? 'skillProgramChanged'
                        : 'skillOnlyMoved'
                  )}
                </p>
              )}
            </div>
          </>
        ) : (
          <div className="emptyCard">
            <FileDiff />
            <p>{tr(compared ? 'skillNoDifference' : 'nothing')}</p>
          </div>
        )}
      </section>
    </div>
  )
}
