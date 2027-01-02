import { useEffect, useRef, useState } from 'react'
import { ListPlus, Play, Plug } from 'lucide-react'
import { detailKey, rowsOf, type Fields } from '../../../core/inbox/reading'
import type { Args } from '../../../core/inbox/slots'
import type { Service } from '../../../shared/integrations/catalog'
import {
  sameReader,
  type LedgerRow,
  type Question,
  type Reader,
  type ToolRow,
  type Trial
} from '../../../shared/integrations/mcp'
import type { Fix } from '../../../shared/integrations/problems'
import type { Run, Snapshot } from '../../../shared/model'
import { tr } from '../../i18n'
import { Modal } from '../../shell/modal'
import { toast } from '../../shell/toast'
import { answered, ArgFields, ToolPick, toolTitle, Unmarked } from './args'
import { SnagCard, useAsk } from './ask'
import { EveryPick, WordsReader } from './finish'
import { Mapping, Samples, samplesOf } from './reply'
import { KeyField, ServerPick, StartServer } from './servers'

/** What is known already, from a connection that exists or from what an AI proposed. */
export type Start = {
  id?: string
  /** Its server or its tool is not what it was, so it has to be tried before it is saved again. */
  changed?: boolean
  name?: string
  question?: Question
  fields?: Fields
  every?: number
  reader?: Reader
  trial?: Trial
}
export type Place = {
  run: Run
  snapshot: Snapshot
  /** Opens the page where an AI is connected. */
  providers: () => void
  official: (service: Service) => void
}
type Props = Place & { start?: Start; done: (id: string, count?: number) => void; close: () => void }

