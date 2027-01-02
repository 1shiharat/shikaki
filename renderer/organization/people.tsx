import { useState } from 'react'
import {
  ArrowRight,
  Building2,
  Check,
  Copy,
  FolderPlus,
  MoreHorizontal,
  Search,
  ShieldPlus,
  UserPlus,
  UserRoundX,
  UsersRound,
  X
} from 'lucide-react'
import type { Request } from '../../shared/ipc'
import type { DirectoryResult } from '../../shared/organization/directory'
import type { Report } from '../../shared/organization/report'
import { linkStart, onlyHere, readLink } from '../../shared/organization/invitation'
import { fmt, tr } from '../i18n'
import { Group, PageHead } from '../settings/parts'
import { verify } from '../shell/controls'
import { openMenu } from '../shell/menu'
import { Modal } from '../shell/modal'
import { toast } from '../shell/toast'
import { abilities, count, useDirectory, type OrgProps } from './data'
import { Face } from './figures'

type Person = DirectoryResult['people'][number]
type Command = Request<'directory'>['command']
const rights = ['use', 'invite', 'manage', 'read', 'publish', 'govern'] as const
const rightNames: Record<string, string> = {
  use: 'canUse',
  invite: 'canInvite',
  manage: 'canManage',
  read: 'canRead',
  publish: 'canPublish',
  govern: 'canGovern',
  audit: 'canAudit',
  administer: 'canAdminister'
}
const uuid = 36
type Window =
  | { kind: 'invite' }
  | { kind: 'edit'; ids: string[] }
  | { kind: 'retire'; person: Person }
  | { kind: 'unit' }
  | { kind: 'role' }

