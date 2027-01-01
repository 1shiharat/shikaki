import { useEffect, useRef, useState } from 'react'
import {
  Boxes,
  ChevronRight,
  Download,
  FileCode2,
  FilePlus2,
  FileText,
  FileUp,
  Inbox,
  Search,
  Send,
  Share2,
  Table2,
  Undo2
} from 'lucide-react'
import { artifact, type DocumentVersion, type SharedWork } from '../../core/work/handoff'
import type { Reply } from '../../shared/ipc'
import type { Run, Snapshot } from '../../shared/model'
import type { DirectoryResult } from '../../shared/organization/directory'
import { fmt, tr } from '../i18n'
import { Face } from '../organization/figures'
import { verify } from '../shell/controls'
import { Modal } from '../shell/modal'
import { toast } from '../shell/toast'
import { ArtifactView } from './artifacts'
import { docPrefix } from '../workspace/model'

type Props = {
  sid: number
  run: Run
  org: Snapshot['org']
  open: (path: string) => void
}
type People = DirectoryResult['people']
const formats = {
  md: 'Markdown',
  csv: 'CSV',
  html: 'HTML',
  ts: 'TypeScript',
  py: 'Python',
  txt: 'Text'
}
const iconOf = (language: string) =>
  /^(md|markdown|txt|text)$/i.test(language) ? FileText : /^(csv|tsv)$/i.test(language) ? Table2 : FileCode2
const formatOf = (language: string) =>
  Object.entries(formats).find(([key]) => key === language.toLowerCase())?.[1] ?? language.toUpperCase()
const isConnected = (org: Snapshot['org']) => !!org?.schema && !org.blocked
/** Windows close when the membership they were opened with is gone. */
const scopeOf = (org: Snapshot['org']) => [org?.org, org?.self, org?.blocked].join(':')

