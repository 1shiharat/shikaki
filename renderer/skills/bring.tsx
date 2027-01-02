import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  ClipboardPaste,
  FileArchive,
  FolderOpen,
  Monitor,
  PackageOpen,
  TriangleAlert
} from 'lucide-react'
import { setFront } from '../../core/skills/front'
import type { Run, Snapshot } from '../../shared/model'
import type { AnySpot, Question, SkillCommand, SkillReply } from '../../shared/skills'
import { bytes, counted, tr } from '../i18n'
import { Counted } from '../git/counted'
import { explain } from '../shell/useStudio'
import { Modal } from '../shell/modal'
import { toast } from '../shell/toast'
import { LeftOutList, RunList } from './parts'
import { spotNames } from './places'

type From = Extract<SkillCommand, { do: 'look' }>['from']
type Stage = NonNullable<SkillReply['stage']>
/** What becomes of one that was found: a new skill, a new version of one that is here, or nothing. */
type Fate = 'new' | 'into' | 'none'
const allSpots: Record<AnySpot, string> = {
  ...spotNames,
  codex: 'Codex',
  antigravityOld: 'Antigravity'
}

/** An address the way GitHub writes it. */
const sample = 'https://github.com/owner/repository/tree/main/skills/name'

/** Brings skills from elsewhere: first what is there, then what it could do, and only then it is taken. */
export function BringSkills({
  run,
  snapshot,
  first,
  done,
  close
}: {
  run: Run
  snapshot: Snapshot
  /** Files that were dropped before the dialog was open. */
  first?: string[]
  /** The ones that are here now. */
  done: (ids: string[]) => void
  close: () => void
}) {
  const [stage, setStage] = useState<Stage>()
  const [fates, setFates] = useState<Record<string, Fate>>({})
  const [ask, question] = useState<Question>()
  const [busy, wait] = useState(false)
  const [url, setUrl] = useState('')
  const [text, setText] = useState('')
  const [pasting, paste] = useState(false)
  const [over, setOver] = useState(false)
  const [wrong, setWrong] = useState('')
  const [there, setThere] = useState<
    { key: string; label: string; names: string[]; from: (x: string[]) => From }[]
  >([])
  const round = useRef(0)
  const held = useRef<string>(undefined)
  held.current = stage?.id
  const root = snapshot.t?.root ?? ''
  useEffect(() => {
    let live = true
    void Promise.all([
      window.shikaki.call('skills', { do: 'seen' }).then(
        (x) => x.seen ?? [],
        () => []
      ),
      snapshot.t
        ? window.shikaki.call('library', { sid: snapshot.t.id, command: { action: 'discover' } }).then(
            (x) => x.files ?? [],
            () => []
          )
        : []
    ]).then(([seen, files]) => {
      if (!live) return
      const here = files.filter((x) => x.endsWith('/SKILL.md')).map((x) => x.slice(0, -'/SKILL.md'.length))
      setThere([
        ...(here.length
          ? [
              {
                key: 'folder',
                label: tr('aiFolder'),
                names: here,
                from: (names: string[]): From => ({ kind: 'paths', paths: names.map((x) => root + '/' + x) })
              }
            ]
          : []),
        ...seen.map((x) => ({
          key: x.spot,
          label: allSpots[x.spot],
          names: x.names,
          from: (names: string[]): From => ({ kind: 'spot', spot: x.spot, names })
        }))
      ])
    })
    return () => {
      live = false
      // What was only looked at may take a lot of room, so it does not wait for the next time.
      if (held.current)
        void window.shikaki.call('skills', { do: 'leave', stage: held.current }).catch(() => {})
    }
  }, [])
  async function look(from: From) {
    const mine = ++round.current
    wait(true)
    setWrong('')
    const reply = await window.shikaki.call('skills', { do: 'look', from }).catch((e: unknown) => {
      if (mine === round.current) setWrong(explain(e instanceof Error ? e.message : String(e)))
      return undefined
    })
    // It took too long for somebody, who went back meanwhile.
    if (mine !== round.current) {
      if (reply?.stage) void window.shikaki.call('skills', { do: 'leave', stage: reply.stage.id })
      return
    }
    wait(false)
    if (!reply?.stage) return
    setStage(reply.stage)
    setFates(
      Object.fromEntries(
        reply.stage.found.map((x): [string, Fate] => [
          x.key,
          x.trouble || x.there?.same ? 'none' : x.there ? 'into' : 'new'
        ])
      )
    )
  }
  useEffect(() => {
    if (first?.length) void look({ kind: 'paths', paths: first })
  }, [])
  const stop = () => {
    round.current++
    wait(false)
  }
  const again = () => {
    if (stage) void window.shikaki.call('skills', { do: 'leave', stage: stage.id }).catch(() => {})
    setStage(undefined)
    question(undefined)
  }
  const picks = stage?.found.filter((x) => (fates[x.key] ?? 'none') !== 'none') ?? []
  async function take(trust?: string) {
    if (!stage) return
    wait(true)
    const reply = await run('skills', {
      do: 'take',
      stage: stage.id,
      picks: picks.map((x) => ({
        key: x.key,
        ...(fates[x.key] === 'into' && x.there && { into: x.there.ref })
      })),
      trust
    })
    wait(false)
    if (reply?.ask) return question(reply.ask)
    if (!reply?.taken) return
    held.current = undefined
    toast(counted('skillsTaken', reply.taken.length), { kind: 'done' })
    done(reply.taken)
  }
  return (
    <Modal
      title={tr(ask ? 'skillRunsAsk' : stage ? 'skillsFound' : 'skillBring')}
      close={() => {
        stop()
        close()
      }}
      wide
      kept={!!stage}
      id="skillBring"
    >
      {ask ? (
        <div className="dialogForm">
          <p>{tr('skillAskHelp')}</p>
          <RunList runs={ask.runs} />
          <footer className="modalFoot">
            <button autoFocus onClick={() => question(undefined)}>
              <ArrowLeft />
              {tr('back')}
            </button>
            <span className="grow" />
            <button
              className="primary"
              data-id="skillTrust"
              disabled={busy}
              onClick={() => void take(ask.trust)}
            >
              {busy && <i className="spinner" />}
              {tr('skillTrust')}
            </button>
          </footer>
        </div>
      ) : stage ? (
        <div className="dialogForm">
          {stage.source.from && stage.source.kind === 'github' && (
            <p className="skillFrom">
              <code>{stage.source.from}</code>
            </p>
          )}
          {!stage.found.length && (
            <div className="emptyCard">
              <PackageOpen />
              <p>{tr('skillNoneInside')}</p>
            </div>
          )}
          {!!stage.more && (
            <p className="notice" data-id="skillsBeyond">
              <TriangleAlert />
              <span>{counted('skillsBeyond', stage.more)}</span>
            </p>
          )}
          <ul className="foundList">
            {stage.found.map((x) => {
              const fate = fates[x.key] ?? 'none'
              const put = (next: Fate) => setFates((old) => ({ ...old, [x.key]: next }))
              const size = x.files.reduce((sum, y) => sum + y.size, 0)
              return (
                <li key={x.key} data-found={x.name} data-fate={fate}>
                  <label className="row">
                    <input
                      type="checkbox"
                      checked={fate !== 'none'}
                      disabled={!!x.trouble || !!x.there?.same}
                      onChange={(e) => put(!e.target.checked ? 'none' : x.there ? 'into' : 'new')}
                    />
                    <span className="grow">
                      <b>{x.name}</b>
                      <small>{x.description || tr('noDescription')}</small>
                    </span>
                    <small className="tabular">
                      <Counted name="skillFileCount" n={x.files.length} /> · {bytes(size)}
                    </small>
                  </label>
                  {x.trouble ? (
                    <p className="notice" data-kind="error">
                      {explain('Error: ' + x.trouble)}
                    </p>
                  ) : x.there?.same ? (
                    <p className="skillHint">
                      <Check />
                      {tr('skillSameThere')}
                    </p>
                  ) : (
                    x.there &&
                    fate !== 'none' && (
                      <div className="row wrap">
                        <small>{tr('skillNameThere').replace('{name}', () => x.there!.name)}</small>
                        <div className="segments" role="group" aria-label={x.name}>
                          {(['into', 'new'] as const).map((y) => (
                            <button
                              type="button"
                              key={y}
                              data-fate={y}
                              aria-pressed={fate === y}
                              onClick={() => put(y)}
                            >
                              {tr(y === 'into' ? 'skillAsVersion' : 'skillAsNew')}
                            </button>
                          ))}
                        </div>
                      </div>
                    )
                  )}
                  {x.left.length > 0 && <LeftOutList list={x.left} />}
                </li>
              )
            })}
          </ul>
          <footer className="modalFoot">
            <button onClick={again} disabled={busy}>
              <ArrowLeft />
              {tr('back')}
            </button>
            <span className="grow" />
            <button
              className="primary"
              data-id="skillTake"
              disabled={busy || !picks.length}
              onClick={() => void take()}
            >
              {busy && <i className="spinner" />}
              {picks.length ? <Counted name="skillTake" n={picks.length} /> : tr('skillTakeNone')}
            </button>
          </footer>
        </div>
      ) : busy ? (
        <div className="skillWait" role="status">
          <i className="spinner" />
          <p>{tr('skillLooking')}</p>
          <button data-id="skillStop" onClick={stop}>
            {tr('cancelChoice')}
          </button>
        </div>
      ) : (
        <div className="dialogForm">
          {wrong && (
            <p className="notice" data-kind="error" role="alert">
              {wrong}
            </p>
          )}
          <div
            className="skillDrop"
            data-over={over}
            onDragOver={(e) => {
              if (!e.dataTransfer.types.includes('Files')) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'copy'
              setOver(true)
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
            }}
            onDrop={(e) => {
              e.preventDefault()
              setOver(false)
              const paths = [...e.dataTransfer.files].map((x) => window.shikaki.placeOf(x)).filter(Boolean)
              if (paths.length) void look({ kind: 'paths', paths })
            }}
          >
            <PackageOpen />
            <p>{tr('skillDropHere')}</p>
            <div className="row wrap">
              <button data-id="bringFolder" onClick={() => void look({ kind: 'pick', folder: true })}>
                <FolderOpen />
                {tr('skillFromFolder')}
              </button>
              <button data-id="bringArchive" onClick={() => void look({ kind: 'pick', folder: false })}>
                <FileArchive />
                {tr('skillFromArchive')}
              </button>
              <button data-id="bringText" aria-expanded={pasting} onClick={() => paste(!pasting)}>
                <ClipboardPaste />
                {tr('skillFromText')}
              </button>
            </div>
          </div>
          {pasting && (
            <form
              className="field"
              onSubmit={(e) => {
                e.preventDefault()
                void look({ kind: 'text', text })
              }}
            >
              <textarea
                autoFocus
                rows={7}
                name="skillText"
                className="mono"
                aria-label={tr('skillFromText')}
                placeholder={setFront('', { name: tr('itemName'), description: tr('whenToUse') })}
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
              <div className="row">
                <span className="grow" />
                <button className="primary" data-id="readText" disabled={!text.trim()}>
                  {tr('skillRead')}
                </button>
              </div>
            </form>
          )}
          <form
            className="field"
            onSubmit={(e) => {
              e.preventDefault()
              void look({ kind: 'github', url })
            }}
          >
            {tr('skillFromGitHub')}
            <div className="row">
              <input
                className="grow mono"
                name="skillUrl"
                value={url}
                spellCheck={false}
                placeholder={sample}
                onChange={(e) => setUrl(e.target.value)}
              />
              <button data-id="readGitHub" disabled={url.trim().length < 3}>
                {tr('skillRead')}
              </button>
            </div>
            <small>{tr('skillGitHubHelp')}</small>
          </form>
          {there.length > 0 && (
            <section className="field">
              {tr('skillOnThisPc')}
              <ul className="groupBody">
                {there.map((x) => (
                  <li key={x.key} className="setting" data-seen={x.key}>
                    <span className="settingIcon">
                      <Monitor />
                    </span>
                    <span className="settingText">
                      <b>{x.label}</b>
                      <small className="clip" title={x.names.join('\n')}>
                        {x.names.map((y) => y.split('/').at(-1)).join(', ')}
                      </small>
                    </span>
                    <span className="settingControl">
                      <button onClick={() => void look(x.from(x.names))}>
                        <Counted name="skillChooseFrom" n={x.names.length} />
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Modal>
  )
}
