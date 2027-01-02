import {
  ArrowDown,
  ArrowUp,
  GitBranch,
  GitBranchPlus,
  GitPullRequest,
  Play,
  SquareTerminal
} from 'lucide-react'
import type { Snapshot, ThreadSummary } from '../../shared/model'
import type { Checkout } from '../../shared/worktree'
import { reviewsOf } from '../git/hubStore'
import { tr } from '../i18n'
import { preferencesStore as storage } from '../shell/preferences'
import { TreeMarkIcon } from '../sidebar/mark'
import { folderName, threadState, worst } from '../sidebar/rows'
import { StateMark } from '../sidebar/state'

export type Code = {
  /** Every worktree of the repository. None for a folder without Git. */
  trees: Checkout[]
  openTerminal: (sid: number) => void
  openHub: (project: number) => void
  newTree: (project: number) => void
  editCommands: (project: number) => void
  /** Begins an empty conversation. */
  create: (project: number) => void
}
export const treeName = (x: Checkout) =>
  storage.getItem(`alias:${x.project}`) || x.branch || folderName(x.root)
export function treesOf(list: Checkout[], project: number) {
  const own = list.find((x) => x.project === project)
  return own?.state === 'ready' ? list.filter((x) => x.repo === own.repo && x.state !== 'missing') : []
}
/** The tools of a repository, and where its work happens. */
export function PlaceCode({
  code: { trees, openTerminal, openHub, newTree, editCommands, create },
  project,
  threads,
  snapshot,
  select
}: {
  code: Code
  project: number
  threads: ThreadSummary[]
  snapshot: Snapshot
  select: (sid: number) => void
}) {
  const git = trees.length > 0
  const talks = (at: number) => threads.filter((t) => t.project === at).sort((a, b) => b.updated - a.updated)
  const [latest] = talks(project)
  const reviews = reviewsOf(project)
  return (
    <>
      <div className="placeTools" role="group" aria-label={tr('actions')}>
        {latest && (
          <button data-id="placeTerminal" onClick={() => openTerminal(latest.id)}>
            <SquareTerminal />
            {tr('terminal')}
          </button>
        )}
        {git && (
          <button data-id="placeHub" onClick={() => openHub(trees.find((x) => x.main)?.project ?? project)}>
            <GitPullRequest />
            {tr('hub')}
            {reviews > 0 && <b title={tr('hubReviews')}>{reviews}</b>}
          </button>
        )}
        {git && (
          <button data-id="placeNewTree" onClick={() => newTree(project)}>
            <GitBranchPlus />
            {tr('newWorktree')}
          </button>
        )}
        <button data-id="placeCommands" onClick={() => editCommands(project)}>
          <Play />
          {tr('cmdEdit')}
        </button>
      </div>
      {git && (
        <>
          <h2 className="sideLabel">{tr('tree')}</h2>
          <ul className="placeTalks placeTrees">
            {trees.map((x) => {
              const own = talks(x.project)
              const state = worst(own.map((t) => threadState(t, snapshot)))
              return (
                <li key={x.project}>
                  <button
                    data-tree={x.project}
                    title={x.root}
                    onClick={() => (own.length ? select(own[0].id) : create(x.project))}
                  >
                    <GitBranch />
                    <span className="grow">
                      <b className="clip">{treeName(x)}</b>
                      <small className="clip">{folderName(x.root)}</small>
                    </span>
                    <TreeMarkIcon mark={x.mark} />
                    {x.behind > 0 && (
                      <small className="syncCount">
                        <ArrowDown />
                        {x.behind}
                      </small>
                    )}
                    {x.ahead > 0 && (
                      <small className="syncCount">
                        <ArrowUp />
                        {x.ahead}
                      </small>
                    )}
                    {x.conflicts > 0 ? (
                      <small className="warnText">{tr('conflict')}</small>
                    ) : (
                      x.changes > 0 && <small>{tr('changes') + ' ' + x.changes}</small>
                    )}
                    {state !== 'done' && state !== 'new' && <StateMark state={state} />}
                  </button>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </>
  )
}