/** Lists what this conversation made, and what other people handed over. */
export function ArtifactShelf(props: Props) {
  const [shown, show] = useState(false)
  const scope = scopeOf(props.org)
  useEffect(() => show(false), [scope])
  return (
    <>
      <button data-id="artifacts" onClick={() => show(true)}>
        <Boxes />
        {tr('artifact')}
      </button>
      {shown && <Shelf {...props} close={() => show(false)} />}
    </>
  )
}
function Shelf({ sid, run, org, open, close }: Props & { close: () => void }) {
  const upload = useRef<HTMLInputElement>(null)
  const [list, setList] = useState<Reply<'artifacts'>['list']>()
  const [people, setPeople] = useState<People>([])
  const [shared, setShared] = useState<SharedWork[]>([])
  const [query, search] = useState('')
  const [making, make] = useState(false)
  const [busy, wait] = useState('')
  const name = (id: string) => people.find((x) => x.id === id)?.person || id.slice(0, 8)
  useEffect(() => {
    let gone = false
    void run('artifacts', { sid }).then((x) => {
      if (!gone) setList(x?.list ?? [])
    })
    if (isConnected(org)) {
      void run('directory', { command: { action: 'directory' } }).then((x) => {
        if (!gone) setPeople(x?.people ?? [])
      })
      void run('exchange', { command: { action: 'exchange' } }).then((x) => {
        if (!gone) setShared(x ?? [])
      })
    }
    return () => {
      gone = true
    }
  }, [])
  function view(id: string) {
    close()
    open(docPrefix + id)
  }
  async function save(value: DocumentVersion, receipt?: string) {
    const made = (await run('artifacts', { sid, save: value, receipt }))?.document
    if (made) view(made.id)
  }
  async function receive(item: SharedWork) {
    wait(item.id)
    try {
      const entry =
        item.state === 'pending'
          ? (
              await run('exchange', { command: { action: 'accept', id: item.id, revision: item.revision } })
            )?.find((x) => x.id === item.id)
          : item
      if (entry?.packet.artifact) await save(entry.packet.artifact, entry.id)
    } finally {
      wait('')
    }
  }
  async function withdraw(item: SharedWork) {
    const question = tr('cancelShare') + ' · ' + item.packet.goal + ' → ' + name(item.to)
    if (!(await verify(question, true, tr('cancelShare'), tr('keep'), true))) return
    wait(item.id)
    const reply = await run('exchange', {
      command: { action: 'cancel', id: item.id, revision: item.revision }
    })
    wait('')
    if (!reply) return
    setShared(reply)
    toast(tr('shareCancelled'), { kind: 'done' })
  }
  const handed = shared.filter((x) => x.packet.artifact).sort((a, b) => b.sent - a.sent)
  const incoming = handed.filter((x) => x.to === org?.self && x.state !== 'cancelled')
  const outgoing = handed.filter((x) => x.from === org?.self)
  const word = query.trim().toLowerCase()
  const found = list?.filter((x) => x.title.toLowerCase().includes(word)) ?? []
  const newButton = (
    <button className={list?.length ? '' : 'primary'} data-id="createArtifact" onClick={() => make(true)}>
      <FilePlus2 />
      {tr('newArtifact')}
    </button>
  )
  const importButton = (
    <button data-id="importArtifact" onClick={() => upload.current?.click()}>
      <FileUp />
      {tr('import')}
    </button>
  )
  return (
    <Modal title={tr('artifact')} close={close} busy={!!busy} wide id="artifactShelf">
      <div className="artifacts">
        <input
          hidden
          ref={upload}
          type="file"
          accept=".json"
          onChange={async (e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (!file) return
            try {
              if (file.size > 200000) throw Error('Size')
              await save(artifact.parse(JSON.parse(await file.text())))
            } catch {
              toast(tr('artifactUnreadable'), { kind: 'error' })
            }
          }}
        />
        {making ? (
          <form
            className="artifactNew"
            onSubmit={(e) => {
              e.preventDefault()
              const data = new FormData(e.currentTarget)
              void save({
                title: String(data.get('title')).trim(),
                language: String(data.get('language')),
                version: 1,
                body: ''
              })
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return
              e.preventDefault()
              e.stopPropagation()
              make(false)
            }}
          >
            <input
              name="title"
              autoFocus
              required
              pattern=".*\S.*"
              maxLength={120}
              aria-label={tr('title')}
              placeholder={tr('artifactTitle')}
            />
            <select name="language" aria-label={tr('fileFormat')}>
              {Object.entries(formats).map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
            <button type="button" onClick={() => make(false)}>
              {tr('cancelChoice')}
            </button>
            <button className="primary">{tr('makeIt')}</button>
          </form>
        ) : (
          !!list?.length && (
            <div className="artifactTools">
              <label className="sideSearch">
                <Search />
                <input
                  type="search"
                  aria-label={tr('search')}
                  placeholder={tr('search')}
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
              </label>
              {importButton}
              {newButton}
            </div>
          )
        )}
        {!list ? (
          <p className="artifactWait" role="status">
            <i className="spinner" />
            {tr('loading')}
          </p>
        ) : list.length ? (
          found.length ? (
            <ul className="artifactList">
              {found.map((x) => {
                const Icon = iconOf(x.language)
                return (
                  <li key={x.id}>
                    <button data-id="openArtifact" onClick={() => view(x.id)}>
                      <Icon />
                      <span className="clip grow">{x.title}</span>
                      <small>{formatOf(x.language)}</small>
                      <small className="versionTag">v{x.version}</small>
                      <ChevronRight className="artifactGo" />
                    </button>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="artifactWait">{tr('empty')}</p>
          )
        ) : (
          !making && (
            <div className="emptyCard">
              <Boxes />
              <b>{tr('noArtifacts')}</b>
              <p>{tr('noArtifactsHelp')}</p>
              <div className="row">
                {importButton}
                {newButton}
              </div>
            </div>
          )
        )}
        {incoming.length > 0 && (
          <section>
            <h3>{tr('sharedWithMe')}</h3>
            {incoming.map((x) => (
              <div className="artifactShare" key={x.id}>
                <Face name={name(x.from)} />
                <span className="personText">
                  <b className="clip">{x.packet.goal}</b>
                  <small className="clip">
                    {name(x.from)} · {fmt(x.sent * 1000)}
                  </small>
                </span>
                <button
                  className={x.state === 'pending' ? 'primary' : ''}
                  data-id="receiveArtifact"
                  disabled={!!busy}
                  onClick={() => receive(x)}
                >
                  {busy === x.id ? <i className="spinner" /> : <Inbox />}
                  {tr(x.state === 'pending' ? 'takeArtifact' : 'openAgain')}
                </button>
              </div>
            ))}
          </section>
        )}
        {outgoing.length > 0 && (
          <section>
            <h3>{tr('sentArtifacts')}</h3>
            {outgoing.map((x) => (
              <div className="artifactShare" key={x.id}>
                <Face name={name(x.to)} />
                <span className="personText">
                  <b className="clip">{x.packet.goal}</b>
                  <small className="clip">
                    → {name(x.to)} · {fmt(x.sent * 1000)}
                  </small>
                </span>
                {x.state === 'pending' && x.owner === org?.self && (
                  <button
                    className="iconButton"
                    data-id="cancelShare"
                    title={tr('cancelShare')}
                    disabled={!!busy}
                    onClick={() => withdraw(x)}
                  >
                    <Undo2 />
                  </button>
                )}
                <span
                  className="stateTag"
                  data-state={x.state === 'cancelled' || x.state === 'pending' ? x.state : 'done'}
                >
                  {tr(
                    x.state === 'cancelled'
                      ? 'shareCancelled'
                      : x.state === 'pending'
                        ? 'waiting'
                        : 'shareReceived'
                  )}
                </span>
              </div>
            ))}
          </section>
        )}
      </div>
    </Modal>
  )
}

/** Hands one version to a colleague, after showing exactly what leaves this computer. */
export function ShareArtifact({
  run,
  org,
  document: doc
}: Omit<Props, 'sid' | 'open'> & { document: DocumentVersion }) {
  const [shown, show] = useState(false)
  const scope = scopeOf(org)
  useEffect(() => show(false), [scope])
  return (
    <>
      <button data-id="shareArtifact" title={tr('shareVersion')} onClick={() => show(true)}>
        <Share2 />
        {tr('share')}
      </button>
      {shown && <ShareWindow {...{ run, org, doc }} close={() => show(false)} />}
    </>
  )
}
function ShareWindow({
  run,
  org,
  doc,
  close
}: {
  run: Run
  org: Snapshot['org']
  doc: DocumentVersion
  close: () => void
}) {
  const connected = isConnected(org)
  const [people, setPeople] = useState<People>()
  const [to, choose] = useState('')
  const [busy, wait] = useState(false)
  useEffect(() => {
    if (!connected) return
    let gone = false
    void run('directory', { command: { action: 'directory' } }).then((x) => {
      if (!gone) setPeople(x?.people.filter((p) => !p.revoked && p.id !== org?.self) ?? [])
    })
    return () => {
      gone = true
    }
  }, [])
  const target = people?.find((x) => x.id === to)
  function save() {
    const link = window.document.createElement('a')
    link.download = 'artifact.json'
    link.href = URL.createObjectURL(new Blob([JSON.stringify(doc)], { type: 'application/json' }))
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  async function send() {
    if (!org?.self || !target || busy) return
    wait(true)
    const id = crypto.randomUUID()
    const packet = {
      version: 1 as const,
      id,
      work: crypto.randomUUID(),
      from: org.self,
      goal: doc.title,
      progress: '',
      decisions: '',
      unresolved: '',
      files: '',
      agent: '',
      artifact: doc
    }
    const reply = await run('exchange', {
      command: { action: 'offer', id, to: target.id, approver: org.self, packet }
    })
    wait(false)
    if (!reply) return
    toast(tr('sharedCopy') + ' · ' + target.person, { kind: 'done' })
    close()
  }
  return (
    <Modal title={tr('shareVersion')} close={close} busy={busy} wide id="shareArtifactWindow">
      <div className="dialogForm">
        <div className="shareSheet">
          <header>
            <b className="clip grow">{doc.title}</b>
            <small>{formatOf(doc.language)}</small>
            <small className="versionTag">v{doc.version}</small>
          </header>
          <div className="sharePreview" tabIndex={0} role="group" aria-label={tr('preview')}>
            <ArtifactView language={doc.language} body={doc.body} />
          </div>
        </div>
        {connected && (
          <label className="field">
            {tr('handTo')}
            <select autoFocus disabled={busy || !people} value={to} onChange={(e) => choose(e.target.value)}>
              <option value="">{tr(people ? 'choosePerson' : 'loading')}</option>
              {people?.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.person}
                  {people.some((y) => y !== x && y.person === x.person) && ' · ' + x.id.slice(0, 8)}
                </option>
              ))}
            </select>
          </label>
        )}
        <footer className="modalFoot">
          <small className="grow">{tr(connected ? 'snapshotShare' : 'snapshotFile')}</small>
          <button data-id="exportArtifact" className={connected ? '' : 'primary'} onClick={save}>
            <Download />
            {tr('export')}
          </button>
          {connected && (
            <button className="primary" data-id="sendArtifact" disabled={!target || busy} onClick={send}>
              {busy ? <i className="spinner" /> : <Send />}
              {tr('send')}
            </button>
          )}
        </footer>
      </div>
    </Modal>
  )
}
