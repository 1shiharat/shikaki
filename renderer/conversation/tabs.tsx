import { Archive, Plus } from 'lucide-react'
import type { Run, Snapshot } from '../../shared/model'
import { tr } from '../i18n'
import { ProviderMark } from '../shell/providerMark'
import { StateMark } from '../sidebar/state'
import { threadState } from '../sidebar/rows'

/** Conversations that share the folder of the current one. */
export function ChatTabs({ snapshot, run, create }: { snapshot: Snapshot; run: Run; create: () => void }) {
  const current = snapshot.t!
  const list = snapshot.threads
    .filter((t) => !t.archived && t.project === current.project)
    .sort((a, b) => a.created - b.created || a.id - b.id)
  return (
    <div className="chatTabs" role="tablist" aria-label={tr('conversation')}>
      {list.map((t) => {
        const on = t.id === current.id
        const state = threadState(t, snapshot)
        return (
          <div
            key={t.id}
            className={'chatTab' + (on ? ' on' : '')}
            ref={(el) => {
              if (on) el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
            }}
          >
            <button
              role="tab"
              aria-selected={on}
              title={t.title || tr('new')}
              onClick={() => run('select', { sid: t.id })}
              onAuxClick={(e) => {
                if (e.button === 1) void run('organize', { sid: t.id, archived: true })
              }}
            >
              {state === 'done' || state === 'new' ? (
                <ProviderMark name={t.provider} />
              ) : (
                <StateMark state={state} />
              )}
              <span className="clip">{t.title || tr('new')}</span>
            </button>
            <button
              className="closeTab"
              tabIndex={-1}
              title={tr('archive')}
              onClick={() => run('organize', { sid: t.id, archived: true })}
            >
              <Archive />
            </button>
          </div>
        )
      })}
      <button className="iconButton" title={tr('new')} onClick={create}>
        <Plus />
      </button>
    </div>
  )
}
