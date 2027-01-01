import { useRef, useState } from 'react'
import {
  BookmarkCheck,
  CircleDot,
  Download,
  Ellipsis,
  FileCheck2,
  FileDiff,
  GitPullRequest,
  Globe,
  Lightbulb,
  ListTree,
  PanelLeftOpen,
  PanelRight,
  Pencil,
  Pin,
  Play,
  Archive,
  Search,
  ShieldCheck,
  SquareTerminal,
  Wrench
} from 'lucide-react'
import type { Run, Snapshot, Thread } from '../../shared/model'
import type { Checkout } from '../../shared/worktree'
import { hasScreen } from '../../core/agents/ownScreen'
import { tr } from '../i18n'
import { PullMark, type Pull } from '../git/pull'
import { Modal } from '../shell/modal'
import { openMenu } from '../shell/menu'
import { keyLabel } from '../shell/tooltip'
import { Offers } from '../knowledge/offers'
import { useRunning } from '../work/commands'

export function Header({
  snapshot,
  thread,
  checkout,
  run,
  execute,
  keys,
  collapsed,
  areaOpen,
  pull,
  commands,
  jump,
  learn
}: {
  snapshot: Snapshot
  thread: Thread
  checkout?: Checkout
  run: Run
  execute: (key: string) => void
  keys: Record<string, string>
  collapsed: boolean
  areaOpen: boolean
  pull?: Pull
  /** Opens the registered commands below the button. */
  commands: (from: Element) => void
  jump: (id: number) => void
  /** Looks now for what should be remembered of the conversation. */
  learn: () => void
}) {
  const sid = thread.id
  const [renaming, setRenaming] = useState(false)
  const [outline, setOutline] = useState<{ id: number; label: string }[]>()
  const cancelled = useRef(false)
  const policy = snapshot.org?.policy
  const kept = snapshot.kept
  const began = snapshot.began
  const running = useRunning(sid)
  const limited = !!(policy?.providers?.length || policy?.models?.length)
  return (
    <header className="chatHeader">
      {collapsed && (
        <button
          className="iconButton"
          data-id="sidebar"
          data-keys={keyLabel(keys.sidebar)}
          title={tr('showSidebar')}
          onClick={() => execute('sidebar')}
        >
          <PanelLeftOpen />
        </button>
      )}
      <div className="chatTitle">
        {renaming ? (
          <input
            autoFocus
            aria-label={tr('title')}
            maxLength={160}
            defaultValue={thread.title}
            onFocus={(e) => e.target.select()}
            onBlur={(e) => {
              const title = e.target.value.trim()
              setRenaming(false)
              if (!cancelled.current && title && title !== thread.title) void run('organize', { sid, title })
            }}
            onKeyDown={(e) => {
              e.stopPropagation()
              if (e.nativeEvent.isComposing) return
              cancelled.current = e.key === 'Escape'
              if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
            }}
          />
        ) : (
          <button
            data-id="chatTitle"
            title={tr('rename')}
            onClick={() => {
              cancelled.current = false
              setRenaming(true)
            }}
          >
            <strong className="clip">{thread.title || tr('new')}</strong>
            <Pencil />
          </button>
        )}
        {began && (
          <button
            className="policyChip"
            data-id="began"
            title={'#' + began.number + ' ' + began.title}
            onClick={() => (began.kind === 'pull' ? execute('pull') : void run('link', { url: began.url }))}
          >
            {began.kind === 'pull' ? <GitPullRequest /> : <CircleDot />}
            <span>#{began.number}</span>
          </button>
        )}
        {limited && (
          <button
            className="policyChip"
            data-id="policyChip"
            title={
              tr('policy') +
              ' · ' +
              [...(policy?.providers || []).map(tr), ...(policy?.models || [])].slice(0, 8).join(', ')
            }
            onClick={() => execute('org')}
          >
            <ShieldCheck />
            <span className="clip">{snapshot.org?.name}</span>
          </button>
        )}
      </div>
      <div className="chatTools">
        {kept && (
          <Offers
            {...{ run, kept }}
            project={thread.project}
            showPlace={() => execute('place')}
            showOwn={() => execute('memory')}
          />
        )}
        {pull && (
          <button
            className="iconButton"
            data-id="pull"
            title={'#' + pull.number + ' ' + pull.title}
            onClick={() => execute('pull')}
          >
            <PullMark pr={pull} />
          </button>
        )}
        <button
          className="toolCount"
          data-id="git"
          data-keys={keyLabel(keys.git)}
          title={tr('changes')}
          onClick={() => execute('git')}
        >
          <FileDiff />
          {!!checkout?.changes && <b key={checkout.changes}>{checkout.changes}</b>}
        </button>
        <button
          className="iconButton"
          data-id="terminal"
          data-keys={keyLabel(keys.terminal)}
          title={tr('terminal')}
          onClick={() => execute('terminal')}
        >
          <SquareTerminal />
        </button>
        <button
          className="iconButton"
          data-id="commands"
          data-running={running.size > 0}
          title={tr('commandsTitle')}
          onClick={(e) => commands(e.currentTarget)}
        >
          <Play />
        </button>
        <button
          className="iconButton"
          data-id="preview"
          data-keys={keyLabel(keys.preview)}
          title={tr('browser')}
          onClick={() => execute('preview')}
        >
          <Globe />
        </button>
        <button
          className="iconButton"
          data-id="chatMenu"
          title={tr('actions')}
          onClick={(e) =>
            openMenu(e, [
              {
                label: tr('outline'),
                id: 'outline',
                icon: <ListTree />,
                run: () => void run('outline', { sid }).then((items) => setOutline(items || []))
              },
              {
                label: tr('searchChat'),
                id: 'search',
                icon: <Search />,
                hint: keyLabel(keys.search),
                run: () => execute('search')
              },
              '-',
              { label: tr('evidenceWork'), id: 'work', icon: <FileCheck2 />, run: () => execute('work') },
              { label: tr('library'), id: 'library', icon: <BookmarkCheck />, run: () => execute('library') },
              {
                label: tr('learnNow'),
                id: 'learnNow',
                icon: <Lightbulb />,
                disabled: !kept?.notices || !snapshot.messages.some((m) => m.role === 'assistant'),
                detail: kept?.notices ? undefined : tr('learnNot'),
                run: learn
              },
              hasScreen(thread.provider) && {
                label: tr(snapshot.own ? 'ownBack' : 'ownScreen'),
                id: 'ownScreen',
                icon: <SquareTerminal />,
                hint: keyLabel(keys.ownScreen),
                run: () => execute('ownScreen')
              },
              { label: tr('tools'), id: 'tools', icon: <Wrench />, run: () => execute('tools') },
              { label: tr('export'), id: 'export', icon: <Download />, run: () => execute('export') },
              '-',
              {
                label: tr(thread.pinned ? 'unpin' : 'pinned'),
                icon: <Pin />,
                run: () => void run('organize', { sid, pinned: !thread.pinned })
              },
              {
                label: tr('archive'),
                icon: <Archive />,
                run: () => void run('organize', { sid, archived: true })
              }
            ])
          }
        >
          <Ellipsis />
        </button>
        <span className="toolGap" />
        <button
          className="iconButton"
          data-id="files"
          data-keys={keyLabel(keys.files)}
          title={tr('workArea')}
          aria-pressed={areaOpen}
          onClick={() => execute('area')}
        >
          <PanelRight />
        </button>
      </div>
      {outline && (
        <Modal title={tr('outline')} close={() => setOutline(undefined)} id="outlineDialog">
          <div className="outlineList">
            {!outline.length && <p className="quiet">{tr('empty')}</p>}
            {outline.map((m) => (
              <button
                key={m.id}
                onClick={() => {
                  setOutline(undefined)
                  jump(m.id)
                }}
              >
                <span className="clip">{m.label}</span>
              </button>
            ))}
          </div>
        </Modal>
      )}
    </header>
  )
}