/** From a server to a connection, one step under the other. Each step shows once the one before it is done. */
export function ToolForm({ run, snapshot, providers, official, start = {}, done }: Props) {
  const { ask, busy, snag, setSnag } = useAsk(run)
  const [rows, setRows] = useState<LedgerRow[]>()
  const [server, setServer] = useState<LedgerRow>()
  const [tools, setTools] = useState<ToolRow[]>()
  const [tool, setTool] = useState<string | undefined>(start.question?.tool)
  const [args, setArgs] = useState<Args>(start.question?.args ?? {})
  const [second, setSecond] = useState<{ tool?: string; args: Args } | undefined>(start.question?.detail)
  const [trial, setTrial] = useState<Trial | undefined>(start.trial)
  const [own, setOwn] = useState<Fields | undefined>(start.fields)
  /** Where the list stands for the second tool, which is asked about each of its items. */
  const [spot, setSpot] = useState(start.fields?.list ?? [])
  const [reader, setReader] = useState<Reader | undefined>(start.reader)
  const [name, setName] = useState(start.name ?? '')
  const [every, setEvery] = useState(start.every ?? 5)
  const [keying, giveKey] = useState(false)
  // What the samples belong to. Anything asked differently has to be tried again.
  const [tried, setTried] = useState(start.trial && JSON.stringify(start.question))
  const box = useRef<HTMLDivElement>(null)

  const open = async (row: LedgerRow) => {
    setServer(row)
    setTools(undefined)
    if (row.agreed) setTools((await ask({ do: 'tools', server: row.id }))?.tools)
  }
  const load = async (id?: string) => {
    const found = (await ask({ do: 'servers' }))?.servers
    setRows(found)
    const row = found?.find((x) => x.id === id)
    if (row) await open(row)
    else if (id) setServer(undefined)
  }
  useEffect(() => void load(start.question?.server), [])
  const choose = (row?: LedgerRow) => {
    pickTool()
    setSnag(undefined)
    giveKey(false)
    if (row) void open(row)
    else {
      setServer(undefined)
      setTools(undefined)
      if (!rows) void load()
    }
  }
  function pickTool(row?: ToolRow) {
    setTool(row?.name)
    setArgs({})
    setSecond(undefined)
    setTrial(undefined)
    setOwn(undefined)
    setSnag(undefined)
  }
  const current = tools?.find((x) => x.name === tool && x.mark !== 'writes')
  const detail = tools?.find((x) => x.name === second?.tool && x.mark !== 'writes')
  const ready =
    !!current &&
    answered(current.asks, args) &&
    (!second?.tool || (!!detail && answered(detail.asks, second.args) && uses(second.args)))
  const fitting = own && trial?.value !== undefined && rowsOf(trial.value, own.list)?.length
  const fields = fitting ? own : trial?.fields
  const question: Question | undefined = server &&
    current && {
      server: server.id,
      tool: current.name,
      args: args as Question['args'],
      ...(second?.tool && {
        detail: { tool: second.tool, args: second.args as Question['args'] },
        list: spot
      })
    }
  const asked = JSON.stringify(question)
  const warned = [current, detail].flatMap((x) => (x?.mark === 'unmarked' ? [x.name] : []))
  const fresh = !!trial && tried === asked
  const attempt = async () => {
    if (!question || !ready) return
    const reply = await ask({ do: 'try', question, warned })
    if (!reply?.trial) return
    setTrial(reply.trial)
    setTried(asked)
    requestAnimationFrame(() =>
      box.current
        ?.querySelector(':is([data-part=fields], [data-part=words])')
        ?.scrollIntoView({ block: 'start' })
    )
  }
  const samples = trial?.found ?? (trial?.value !== undefined && fields ? samplesOf(trial.value, fields) : [])
  const first = trial?.value !== undefined && fields ? rowsOf(trial.value, fields.list)?.[0] : undefined
  const wordsOnly = !!trial && trial.value === undefined
  const unsure = !!start.changed && !fresh
  const untouched = !!start.id && !start.changed && !trial && asked === JSON.stringify(start.question)
  const connectable =
    untouched || (fresh && !!fields && (wordsOnly ? !!trial.found : !!(fields.subject || fields.body)))
  const again = () => (server && !tools ? open(server) : attempt())
  const fix = (way: Fix) => {
    if (way === 'server') choose()
    else if (way === 'check') void load(server?.id)
    else if (way === 'tool') pickTool()
    else if (way === 'key') giveKey(true)
    else if (way === 'again') void again()
    else {
      setSnag(undefined)
      box.current?.querySelector<HTMLElement>('[data-part="args"] :is(input, select, button)')?.focus()
    }
  }
  const called = name.trim() || server?.name || ''
  const save = async () => {
    if (untouched && start.id) {
      if (await ask({ do: 'change', id: start.id, name: called, every })) done(start.id)
      return
    }
    if (!trial || !fields) return
    const reply = await ask({
      do: 'connect',
      trial: trial.trial,
      id: start.id,
      name: called,
      fields,
      every,
      reader: trial.reader
    })
    if (reply?.linked) done(reply.linked.id, reply.linked.count)
  }
  const changed = (next: () => void) => {
    setTrial(undefined)
    next()
  }
  return (
    <div className="dialogForm feedForm" ref={box}>
      <ServerPick
        {...{ ask, rows, setRows, choose }}
        sid={snapshot.t?.id}
        busy={busy === 'seen' || busy === 'bring'}
        chosen={server}
      />
      {server && !server.agreed && (
        <StartServer
          server={server}
          busy={busy === 'agree' || busy === 'tools'}
          start={async () => {
            const reply = await ask({ do: 'agree', server: server.id, print: server.print })
            setRows(reply?.servers ?? rows)
            const row = reply?.servers?.find((x) => x.id === server.id)
            if (row) await open(row)
          }}
        />
      )}
      {busy === 'tools' && server?.agreed && (
        <p className="quiet feedWait" role="status">
          <i className="spinner" />
          {tr('feedAsking')}
        </p>
      )}
      {tools && <ToolPick tools={tools} chosen={current?.name} choose={pickTool} />}
      {current && (
        <ArgFields
          key={current.name}
          asks={current.asks}
          args={args}
          change={(x) => changed(() => setArgs(x))}
        />
      )}
      {current && second && tools && (
        <>
          <ToolPick
            tools={tools.filter((x) => x.name !== current.name)}
            chosen={detail?.name}
            label={tr('feedDetail')}
            choose={(x) => {
              setSecond({ tool: x?.name, args: {} })
              setSpot(fields?.list ?? [])
              setOwn(undefined)
            }}
          />
          {detail && (
            <ArgFields
              key={detail.name}
              asks={detail.asks}
              args={second.args}
              item={without(first) ?? {}}
              change={(x) => setSecond({ tool: detail.name, args: x })}
            />
          )}
          <button
            type="button"
            className="quietButton unfoldLine"
            onClick={() => changed(() => setSecond(undefined))}
          >
            {tr('feedNoDetail')}
          </button>
        </>
      )}
      {current?.mark === 'unmarked' && !fresh && <Unmarked tool={current.name} />}
      {current && !fresh && (
        <div className="cardActions">
          <small className="grow">
            {tr('feedTryHelp')
              .replace('{server}', () => server?.name ?? '')
              .replace('{tool}', () => toolTitle(current))}
          </small>
          <button
            type="button"
            className={trial ? '' : 'primary'}
            data-id="tryTool"
            disabled={!ready || !!busy}
            onClick={() => void attempt()}
          >
            {busy === 'try' ? <i className="spinner" /> : <Play />}
            {tr('feedTry')}
          </button>
        </div>
      )}
      {snag && (
        <SnagCard
          snag={snag}
          name={server?.name ?? called}
          place={server?.place}
          busy={!!busy}
          {...{ fix, official }}
        />
      )}
      {keying && server && (
        <KeyField
          server={server}
          busy={busy === 'key'}
          drop={() => giveKey(false)}
          give={async (key, value) => {
            const reply = await ask({ do: 'key', server: server.id, name: key, value })
            if (!reply) return
            giveKey(false)
            setRows(reply.servers)
            const row = reply.servers?.find((x) => x.id === server.id)
            if (row) await open(row)
          }}
        />
      )}
      {trial && wordsOnly && (
        <WordsReader
          {...{ snapshot, run, providers, reader }}
          setReader={(by) => {
            setReader(by)
            // Another AI would get every answer, so it has to show what it makes of this one.
            if (trial.found && !sameReader(by, trial.reader)) setTrial({ ...trial, found: undefined })
          }}
          words={trial.words}
          busy={busy === 'read'}
          read={async (by) => {
            const reply = await ask({ do: 'read', trial: trial.trial, reader: by })
            if (reply?.trial) setTrial(reply.trial)
          }}
        />
      )}
      {trial && fields && !wordsOnly && (
        <section className="feedPart" data-part="fields">
          <h3>{tr('feedFields')}</h3>
          <Mapping
            value={trial.value}
            fields={fields}
            change={(next) => {
              setOwn(next)
              setSpot(next.list)
            }}
          />
          {!second && first && (
            <button
              type="button"
              className="quietButton unfoldLine"
              data-id="addDetail"
              onClick={() => setSecond({ args: {} })}
            >
              <ListPlus />
              {tr('feedAddDetail')}
            </button>
          )}
        </section>
      )}
      {trial && (!wordsOnly || trial.found) && (
        <section className="feedPart" data-part="samples">
          <h3>{tr('feedSamples')}</h3>
          <Samples rows={samples.slice(0, 3)} still />
        </section>
      )}
      {(start.id || (trial && (!wordsOnly || trial.found))) && (
        <div className="formPair">
          <label className="field">
            {tr('serverName')}
            <input
              name="feedName"
              maxLength={200}
              value={name}
              placeholder={server?.name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <EveryPick value={every} change={setEvery} />
        </div>
      )}
      <footer className="modalFoot">
        <small className="grow" data-id="saveNote">
          {tr(unsure ? 'feedTryFirst' : 'feedReadsOnly')}
        </small>
        <button
          type="button"
          className="primary"
          data-id="connectFeed"
          disabled={!connectable || !!busy}
          onClick={() => void save()}
        >
          {busy === 'connect' ? <i className="spinner" /> : <Plug />}
          {tr(start.id ? 'save' : 'connect')}
        </button>
      </footer>
    </div>
  )
}
/** The second tool has to be told which item is meant. */
const uses = (args: Args) => JSON.stringify(args).includes('"$item"')
const without = (row?: Record<string, unknown>) => {
  if (!row) return
  const { [detailKey]: _, ...rest } = row
  return rest
}
export function ToolDialog(props: Props) {
  return (
    <Modal title={tr('feedFromTools')} close={props.close} id="toolDialog" large>
      <ToolForm {...props} />
    </Modal>
  )
}
export const announceLinked = (count: number) =>
  toast(tr('linked') + ' · ' + tr('lettersRead').replace('{n}', String(count)), { kind: 'done' })
