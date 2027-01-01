import {
  hubDetail,
  hubItem,
  type HubAnswer,
  type HubDetail,
  type HubList,
  type HubState
} from '../../shared/hub'
import { run } from './git'

const network = { timeout: 60000 }
const line = 'number,title,url,author,labels,updatedAt'
const lists: Record<HubList, string[]> = {
  reviews: ['pr', '--search', 'review-requested:@me'],
  mine: ['pr', '--author', '@me'],
  open: ['pr'],
  issues: ['issue']
}
/** Tells apart what the person can do something about. */
export function trouble(message: string): Exclude<HubState, 'ok'> {
  if (/no git remotes|known GitHub host|not a git repository/i.test(message)) return 'noRemote'
  if (/ENOENT|Missing executable/.test(message)) return 'noProgram'
  if (/gh auth login|HTTP 401|authentication token|not logged in/i.test(message)) return 'signedOut'
  if (/disabled issues/i.test(message)) return 'off'
  return 'failed'
}
/** Reads one list of a repository with the GitHub account that `gh` already uses. */
export async function readList(root: string, list: HubList): Promise<HubAnswer> {
  const [kind, ...filter] = lists[list]
  try {
    if (!(await run(root, 'git', ['--no-pager', 'remote'])).trim()) return { state: 'noRemote', items: [] }
    const answer = await run(
      root,
      'gh',
      [
        kind,
        'list',
        '--state',
        'open',
        '--limit',
        '50',
        ...filter,
        '--json',
        kind === 'pr' ? line + ',headRefName,baseRefName,isDraft,reviewDecision,statusCheckRollup' : line
      ],
      network
    )
    const rows = JSON.parse(answer) as unknown[]
    // One entry that cannot be read does not hide the others.
    return { state: 'ok', items: rows.flatMap((x) => hubItem.safeParse(x).data ?? []) }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    return { state: trouble(detail), items: [], detail: detail.trim().slice(0, 300) }
  }
}
export async function readItem(root: string, kind: 'issue' | 'pull', number: number): Promise<HubDetail> {
  const fields =
    'number,title,url,author,body,state' +
    (kind === 'pull'
      ? ',headRefOid,headRefName,baseRefName,isCrossRepository,changedFiles,additions,deletions'
      : '')
  const answer = await run(
    root,
    'gh',
    [kind === 'pull' ? 'pr' : 'issue', 'view', String(number), '--json', fields],
    network
  )
  return hubDetail.parse(JSON.parse(answer))
}
/** The remote that a pull request belongs to. A fork may have several. */
export async function remoteOf(root: string, url: string) {
  const [, owner, name] = new URL(url).pathname.toLowerCase().split('/')
  const rows = (await run(root, 'git', ['--no-pager', 'remote', '-v'])).split('\n')
  for (const row of rows) {
    const [remote, address = ''] = row.split(/\s+/)
    const place = address
      .toLowerCase()
      .replace(/\/+$/, '')
      .replace(/\.git$/, '')
    if (place.endsWith('/' + owner + '/' + name) || place.endsWith(':' + owner + '/' + name)) return remote
  }
  throw Error('No remote')
}
