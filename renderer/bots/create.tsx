import { useEffect, useState } from 'react'
import { ChevronRight, FileDown, Footprints, X } from 'lucide-react'
import { botLimits, type Hue } from '../../core/bots/bot'
import { ability } from '../../shared/abilities'
import type { When } from '../../shared/bots'
import type { BotFile } from '../../shared/botFile'
import type { Run, Snapshot } from '../../shared/model'
import { providerName, tr } from '../i18n'
import { accessLook } from '../sessions/access'
import { Modal } from '../shell/modal'
import { toast } from '../shell/toast'
import { beginningOf, whenLabel } from './cause'
import { answerable, firstModel, unnamed, usableAI } from './ai'
import { anyHue, anySeed, FaceField, WayFields, type Looks, type Way } from './fields'

/** Starting points. Their words belong to the person as soon as one is chosen. */
const samples: { name: string; role: string; hue: Hue }[] = [
  { name: 'ideaReview', role: 'ideaReviewRole', hue: 'sky' },
  { name: 'ideaResearch', role: 'ideaResearchRole', hue: 'iris' },
  { name: 'ideaWriting', role: 'ideaWritingRole', hue: 'rose' },
  { name: 'ideaTests', role: 'ideaTestsRole', hue: 'teal' },
  { name: 'ideaWatch', role: 'ideaWatchRole', hue: 'clay' },
  { name: 'ideaNotes', role: 'ideaNotesRole', hue: 'amber' },
  { name: 'ideaReplies', role: 'ideaRepliesRole', hue: 'plum' },
  { name: 'ideaPlans', role: 'ideaPlansRole', hue: 'moss' }
]
const troubles = { Unreadable: 'takeUnreadable', Newer: 'takeNewer', 'Too large': 'readLarge' }
/** The hours of a file count where the person is. */
const whenHere = (x: BotFile['routines'][number]['when']): When =>
  x.kind === 'event'
    ? x
    : { ...x, zone: Intl.DateTimeFormat().resolvedOptions().timeZone, catchup: false, act: false }
