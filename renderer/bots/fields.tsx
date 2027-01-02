import { useRef, useState } from 'react'
import { Dices, ImageUp, Trash2 } from 'lucide-react'
import { hues, type Hue } from '../../core/bots/bot'
import { ability } from '../../shared/abilities'
import { accesses, type Access } from '../../shared/catalog'
import type { Bot } from '../../shared/bots'
import type { Run, Snapshot } from '../../shared/model'
import { tr } from '../i18n'
import { accessLook } from '../sessions/access'
import { preferencesStore as storage } from '../shell/preferences'
import { toast } from '../shell/toast'
import { folderName } from '../sidebar/rows'
import { AIFields } from './ai'
import { DrawnFace, toPicture } from './face'

export type Looks = Pick<Bot, 'hue' | 'seed'> & { picture: string }
export const anySeed = () => crypto.getRandomValues(new Uint32Array(1))[0]
export const anyHue = (used: Hue[] = []): Hue => {
  // Bots are told apart by color first, so a new one takes one that is still free.
  const free = hues.filter((x) => !used.includes(x))
  const from = free.length ? free : hues
  return from[anySeed() % from.length]
}
const hueNames: Record<Hue, string> = {
  moss: 'hueMoss',
  teal: 'hueTeal',
  sky: 'hueSky',
  iris: 'hueIris',
  plum: 'huePlum',
  rose: 'hueRose',
  clay: 'hueClay',
  amber: 'hueAmber'
}
/** Chooses the face: another drawing, another color, or a picture of one's own. */
export function FaceField({ look, change }: { look: Looks; change: (next: Partial<Looks>) => void }) {
  const file = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const [roll, setRoll] = useState(0)
  async function take(picked?: File | null) {
    if (!picked) return
    if (!/^image\/(png|jpeg|webp|gif|avif)$/.test(picked.type)) return toast(tr('dropImages'))
    try {
      change({ picture: await toPicture(picked) })
    } catch {
      toast(tr('pictureFailed'), { kind: 'error' })
    }
  }
  return (
    <div
      className="faceField"
      data-over={over}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        void take(e.dataTransfer.files[0])
      }}
    >
      <button
        type="button"
        className="faceRoll"
        data-id="rollFace"
        title={tr('faceOther')}
        onClick={() => {
          setRoll(roll + 1)
          change({ seed: anySeed(), picture: '' })
        }}
      >
        <span className="faceTurn" key={roll + look.picture.length}>
          <DrawnFace {...look} src={look.picture} size={92} />
        </span>
        <i>
          <Dices />
        </i>
      </button>
      <div className="hueDots" role="radiogroup" aria-label={tr('botColor')}>
        {hues.map((x) => (
          <button
            type="button"
            key={x}
            role="radio"
            className="face"
            data-hue={x}
            aria-checked={look.hue === x}
            aria-label={tr(hueNames[x])}
            onClick={() => change({ hue: x })}
          />
        ))}
      </div>
      <button
        type="button"
        className="quietButton"
        onClick={() => (look.picture ? change({ picture: '' }) : file.current?.click())}
      >
        {look.picture ? <Trash2 /> : <ImageUp />}
        {tr(look.picture ? 'pictureOff' : 'pictureOwn')}
      </button>
      <input
        ref={file}
        type="file"
        hidden
        accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
        onChange={(e) => {
          void take(e.target.files?.[0])
          e.target.value = ''
        }}
      />
    </div>
  )
}

export type Way = { provider: string; model: string; effort: string; access: Access; project: number }
/** How a bot works: with which AI, what it may do and where. */
export function WayFields({
  way,
  snapshot,
  run,
  draft,
  change
}: {
  way: Way
  snapshot: Snapshot
  run: Run
  draft?: boolean
  change: (next: Partial<Way>) => void
}) {
  const folders = snapshot.projects.filter(
    (x) => x.id === way.project || snapshot.threads.some((t) => t.project === x.id)
  )
  return (
    <>
      <AIFields {...{ way, snapshot, run, draft, change }} />
      <label className="wayRow" hidden={!ability(way.provider).hands}>
        <span>
          {tr('botAccess')}
          <small>{tr(accessLook(way.access, way.provider).help)}</small>
        </span>
        <select
          data-id="botAccess"
          data-access={way.access}
          value={way.access}
          onChange={(e) => change({ access: accesses.find((x) => x === e.target.value) ?? 'read' })}
        >
          {accesses.map((x) => (
            <option key={x} value={x}>
              {tr(accessLook(x, way.provider).label)}
            </option>
          ))}
        </select>
      </label>
      <label className="wayRow">
        <span>
          {tr('botFolder')}
          <small>{tr('botFolderHelp')}</small>
        </span>
        <select
          data-id="botFolder"
          value={way.project}
          onChange={(e) => change({ project: Number(e.target.value) })}
        >
          {folders.map((x) => (
            <option key={x.id} value={x.id}>
              {storage.getItem(`alias:${x.id}`) || folderName(x.root)}
            </option>
          ))}
        </select>
      </label>
    </>
  )
}
