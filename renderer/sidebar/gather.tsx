import { useEffect, useMemo, useState } from 'react'
import { Folder, FolderGit2, Link2 } from 'lucide-react'
import type { Run } from '../../shared/model'
import { cloneName, cloneUrl, newName, type CloneState, type Gathered } from '../../shared/gather'
import { tr } from '../i18n'
import { Modal } from '../shell/modal'

export type GatherWay = 'clone' | 'make' | 'many'
const titles = { clone: 'cloneRepo', make: 'newProject', many: 'addMany' }
const shortened = (path: string) => path.split(/[\\/]/).filter(Boolean).slice(-2).join('/')

/** New folders for the list: copied from an address, made empty, or found inside another folder. */
export function Gather({
  way,
  run,
  close,
  opened
}: {
  way: GatherWay
  run: Run
  close: () => void
  opened: () => void
}) {
  return (
    <Modal title={tr(titles[way])} close={close} id="gatherDialog">
      {way === 'many' ? <Many {...{ run, close, opened }} /> : <One {...{ way, run, close, opened }} />}
    </Modal>
  )
}
function One({
  way,
  run,
  close,
  opened
}: {
  way: 'clone' | 'make'
  run: Run
  close: () => void
  opened: () => void
}) {
  const [url, setUrl] = useState('')
  const [typed, setTyped] = useState('')
  const [git, setGit] = useState(true)
  const [parent, setParent] = useState('')
  const [busy, setBusy] = useState(false)
  const [state, setState] = useState<CloneState>(null)
  useEffect(() => {
    void run('gather', { command: { do: 'where' } }).then((x) => setParent(x?.parent || ''))
  }, [])
  useEffect(
    () =>
      window.shikaki.listen((...[kind, data]) => {
        if (kind === 'cloning') setState(data)
      }),
    []
  )
  const address = cloneUrl.safeParse(url)
  const name = typed.trim() || (way === 'clone' && address.success ? cloneName(address.data) : '')
  const fit = newName.safeParse(name).success
  const odd = way === 'clone' && url.trim().length > 8 && !address.success
  const ready = fit && !!parent && (way === 'make' || address.success)
  async function submit() {
    if (!ready || busy) return
    setBusy(true)
    try {
      const made = await run('gather', {
        command: way === 'make' ? { do: 'make', name, git } : { do: 'clone', url: url.trim(), name }
      })
      if (made?.sid) opened()
    } finally {
      setBusy(false)
      setState(null)
    }
  }
  return (
    <form
      className="treeForm gather"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      {way === 'clone' && (
        <label className="field">
          <span>{tr('cloneAddress')}</span>
          <span className="inputIcon" data-wrong={odd}>
            <Link2 />
            <input
              name="url"
              type="text"
              spellCheck={false}
              autoComplete="off"
              maxLength={2000}
              disabled={busy}
              placeholder="https://…"
              value={url}
              aria-invalid={odd}
              onChange={(e) => setUrl(e.target.value)}
            />
          </span>
          {odd && (
            <small className="fieldError" role="alert">
              {tr('cloneOdd')}
            </small>
          )}
        </label>
      )}
      <label className="field">
        <span>{tr('folderName')}</span>
        <span className="inputIcon" data-wrong={!!typed && !fit}>
          <Folder />
          <input
            name="name"
            type="text"
            spellCheck={false}
            autoComplete="off"
            maxLength={100}
            disabled={busy}
            placeholder={way === 'clone' ? name || tr('folderNameAuto') : tr('folderNameHint')}
            value={typed}
            aria-invalid={!!typed && !fit}
            onChange={(e) => setTyped(e.target.value)}
          />
        </span>
        {!!typed && !fit && (
          <small className="fieldError" role="alert">
            {tr('folderNameOdd')}
          </small>
        )}
      </label>
      <div className="gatherPlace">
        <FolderGit2 />
        <span className="clip grow" title={parent}>
          {parent ? shortened(parent) + (fit ? '/' + name : '') : tr('loading')}
        </span>
        <button
          type="button"
          className="quietButton"
          data-id="changeParent"
          disabled={busy}
          onClick={async () => {
            const next = await run('gather', { command: { do: 'choose' } })
            if (next?.parent) setParent(next.parent)
          }}
        >
          {tr('changePlace')}
        </button>
      </div>
      {way === 'make' && (
        <label className="checkField">
          <input type="checkbox" data-id="makeGit" checked={git} onChange={(e) => setGit(e.target.checked)} />
          <span>{tr('makeGit')}</span>
        </label>
      )}
      {way === 'clone' && busy && (
        <div className="cloneProgress" role="status">
          <progress max={100} value={state?.part ?? undefined} aria-label={tr('cloning')} />
          <small>
            {tr(state?.step === 'set' ? 'cloneSetting' : 'cloning')}
            {!!state?.part && ` · ${state.part}%`}
          </small>
        </div>
      )}
      <div className="modalFoot">
        <span className="grow" />
        {busy && way === 'clone' ? (
          <button
            type="button"
            data-id="stopClone"
            onClick={() => void run('gather', { command: { do: 'stop' } })}
          >
            {tr('stop')}
          </button>
        ) : (
          <button type="button" disabled={busy} onClick={close}>
            {tr('cancelChoice')}
          </button>
        )}
        <button className="primary" data-id="gatherNow" disabled={!ready || busy}>
          {busy && <i className="spinner" />}
          {tr(way === 'clone' ? 'cloneNow' : 'makeNow')}
        </button>
      </div>
    </form>
  )
}
function Many({ run, close, opened }: { run: Run; close: () => void; opened: () => void }) {
  const [seen, setSeen] = useState<Gathered>()
  const [picked, setPicked] = useState<ReadonlySet<number>>(new Set())
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  async function look(first: boolean) {
    const next = await run('gather', { command: { do: 'look' } })
    if (!next?.found) {
      if (first) close()
      return
    }
    setSeen(next)
    setPicked(new Set(next.found.flatMap((x, i) => (x.known ? [] : [i]))))
  }
  useEffect(() => void look(true), [])
  const words = query.trim().toLowerCase()
  const rows = useMemo(
    () =>
      (seen?.found ?? []).flatMap((x, i) =>
        !words || x.place.toLowerCase().includes(words) ? { ...x, i } : []
      ),
    [seen, words]
  )
  const free = rows.filter((x) => !x.known)
  const all = free.length > 0 && free.every((x) => picked.has(x.i))
  const change = (ids: number[], on: boolean) => {
    const next = new Set(picked)
    for (const i of ids)
      if (on) next.add(i)
      else next.delete(i)
    setPicked(next)
  }
  if (!seen)
    return (
      <div className="skeletonLines" role="status" aria-label={tr('loading')}>
        <i />
        <i />
        <i />
      </div>
    )
  return (
    <form
      className="treeForm gather"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!picked.size || busy) return
        setBusy(true)
        try {
          if (await run('gather', { command: { do: 'add', picked: [...picked] } })) {
            if (picked.size === 1) opened()
            else close()
          }
        } finally {
          setBusy(false)
        }
      }}
    >
      <div className="gatherPlace">
        <Folder />
        <span className="clip grow" title={seen.inside}>
          {shortened(seen.inside || '')}
        </span>
        <button
          type="button"
          className="quietButton"
          data-id="lookElsewhere"
          onClick={() => void look(false)}
        >
          {tr('changePlace')}
        </button>
      </div>
      {!seen.found?.length ? (
        <p className="quiet" role="status">
          {tr('noRepositories')}
        </p>
      ) : (
        <>
          {seen.found.length > 8 && (
            <input
              type="search"
              aria-label={tr('filterFolders')}
              placeholder={tr('filterFolders')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          )}
          <label className="checkField pickAll">
            <input
              type="checkbox"
              data-id="pickAll"
              checked={all}
              disabled={!free.length}
              ref={(x) => {
                if (x) x.indeterminate = !all && free.some((r) => picked.has(r.i))
              }}
              onChange={() =>
                change(
                  free.map((x) => x.i),
                  !all
                )
              }
            />
            <span>{tr('all')}</span>
            <small>{rows.length}</small>
          </label>
          <ul className="gatherList">
            {rows.map((x) => (
              <li key={x.i}>
                <label className="checkField" data-known={x.known}>
                  <input
                    type="checkbox"
                    checked={x.known || picked.has(x.i)}
                    disabled={x.known}
                    onChange={(e) => change([x.i], e.target.checked)}
                  />
                  <span className="clip grow" title={x.place}>
                    <b>{x.name}</b>
                    {x.place !== x.name && <small>{x.place}</small>}
                  </span>
                  {x.known && <small>{tr('alreadyThere')}</small>}
                </label>
              </li>
            ))}
          </ul>
          {seen.more && <small className="warnText">{tr('gatherMore')}</small>}
        </>
      )}
      <div className="modalFoot">
        <span className="grow" />
        <button type="button" onClick={close}>
          {tr('cancelChoice')}
        </button>
        <button className="primary" data-id="gatherNow" disabled={!picked.size || busy}>
          {busy && <i className="spinner" />}
          {tr('addCount').replace('{n}', String(picked.size))}
        </button>
      </div>
    </form>
  )
}