export function CreateBot({
  snapshot,
  run,
  close,
  created
}: {
  snapshot: Snapshot
  run: Run
  close: () => void
  created: () => void
}) {
  const usable = usableAI(snapshot)
  const [name, setName] = useState('')
  const [role, setRole] = useState('')
  const [sample, choose] = useState<(typeof samples)[number]>()
  const [look, setLook] = useState<Looks>(() => ({
    hue: anyHue(snapshot.bots.map((x) => x.hue)),
    seed: anySeed(),
    picture: ''
  }))
  const [way, setWay] = useState<Way>(() => {
    const provider = usable.find((x) => x === snapshot.t?.provider) ?? usable[0] ?? ''
    return {
      provider,
      model: firstModel(snapshot, provider),
      effort: '',
      access: 'edit',
      project: snapshot.t?.project ?? 0
    }
  })
  const [busy, setBusy] = useState(false)
  /** What came in a file and is not shown in the fields above. */
  const [given, give] = useState<BotFile>()
  const [skills, setSkills] = useState<string[]>([])
  const [routines, setRoutines] = useState<BotFile['routines']>([])
  const nameless = unnamed(snapshot, way)
  // What is missing stands in there. It stays open after that, or the fields would vanish under the hand.
  const [unfolded, unfold] = useState(nameless)
  useEffect(() => {
    if (nameless || given) unfold(true)
  }, [nameless, given])
  const ready = !!name.trim() && answerable(snapshot, way) && !busy
  function start(next: (typeof samples)[number]) {
    // Choosing it again takes its words back, as long as nobody changed them.
    const again = sample === next
    if (!role.trim() || (sample && role === tr(sample.role))) setRole(again ? '' : tr(next.role))
    if (!name.trim() || (sample && name === tr(sample.name))) setName(again ? '' : tr(next.name))
    if (!again && !look.picture) setLook({ ...look, hue: next.hue })
    choose(again ? undefined : next)
  }
  /** Nothing is made of a file before the person has read what stands in it. */
  async function take() {
    const found = await run('bots', { command: { do: 'take' } })
    if (found?.trouble) toast(tr(troubles[found.trouble]), { kind: 'error' })
    const file = found?.file
    if (!file) return
    choose(undefined)
    give(file)
    setName(file.name)
    setRole(file.role)
    setLook({ hue: file.hue, seed: file.seed, picture: file.picture })
    setSkills(file.skills)
    setRoutines(file.routines)
    // The words of somebody else begin with the least they need.
    setWay({ ...way, access: 'read' })
  }
  async function create() {
    if (!ready) return
    setBusy(true)
    const made = await run('bots', {
      command: {
        do: 'create',
        ...look,
        ...way,
        name: name.trim(),
        role: role.trim(),
        ...(given && { skills, routines: routines.map((x) => ({ ...x, when: whenHere(x.when) })) })
      }
    })
    setBusy(false)
    if (made?.left) toast(tr('takeLeft').replace('{n}', String(made.left)), { kind: 'info' })
    if (made) created()
  }
  return (
    <Modal title={tr('botNew')} close={close} busy={busy} wide id="createBot">
      <form
        className="dialogForm createBot"
        onSubmit={(e) => {
          e.preventDefault()
          void create()
        }}
      >
        <div className="createTop">
          <FaceField look={look} change={(x) => setLook({ ...look, ...x })} />
          <div className="createWords">
            <label>
              {tr('botName')}
              <input
                data-id="botName"
                value={name}
                maxLength={botLimits.name}
                placeholder={tr('botNameExample')}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label>
              {tr('botRole')}
              <textarea
                data-id="botRole"
                rows={given ? 9 : 5}
                value={role}
                maxLength={botLimits.role}
                placeholder={tr('botRoleExample')}
                onChange={(e) => setRole(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey) || e.nativeEvent.isComposing) return
                  e.preventDefault()
                  void create()
                }}
              />
            </label>
            <small>{tr(given ? 'takeRead' : role.trim() ? 'botRoleLater' : 'botRoleEmpty')}</small>
          </div>
        </div>
        {given && skills.length + routines.length > 0 && (
          <div className="takenParts">
            {routines.length > 0 && (
              <section>
                <h3>{tr('botRoutines')}</h3>
                <small>{tr('takeStill')}</small>
                <ul>
                  {routines.map((x, i) => {
                    const when = whenHere(x.when)
                    const { Icon } = x.look ? { Icon: Footprints } : beginningOf(when)
                    return (
                      <li key={i}>
                        <Icon />
                        <span>
                          {x.name && <b>{x.name}</b>}
                          <small>{whenLabel(when)}</small>
                          <p>{x.body}</p>
                        </span>
                        <button
                          type="button"
                          className="iconButton"
                          title={tr('dropMark')}
                          onClick={() => setRoutines(routines.filter((y) => y !== x))}
                        >
                          <X />
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )}
            {skills.length > 0 && (
              <section>
                <h3>{tr('botSkills')}</h3>
                <ul className="skillChips">
                  {skills.map((x) => (
                    <li key={x}>
                      <span className="clip">{x}</span>
                      <button
                        type="button"
                        className="iconButton"
                        title={tr('dropMark')}
                        onClick={() => setSkills(skills.filter((y) => y !== x))}
                      >
                        <X />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        )}
        <div className="sampleChips" role="group" aria-label={tr('botSamples')} hidden={!!given}>
          <span className="sideLabel">{tr('botSamples')}</span>
          {samples.map((x) => (
            <button
              type="button"
              key={x.name}
              data-sample={x.name}
              aria-pressed={sample === x}
              title={tr(x.role)}
              onClick={() => start(x)}
            >
              {tr(x.name)}
            </button>
          ))}
        </div>
        <details
          className="wayFold"
          open={unfolded}
          onToggle={(e) => unfold((e.target as HTMLDetailsElement).open)}
        >
          <summary>
            <ChevronRight className="chevron" />
            <b>{tr('botWay')}</b>
            <small className="clip">
              {[
                providerName(way.provider),
                ability(way.provider).hands && tr(accessLook(way.access, way.provider).label)
              ]
                .filter(Boolean)
                .join(' · ')}
            </small>
          </summary>
          <div className="wayRows">
            <WayFields {...{ way, snapshot, run }} change={(x) => setWay({ ...way, ...x })} />
          </div>
        </details>
        {!usable.length && <p className="notice">{tr('botNeedsAI')}</p>}
        <div className="modalFoot">
          {nameless && (
            <p role="status" data-id="createWhy">
              {tr('aiModelFirst')}
            </p>
          )}
          <button
            type="button"
            className="quietButton"
            data-id="takeBot"
            disabled={busy}
            onClick={() => void take()}
          >
            <FileDown />
            {tr('botTake')}
          </button>
          <span className="grow" />
          <button type="button" disabled={busy} onClick={close}>
            {tr('cancelChoice')}
          </button>
          <button type="submit" className="primary" data-id="createBotNow" data-busy={busy} disabled={!ready}>
            {tr('botCreate')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