export function People(props: OrgProps & { report?: Report; reload: () => void }) {
  return abilities(props.org).gateway ? <Directory {...props} /> : <Devices {...props} />
}
function Directory({ org, run }: OrgProps) {
  const { can } = abilities(org)
  const { data, state, setData, reload } = useDirectory(run, true)
  const [unit, setUnit] = useState('')
  const [query, search] = useState('')
  const [chosen, choose] = useState<string[]>([])
  const [window, open] = useState<Window>()
  if (!data)
    return (
      <>
        <PageHead title={tr('people')} help={tr('peopleHelp')} />
        <div className="emptyCard" role="status">
          <p>{tr(state === 'failed' ? 'readFailed' : 'loading')}</p>
          {state === 'failed' && <button onClick={reload}>{tr('tryAgain')}</button>}
        </div>
      </>
    )
  const unitName = (id: string) => data.departments.find((x) => x.id === id)?.name ?? ''
  const roleName = (id: string) =>
    (id.length === uuid ? data.roles.find((x) => x.id === id)?.name : tr(id)) ?? id
  // Somebody in a team also belongs to the departments above it.
  const inside = (person: Person, id: string) =>
    !id || person.units.some((x) => data.departments.find((u) => u.id === x)?.path.includes(id))
  const words = query.trim().toLocaleLowerCase()
  const people = data.people
    .filter(
      (x) =>
        inside(x, unit) &&
        [x.person, roleName(x.access), ...x.units.map(unitName)].some((v) =>
          v.toLocaleLowerCase().includes(words)
        )
    )
    .sort((a, b) => Number(a.revoked) - Number(b.revoked) || a.person.localeCompare(b.person))
  const active = data.people.filter((x) => !x.revoked)
  const selectable = people.filter((x) => x.editable && !x.revoked && can('invite'))
  const picked = chosen.filter((id) => selectable.some((x) => x.id === id))
  /** Changes answer with nothing but success, so the list is read again. */
  async function send(command: Command) {
    const reply = await run('directory', { command })
    if (!reply) return
    const next = await run('directory', { command: { action: 'directory' } })
    if (next) setData(next)
    return reply
  }
  const toggle = (id: string) =>
    choose((old) => (old.includes(id) ? old.filter((x) => x !== id) : [...old, id]))
  const units = [...data.departments].sort((a, b) =>
    a.path.map(unitName).join('\u0000').localeCompare(b.path.map(unitName).join('\u0000'))
  )
  return (
    <>
      <PageHead title={tr('people')} help={tr(can('manage') || can('invite') ? 'peopleHelp' : 'peopleView')}>
        {can('invite') && (
          <button className="primary" data-id="invite" onClick={() => open({ kind: 'invite' })}>
            <UserPlus />
            {tr('invitePeople')}
          </button>
        )}
      </PageHead>
      <div className="peoplePage">
        <nav className="unitList" aria-label={tr('department')}>
          <button aria-current={!unit} onClick={() => setUnit('')}>
            <UsersRound />
            <span className="clip grow">{tr('everyone')}</span>
            <small>{active.length}</small>
          </button>
          {units.map((x) => (
            <button
              key={x.id}
              data-unit={x.id}
              aria-current={unit === x.id}
              style={{ paddingLeft: 10 + (x.path.length - 1) * 16 }}
              onClick={() => setUnit(unit === x.id ? '' : x.id)}
            >
              {x.kind === 'team' ? <UsersRound /> : <Building2 />}
              <span className="clip grow">{x.name}</span>
              <small>{active.filter((p) => inside(p, x.id)).length || ''}</small>
            </button>
          ))}
          {can('manage') && (
            <button className="addLine" data-id="addUnit" onClick={() => open({ kind: 'unit' })}>
              <FolderPlus />
              {tr('addUnit')}
            </button>
          )}
        </nav>
        <div className="peopleMain">
          <label className="sideSearch">
            <Search />
            <input
              type="search"
              placeholder={tr('findPerson')}
              aria-label={tr('findPerson')}
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          {picked.length > 0 && (
            <div className="pickedBar" role="status">
              <button className="iconButton" title={tr('clearPicked')} onClick={() => choose([])}>
                <X />
              </button>
              <span className="grow">{tr('pickedPeople').replace('{n}', String(picked.length))}</span>
              {picked.length < selectable.length && (
                <button className="quietButton" onClick={() => choose(selectable.map((x) => x.id))}>
                  {tr('pickAll')}
                </button>
              )}
              <button className="primary" onClick={() => open({ kind: 'edit', ids: picked })}>
                {tr('changeRoleUnit')}
              </button>
            </div>
          )}
          <ul className="people">
            {people.slice(0, 300).map((x) => {
              const editable = selectable.includes(x)
              const actions = (e: React.MouseEvent) =>
                openMenu(e, [
                  {
                    label: tr('changeRoleUnit'),
                    icon: <ShieldPlus />,
                    run: () => open({ kind: 'edit', ids: [x.id] })
                  },
                  '-',
                  {
                    label: tr('retire'),
                    icon: <UserRoundX />,
                    danger: true,
                    run: () => open({ kind: 'retire', person: x })
                  }
                ])
              return (
                <li
                  key={x.id}
                  data-revoked={x.revoked}
                  data-picked={picked.includes(x.id)}
                  onContextMenu={editable ? actions : undefined}
                >
                  {editable ? (
                    <label className="facePick">
                      <Face name={x.person} />
                      <input
                        type="checkbox"
                        data-person={x.id}
                        data-autosave
                        aria-label={x.person}
                        checked={picked.includes(x.id)}
                        onChange={() => toggle(x.id)}
                      />
                      <Check />
                    </label>
                  ) : (
                    <Face name={x.person} />
                  )}
                  <button
                    className="personText"
                    disabled={!editable}
                    onClick={() => open({ kind: 'edit', ids: [x.id] })}
                  >
                    <b className="clip">
                      {x.person}
                      {x.id === org.self && <small> {tr('you')}</small>}
                    </b>
                    <small className="clip">
                      {x.units
                        .map((id) =>
                          data.departments
                            .find((u) => u.id === id)
                            ?.path.map(unitName)
                            .join(' / ')
                        )
                        .join('、') || tr('noUnit')}
                    </small>
                  </button>
                  <span className="roleTag" data-role={x.revoked ? 'revoked' : x.access}>
                    {x.revoked ? tr('blocked') : roleName(x.access)}
                  </span>
                  {editable && (
                    <button className="iconButton" title={tr('more')} aria-haspopup="menu" onClick={actions}>
                      <MoreHorizontal />
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
          {!people.length && (
            <div className="emptyCard">
              <Search />
              <p>{tr('noPeople')}</p>
            </div>
          )}
        </div>
      </div>
      <Group
        title={tr('accessRole')}
        help={tr('rolesHelp')}
        action={
          can('administer') && (
            <button data-id="addRole" onClick={() => open({ kind: 'role' })}>
              <ShieldPlus />
              {tr('addRole')}
            </button>
          )
        }
      >
        {data.roles.map((x) => (
          <div key={x.id} className="roleRow">
            <b className="clip">{roleName(x.id)}</b>
            <span>
              {x.rights.map((right) => (
                <small key={right}>{tr(rightNames[right] ?? right)}</small>
              ))}
            </span>
            <small>{count(active.filter((p) => p.access === x.id).length)}</small>
          </div>
        ))}
      </Group>
      {window?.kind === 'invite' && (
        <Invite {...{ data, send, run, roleName, unitName, can }} unit={unit} close={() => open(undefined)} />
      )}
      {window?.kind === 'edit' && (
        <Edit
          {...{ data, send, roleName, unitName, can }}
          ids={window.ids}
          close={(done) => {
            open(undefined)
            if (done) choose([])
          }}
        />
      )}
      {window?.kind === 'retire' && (
        <Retire
          person={window.person}
          people={active}
          self={org.self}
          send={send}
          close={() => open(undefined)}
        />
      )}
      {window?.kind === 'unit' && (
        <AddUnit {...{ units, unitName, send }} parent={unit} close={() => open(undefined)} />
      )}
      {window?.kind === 'role' && <AddRole send={send} close={() => open(undefined)} />}
    </>
  )
}
type Common = {
  data: DirectoryResult
  send: (command: Command) => Promise<DirectoryResult | undefined>
  roleName: (id: string) => string
  unitName: (id: string) => string
  can: (right: string) => boolean
}
const grantable = ({ data, can }: Common) =>
  data.roles.filter((x) => x.id !== 'owner' && (x.id === 'member' || can('administer')))

function UnitPicks({
  data,
  unitName,
  value,
  change
}: Pick<Common, 'data' | 'unitName'> & { value: string[]; change: (ids: string[]) => void }) {
  if (!data.departments.length) return <p className="footnote">{tr('noUnitsYet')}</p>
  const places = data.departments
    .map((x) => ({ id: x.id, name: x.path.map(unitName).join(' / ') }))
    .sort((a, b) => a.name.localeCompare(b.name))
  return (
    <div className="chips" role="group" aria-label={tr('department')}>
      {places.map((x) => (
        <button
          type="button"
          key={x.id}
          aria-pressed={value.includes(x.id)}
          onClick={() => change(value.includes(x.id) ? value.filter((id) => id !== x.id) : [...value, x.id])}
        >
          {value.includes(x.id) && <Check />}
          {x.name}
        </button>
      ))}
    </div>
  )
}
/** The Gateway is called by an address that only works here. Others need one that leads to it as well. */
function Address({ save }: { save: (url: string) => Promise<void> }) {
  const [url, setUrl] = useState('')
  const [wrong, setWrong] = useState(false)
  const fits = /^https:\/\/[^\s?#@]+$/i.test(url.trim()) && URL.canParse(url.trim()) && !onlyHere(url.trim())
  return (
    <form
      className="nextStep addressStep"
      data-id="linkAddress"
      onSubmit={(e) => {
        e.preventDefault()
        if (fits) void save(url.trim())
        else setWrong(true)
      }}
    >
      <label className="field">
        {tr('addressForOthers')}
        <input
          name="address"
          data-autosave
          autoComplete="off"
          spellCheck={false}
          placeholder="https://"
          aria-invalid={wrong}
          aria-describedby="addressNote"
          value={url}
          onChange={(e) => {
            setUrl(e.target.value)
            setWrong(false)
          }}
        />
      </label>
      <button className="primary" disabled={!url.trim()}>
        {tr('addressMake')}
      </button>
      <small id="addressNote" role={wrong ? 'alert' : undefined}>
        {tr(wrong ? 'addressWrong' : 'addressWhy')}
      </small>
    </form>
  )
}
function Invite(props: Common & { run: OrgProps['run']; unit: string; close: () => void }) {
  const { data, send, run, roleName, unitName, unit, close } = props
  const [text, setText] = useState('')
  const [access, setAccess] = useState('member')
  const [units, setUnits] = useState(unit ? [unit] : [])
  const [days, setDays] = useState(7)
  const [seats, setSeats] = useState(1)
  const [busy, wait] = useState(false)
  const [links, setLinks] = useState<{ person: string; link: string }[]>()
  const [changing, change] = useState(false)
  const [copied, copy] = useState('')
  // Pasting a column from a spreadsheet works as well as typing one name a line.
  const names = [
    ...new Set(
      text
        .split(/\r?\n/)
        .map((x) => x.split(/[,\t]/)[0].trim())
        .filter(Boolean)
    )
  ]
  const take = async (code: string, key: string) => {
    await run('copy', { code })
    copy(key)
  }
  return (
    <Modal
      title={tr(links ? 'inviteReady' : 'invitePeople')}
      close={close}
      busy={busy}
      wide
      id="inviteDialog"
    >
      {links ? (
        <div className="dialogForm">
          <p>{tr('inviteReadyHelp')}</p>
          {(changing || !links[0]?.link.startsWith(linkStart)) && (
            <Address
              save={async (url) => {
                const codes = links.map((x) => readLink(x.link)?.code ?? x.link)
                const made = await run('linkAddress', { url, codes })
                if (!made) return
                setLinks(links.map((x, i) => ({ ...x, link: made[i] })))
                change(false)
              }}
            />
          )}
          <ul className="codeList">
            {links.map((x) => (
              <li key={x.link}>
                <Face name={x.person} />
                <b className="clip">{x.person}</b>
                <code className="clip grow">{x.link}</code>
                <button title={tr('copy')} className="iconButton" onClick={() => take(x.link, x.link)}>
                  {copied === x.link ? <Check /> : <Copy />}
                </button>
              </li>
            ))}
          </ul>
          <footer className="modalFoot">
            {!changing && links[0]?.link.startsWith(linkStart) && (
              <button className="quietButton" data-id="changeAddress" onClick={() => change(true)}>
                {tr('addressChange')}
              </button>
            )}
            <span className="grow" />
            <button onClick={() => take(links.map((x) => x.person + '\t' + x.link).join('\n'), 'all')}>
              {copied === 'all' ? <Check /> : <Copy />}
              {tr('copyAll')}
            </button>
            <button className="primary" onClick={close}>
              {tr('close')}
            </button>
          </footer>
        </div>
      ) : (
        <form
          className="dialogForm"
          onSubmit={async (e) => {
            e.preventDefault()
            wait(true)
            const entries = names.map((person) => ({ person, access, units, seats, ttl: days * 86400 }))
            const reply = await send({ action: 'bulk', entries })
            wait(false)
            if (reply) setLinks(reply.links.map((link, i) => ({ link, person: names[i] ?? '' })))
          }}
        >
          <label className="field">
            {tr('whoToInvite')}
            <textarea
              name="people"
              autoFocus
              required
              rows={3}
              placeholder={tr('whoToInviteHint')}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <div className="field">
            {tr('accessRole')}
            <div className="chips" role="radiogroup" aria-label={tr('accessRole')}>
              {grantable(props).map((x) => (
                <button
                  type="button"
                  role="radio"
                  key={x.id}
                  aria-checked={access === x.id}
                  onClick={() => setAccess(x.id)}
                >
                  {roleName(x.id)}
                </button>
              ))}
            </div>
            <small>
              {data.roles
                .find((x) => x.id === access)
                ?.rights.map((right) => tr(rightNames[right] ?? right))
                .join('、')}
            </small>
          </div>
          <div className="field">
            {tr('unitsOf')}
            <UnitPicks {...{ data, unitName }} value={units} change={setUnits} />
          </div>
          <div className="formPair">
            <div className="field">
              {tr('codeLasts')}
              <div className="segments" role="group" aria-label={tr('codeLasts')}>
                {[1, 7, 30].map((n) => (
                  <button type="button" key={n} aria-pressed={days === n} onClick={() => setDays(n)}>
                    {tr('daysN').replace('{n}', String(n))}
                  </button>
                ))}
              </div>
            </div>
            <label className="field">
              {tr('seatsPerCode')}
              <input
                type="number"
                min={1}
                max={500}
                value={seats}
                onChange={(e) => setSeats(Math.max(1, Math.min(500, Number(e.target.value) || 1)))}
              />
            </label>
          </div>
          <footer className="modalFoot">
            <small className="grow">{tr('codeStaysHere')}</small>
            <button type="button" onClick={close}>
              {tr('cancelChoice')}
            </button>
            <button className="primary" disabled={!names.length || busy}>
              {busy ? <i className="spinner" /> : <UserPlus />}
              {tr('makeCodes')}
              {names.length > 1 && ' · ' + names.length}
            </button>
          </footer>
        </form>
      )}
    </Modal>
  )
}
function Edit(props: Common & { ids: string[]; close: (done?: boolean) => void }) {
  const { data, send, roleName, unitName, ids, close } = props
  const people = data.people.filter((x) => ids.includes(x.id))
  const single = people.length === 1 ? people[0] : undefined
  const [access, setAccess] = useState(single?.access ?? '')
  const [units, setUnits] = useState<string[] | undefined>(single?.units)
  const [busy, wait] = useState(false)
  const same = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join()
  const role = access && people.some((x) => x.access !== access) ? access : undefined
  const moved = units && people.some((x) => !same(x.units, units)) ? units : undefined
  const place = (list: string[]) => list.map(unitName).join('、') || tr('noUnit')
  const roles = grantable(props)
  return (
    <Modal
      title={single ? single.person : tr('pickedPeople').replace('{n}', String(people.length))}
      close={() => close()}
      busy={busy}
      wide
      id="editPeople"
    >
      <form
        className="dialogForm"
        onSubmit={async (e) => {
          e.preventDefault()
          wait(true)
          const done = await send({ action: 'assign', ids, access: role, units: moved })
          wait(false)
          if (!done) return
          toast(tr('saved'), { kind: 'done' })
          close(true)
        }}
      >
        <div className="field">
          {tr('accessRole')}
          <div className="chips" role="radiogroup" aria-label={tr('accessRole')}>
            {!single && (
              <button type="button" role="radio" aria-checked={!access} onClick={() => setAccess('')}>
                {tr('noChange')}
              </button>
            )}
            {roles.map((x) => (
              <button
                type="button"
                role="radio"
                key={x.id}
                aria-checked={access === x.id}
                onClick={() => setAccess(x.id)}
              >
                {roleName(x.id)}
              </button>
            ))}
          </div>
          {access && (
            <small>
              {data.roles
                .find((x) => x.id === access)
                ?.rights.map((right) => tr(rightNames[right] ?? right))
                .join('、')}
            </small>
          )}
        </div>
        <div className="field">
          <span className="row">
            <span className="grow">{tr('unitsOf')}</span>
            {!single && (
              <label className="miniSwitch">
                <input
                  type="checkbox"
                  role="switch"
                  checked={!!units}
                  onChange={(e) => setUnits(e.target.checked ? [] : undefined)}
                />
                {tr('changeUnits')}
              </label>
            )}
          </span>
          {units && <UnitPicks {...{ data, unitName }} value={units} change={setUnits} />}
        </div>
        {(role || moved) && (
          <ul className="changeList" aria-label={tr('changes')}>
            {people.slice(0, 50).map((x) => (
              <li key={x.id}>
                <b className="clip">{x.person}</b>
                {role && role !== x.access && (
                  <span>
                    {roleName(x.access)} <ArrowRight /> <b>{roleName(role)}</b>
                  </span>
                )}
                {moved && !same(moved, x.units) && (
                  <span>
                    {place(x.units)} <ArrowRight /> <b>{place(moved)}</b>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        <footer className="modalFoot">
          <span className="grow" />
          <button type="button" onClick={() => close()}>
            {tr('cancelChoice')}
          </button>
          <button className="primary" data-id="saveMembers" disabled={busy || (!role && !moved)}>
            {busy && <i className="spinner" />}
            {tr('save')}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
function Retire({
  person,
  people,
  self,
  send,
  close
}: {
  person: Person
  people: Person[]
  self: string
  send: Common['send']
  close: () => void
}) {
  const others = people.filter((x) => x.id !== person.id)
  const [next, setNext] = useState(others.some((x) => x.id === self) ? self : (others[0]?.id ?? ''))
  const [busy, wait] = useState(false)
  return (
    <Modal
      title={tr('retireTitle').replace('{name}', person.person)}
      close={close}
      busy={busy}
      id="retireDialog"
    >
      <form
        className="dialogForm"
        onSubmit={async (e) => {
          e.preventDefault()
          wait(true)
          const done = await send({ action: 'retire', id: person.id, successor: next })
          wait(false)
          if (!done) return
          toast(tr('retired').replace('{name}', person.person), { kind: 'done' })
          close()
        }}
      >
        <p>{tr('retireHelp')}</p>
        <label className="field">
          {tr('successor')}
          <select autoFocus value={next} onChange={(e) => setNext(e.target.value)}>
            {others.map((x) => (
              <option key={x.id} value={x.id}>
                {x.person}
              </option>
            ))}
          </select>
        </label>
        <footer className="modalFoot">
          <span className="grow" />
          <button type="button" onClick={close}>
            {tr('cancelChoice')}
          </button>
          <button className="primary danger" data-id="confirmRetire" disabled={!next || busy}>
            {busy ? <i className="spinner" /> : <UserRoundX />}
            {tr('retire')}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
function AddUnit({
  units,
  unitName,
  parent,
  send,
  close
}: {
  units: DirectoryResult['departments']
  unitName: Common['unitName']
  parent: string
  send: Common['send']
  close: () => void
}) {
  const [name, setName] = useState('')
  const [kind, setKind] = useState<'department' | 'team'>('department')
  const open = units.filter((x) => x.kind !== 'team')
  const [above, setAbove] = useState(open.some((x) => x.id === parent) ? parent : '')
  const [busy, wait] = useState(false)
  return (
    <Modal title={tr('addUnit')} close={close} busy={busy} id="unitDialog">
      <form
        className="dialogForm"
        onSubmit={async (e) => {
          e.preventDefault()
          wait(true)
          const done = await send({ action: 'unit', name: name.trim(), kind, parent: above })
          wait(false)
          if (done) close()
        }}
      >
        <label className="field">
          {tr('itemName')}
          <input
            name="name"
            autoFocus
            required
            maxLength={128}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div className="formPair">
          <div className="field">
            {tr('unitKind')}
            <div className="segments" role="group" aria-label={tr('unitKind')}>
              {(['department', 'team'] as const).map((k) => (
                <button type="button" key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>
                  {tr(k)}
                </button>
              ))}
            </div>
          </div>
          <label className="field">
            {tr('unitAbove')}
            <select value={above} onChange={(e) => setAbove(e.target.value)}>
              <option value="">{tr('topLevel')}</option>
              {open.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.path.map(unitName).join(' / ')}
                </option>
              ))}
            </select>
          </label>
        </div>
        <footer className="modalFoot">
          <span className="grow" />
          <button type="button" onClick={close}>
            {tr('cancelChoice')}
          </button>
          <button className="primary" disabled={!name.trim() || busy}>
            {tr('addItem')}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
function AddRole({ send, close }: { send: Common['send']; close: () => void }) {
  const [name, setName] = useState('')
  const [list, setList] = useState<(typeof rights)[number][]>(['use'])
  const [busy, wait] = useState(false)
  return (
    <Modal title={tr('addRole')} close={close} busy={busy} id="roleDialog">
      <form
        className="dialogForm"
        onSubmit={async (e) => {
          e.preventDefault()
          wait(true)
          const done = await send({ action: 'role', name: name.trim(), rights: list })
          wait(false)
          if (done) close()
        }}
      >
        <label className="field">
          {tr('itemName')}
          <input
            name="role"
            autoFocus
            required
            maxLength={128}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <div className="field">
          {tr('roleCan')}
          <div className="checkList">
            {rights.map((right) => (
              <label key={right}>
                <input
                  type="checkbox"
                  checked={list.includes(right)}
                  onChange={() =>
                    setList(list.includes(right) ? list.filter((x) => x !== right) : [...list, right])
                  }
                />
                {tr(rightNames[right])}
              </label>
            ))}
          </div>
          <small>{tr('roleScope')}</small>
        </div>
        <footer className="modalFoot">
          <span className="grow" />
          <button type="button" onClick={close}>
            {tr('cancelChoice')}
          </button>
          <button className="primary" disabled={!name.trim() || busy}>
            {tr('addItem')}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
/** A directly connected database knows devices and a team name, nothing more. */
function Devices({ org, run, report, reload }: OrgProps & { report?: Report; reload: () => void }) {
  // The link on the page, and how to tell its invitation from the others in the list.
  const [{ code, invitee, known }, setCode] = useState({ code: '', invitee: '', known: [] as string[] })
  const [copied, copy] = useState(false)
  const roles = ['member', 'viewer', ...(org.access === 'owner' ? ['admin'] : [])]
  // Nobody revokes themselves. Tables from before do not say who that is, and leave owners alone.
  const revocable = (x: NonNullable<Report['devices']>[number]) =>
    org.access === 'owner' ? (x.access === 'owner' ? x.own === false : !x.own) : roles.includes(x.access)
  return (
    <>
      <PageHead title={tr('people')} help={tr('devicesHelp')} />
      <Group title={tr('invitePeople')}>
        <form
          className="inlineForm"
          onSubmit={async (e) => {
            e.preventDefault()
            const form = e.currentTarget
            const values = Object.fromEntries(new FormData(form)) as Request<'invite'>
            const next = await run('invite', values)
            if (!next) return
            const known = report?.invites?.map((x) => x.id) ?? []
            setCode({ code: next, invitee: values.person, known })
            copy(false)
            form.reset()
            reload()
          }}
        >
          <input name="person" data-autosave required placeholder={tr('person')} aria-label={tr('person')} />
          <input name="team" data-autosave placeholder={tr('team')} aria-label={tr('team')} />
          <select name="access" data-autosave aria-label={tr('accessRole')}>
            {roles.map((x) => (
              <option key={x} value={x}>
                {tr(x)}
              </option>
            ))}
          </select>
          <button className="primary">
            <UserPlus />
            {tr('makeCodes')}
          </button>
        </form>
        {code && (
          <div className="codeLine" role="status" data-id="inviteCode">
            <code className="clip grow">{code}</code>
            <button
              onClick={async () => {
                await run('copy', { code })
                copy(true)
              }}
            >
              {copied ? <Check /> : <Copy />}
              {tr('copy')}
            </button>
          </div>
        )}
        {code.startsWith('shikaki://') && <p className="groupNote">{tr('linkCare')}</p>}
      </Group>
      {!!report?.invites?.length && (
        <Group title={tr('openInvites')} help={tr('openInvitesHelp')} plain>
          <ul className="people" data-id="openInvites">
            {report.invites.slice(0, 300).map((x) => (
              <li key={x.id}>
                <Face name={x.person} />
                <span className="personText">
                  <b className="clip">{x.person || tr(x.access)}</b>
                  <small className="clip">
                    {[x.team, tr('linkUntil') + ' ' + fmt(Date.parse(x.expires))].filter(Boolean).join(' · ')}
                  </small>
                </span>
                <span className="roleTag" data-role={x.access}>
                  {tr(x.access)}
                </span>
                {(org.access === 'owner' || ['member', 'viewer'].includes(x.access)) && (
                  <button
                    className="quietButton dangerText"
                    data-id="withdraw"
                    onClick={async () => {
                      const ask = x.person + '\n' + tr('withdrawHelp')
                      if (!(await verify(ask, true, tr('withdraw'), tr('cancelChoice'), true))) return
                      // A link that no longer works is not offered for copying. Any other stays.
                      if (
                        (await run('withdrawInvite', { id: x.id })) &&
                        x.person === invitee &&
                        !known.includes(x.id)
                      )
                        setCode({ code: '', invitee: '', known: [] })
                      reload()
                    }}
                  >
                    {tr('withdraw')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </Group>
      )}
      <ul className="people" data-id="devices">
        {report?.devices?.slice(0, 300).map((x) => (
          <li key={x.id} data-revoked={x.revoked}>
            <Face name={x.person} />
            <span className="personText">
              <b className="clip">{x.person}</b>
              <small className="clip">
                {[x.own && tr('thisDevice'), x.team || tr('noUnit')].filter(Boolean).join(' · ')}
              </small>
            </span>
            <span className="roleTag" data-role={x.revoked ? 'revoked' : x.access}>
              {tr(x.revoked ? 'blocked' : x.access)}
            </span>
            {!x.revoked && revocable(x) && (
              <button
                className="quietButton dangerText"
                onClick={async () => {
                  if (
                    !(await verify(
                      x.person + '\n' + tr(x.access === 'owner' ? 'revokeOwnerHelp' : 'revokeHelp'),
                      true,
                      tr('revoke'),
                      tr('cancelChoice'),
                      true
                    ))
                  )
                    return
                  await run('revoke', { id: x.id })
                  reload()
                }}
              >
                {tr('revoke')}
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  )
}
