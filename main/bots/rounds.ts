import { run } from '../git/git'
import type { Store } from '../context'

const day = 86_400_000
/** What happened lately in a folder, for a bot that looks around and may only read files. */
export async function lately(s: Store, root: string, placeOf: (root: string) => string) {
  const git = (...args: string[]) =>
    run(root, 'git', ['--no-pager', ...args])
      .then((x) => String(x).trimEnd())
      .catch(() => '')
  const [log, status] = await Promise.all([
    git('log', '--since=4.days', '-n', '20', '--date=short', '--format=%ad %an: %s'),
    git('status', '--short')
  ])
  const place = placeOf(root)
  const talks = s
    .all<{ title: string; root: string; updated: number; last: string | null; line: string | null }>(
      `select t.title,t.updated,p.root,
        (select role from messages where sid=t.id order by id desc limit 1) last,
        (select substr(body,1,400) from messages where sid=t.id and role='assistant' order by id desc limit 1) line
       from threads t join projects p on p.id=t.project
       where t.bot is null and t.origin is null and t.archived=0 and t.updated>? order by t.updated desc limit 40`,
      Date.now() - 7 * day
    )
    .filter((x) => x.last && placeOf(x.root) === place)
    .slice(0, 8)
  const lines = (title: string, text: string, most = 30) =>
    text && `${title}:\n${text.split('\n').slice(0, most).join('\n')}`
  return [
    'Today: ' + new Date().toLocaleString('sv').slice(0, 16),
    lines('Commits', log),
    lines('Changed and not committed', status),
    talks.length &&
      'Conversations with other agents:\n' +
        talks
          .map(
            (x) =>
              `- ${x.title} (${x.last === 'assistant' ? 'ended' : x.last}): ${(x.line ?? '').replace(/\s+/g, ' ').trim()}`
          )
          .join('\n')
  ]
    .filter(Boolean)
    .join('\n\n')
    .replace(/<(?=\/?\s*(event|shikaki))/gi, '‹')
}
