import { Fragment, useCallback, useEffect, useState } from 'react'
import { CircleAlert, Inbox, MoreHorizontal, SlidersHorizontal, Unplug } from 'lucide-react'
import type { FeedRow, LedgerRow } from '../../../shared/integrations/mcp'
import { fixOf } from '../../../shared/integrations/problems'
import type { Run } from '../../../shared/model'
import { tr } from '../../i18n'
import { verify } from '../../shell/controls'
import { openMenu } from '../../shell/menu'
import { Modal } from '../../shell/modal'
import { ProviderMark } from '../../shell/providerMark'
import { toast } from '../../shell/toast'
import { SnagCard, useAsk } from './ask'
import { everyText } from './finish'
import { KeyField } from './servers'
import { ToolDialog, announceLinked, type Place, type Start } from './form'

/** The connections to tools, always as they are now. */
export function useFeeds(run: Run) {
  const [feeds, setFeeds] = useState<FeedRow[]>()
  const load = useCallback(async () => {
    const reply = await run('feeds', { command: { do: 'list' } })
    if (reply?.feeds) setFeeds(reply.feeds)
  }, [])
  useEffect(() => {
    void load()
    return window.shikaki.listen((...[kind]) => {
      if (kind === 'letters') void load()
    })
  }, [])
  return { feeds, load }
}
export const startOf = ({ id, name, every, reader, feed, trouble }: FeedRow): Start => ({
  id,
  changed: !!trouble && ['tool', 'check', 'server'].includes(fixOf(trouble.problem)),
  name,
  every,
  reader,
  fields: feed.fields,
  question: {
    server: feed.server,
    tool: feed.tool.name,
    args: feed.tool.args,
    ...(feed.detail && {
      detail: { tool: feed.detail.name, args: feed.detail.args },
      list: feed.fields.list
    })
  }
})
/** The connections to tools, below those to services. They only read. */
export function FeedRows({ feeds, load, ...place }: Place & { feeds: FeedRow[]; load: () => Promise<void> }) {
  const { run } = place
  const { ask } = useAsk(run)
  const [reading, read] = useState<string>()
  const [editing, edit] = useState<Start>()
  const [keying, giveKey] = useState<LedgerRow>()
  const check = async (x: FeedRow) => {
    read(x.id)
    const box = await window.shikaki
      .call('inbox', { command: { action: 'refresh', account: x.id } })
      // The row itself says what is wrong.
      .catch(() => undefined)
    if (box) announceLinked(box.items.filter((y) => y.account === x.id).length)
    await load()
    read(undefined)
  }
  const fix = async (x: FeedRow) => {
    const way = x.trouble && fixOf(x.trouble.problem)
    if (way === 'again') return check(x)
    if (way !== 'key') return edit(startOf(x))
    giveKey((await ask({ do: 'servers' }))?.servers?.find((y) => y.id === x.server.id))
  }
  const remove = async (x: FeedRow) => {
    const text = tr('unlinkHelp').replace('{name}', () => x.name)
    if (!(await verify(text, true, tr('unlink'), tr('cancelChoice'), true))) return
    if (!(await ask({ do: 'remove', id: x.id }))) return
    await load()
    toast(tr('unlinked'), { kind: 'done' })
  }
  return (
    <>
      {feeds.map((x) => {
        const actions = (e: React.MouseEvent) =>
          openMenu(e, [
            { label: tr('readNow'), id: 'readNow', icon: <Inbox />, run: () => void check(x) },
            {
              label: tr('feedAdjust'),
              id: 'adjust',
              icon: <SlidersHorizontal />,
              run: () => edit(startOf(x))
            },
            '-',
            {
              label: tr('unlink'),
              id: 'unlink',
              icon: <Unplug />,
              danger: true,
              run: () => void remove(x)
            }
          ])
        return (
          <Fragment key={x.id}>
            <article className="setting" data-feed={x.id} onContextMenu={actions}>
              <span className="settingIcon">
                <ProviderMark name="mcp" />
              </span>
              <span className="settingText">
                <b className="clip">{x.name}</b>
                <small className="clip" title={x.tool}>
                  {[x.server.name !== x.name && x.server.name, everyText(x.every)]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </span>
              {reading === x.id ? (
                <span className="stateTag" role="status">
                  <i className="spinner" />
                  {tr('trying')}
                </span>
              ) : x.trouble ? (
                <span className="stateTag dangerText">
                  <CircleAlert />
                  {tr('cannotRead')}
                </span>
              ) : (
                <span className="stateTag">{tr('readonly')}</span>
              )}
              <button className="iconButton" title={tr('more')} aria-haspopup="menu" onClick={actions}>
                <MoreHorizontal />
              </button>
            </article>
            {x.trouble && (
              <SnagCard
                snag={x.trouble}
                name={x.name}
                place={x.server.name}
                busy={reading === x.id}
                fix={() => void fix(x)}
                official={place.official}
              />
            )}
          </Fragment>
        )
      })}
      {editing && (
        <ToolDialog
          {...place}
          start={editing}
          close={() => edit(undefined)}
          done={(_, count) => {
            edit(undefined)
            if (count === undefined) toast(tr('saved'), { kind: 'done' })
            else announceLinked(count)
            void load()
          }}
        />
      )}
      {keying && (
        <Modal title={tr('feedGiveKey')} close={() => giveKey(undefined)} id="keyDialog">
          <div className="dialogForm">
            <KeyField
              server={keying}
              drop={() => giveKey(undefined)}
              give={async (name, value) => {
                if (!(await ask({ do: 'key', server: keying.id, name, value }))) return
                giveKey(undefined)
                const waiting = feeds.find((x) => x.server.id === keying.id)
                if (waiting) await check(waiting)
              }}
            />
          </div>
        </Modal>
      )}
    </>
  )
}
