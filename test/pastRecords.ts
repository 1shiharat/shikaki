const fs = require('node:fs') as typeof import('node:fs')
const path = require('node:path') as typeof import('node:path')

const ids = {
  hours: '11111111-0000-4000-8000-000000000001',
  gone: '11111111-0000-4000-8000-000000000002',
  nightly: '11111111-0000-4000-8000-000000000003',
  export: '22222222-0000-4000-8000-000000000001',
  heading: '22222222-0000-4000-8000-000000000002',
  older: '22222222-0000-4000-8000-000000000003'
}
/** Writes records the way Claude Code and Codex do, with everything that has to be left out. */
function pastRecords(home: string, folder: string) {
  const claude = path.join(home, '.claude')
  const codex = path.join(home, '.codex')
  const at = (minute: number) => new Date(Date.UTC(2026, 10, 2, 9, minute)).toISOString()
  const write = (file: string, rows: object[], minute: number, rest = '') => {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, rows.map((x) => JSON.stringify(x) + '\n').join('') + rest)
    fs.utimesSync(file, new Date(at(minute)), new Date(at(minute)))
    return file
  }
  const line = (cwd: string, entrypoint = 'cli') => {
    let last: string | null = null
    let n = 0
    return (type: string, content: unknown, extra: object = {}) => {
      const uuid = 'u' + ++n
      const row = {
        type,
        uuid,
        parentUuid: last,
        timestamp: at(n),
        cwd,
        entrypoint,
        gitBranch: 'main',
        message: { role: type, content },
        ...extra
      }
      last = uuid
      return row
    }
  }
  const text = (value: string) => [{ type: 'text', text: value }]
  const say = line(folder)
  const files: Record<string, string> = {}
  files.hours = write(
    path.join(claude, 'projects', 'orbit', ids.hours + '.jsonl'),
    [
      say('user', '<system-reminder>unspoken</system-reminder>', { isMeta: true }),
      say('user', '<command-name>/review</command-name><command-args>hours.js</command-args>'),
      say('assistant', [...text('It rounds down.'), { type: 'thinking', thinking: 'unspoken thought' }]),
      // Taken back later: the next request goes on from the answer before it.
      say('user', 'A request that was taken back', { uuid: 'aside' }),
      say('user', 'Add half hours <system-reminder>unspoken</system-reminder>', { parentUuid: 'u3' }),
      say('assistant', [
        {
          type: 'tool_use',
          id: 't1',
          name: 'Edit',
          input: { file_path: path.join(folder, 'hours.js'), old_string: '60', new_string: '30' }
        }
      ]),
      say('user', [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }]),
      say('assistant', text('Half hours work now.')),
      { type: 'ai-title', aiTitle: 'Half hours in the timesheet' }
    ],
    40,
    // The program may be writing the next line right now.
    '{"type":"assis'
  )
  const lost = line(path.join(home, 'Not here'))
  files.gone = write(
    path.join(claude, 'projects', 'lost', ids.gone + '.jsonl'),
    [lost('user', 'Name the colours'), lost('assistant', text('Pine and moss.'))],
    30
  )
  const nightly = line(folder, 'sdk-cli')
  files.nightly = write(
    path.join(claude, 'projects', 'orbit', ids.nightly + '.jsonl'),
    [nightly('user', 'Check the night build'), nightly('assistant', text('All green.'))],
    20
  )
  const rollout = (id: string, day: string, rows: object[], minute: number) =>
    write(
      path.join(codex, 'sessions', '2026', '11', day, `rollout-2026-11-${day}T09-00-00-${id}.jsonl`),
      rows,
      minute
    )
  const meta = (id: string, extra: object = {}) => ({
    timestamp: at(0),
    type: 'session_meta',
    payload: { id, cwd: folder, source: 'cli', git: { branch: 'export' }, ...extra }
  })
  const item = (value: object) => ({
    timestamp: at(1),
    type: 'event_msg',
    payload: { type: 'item_completed', item: value }
  })
  files.export = rollout(
    ids.export,
    '02',
    [
      meta(ids.export),
      item({
        type: 'UserMessage',
        id: 'a',
        content: [{ type: 'text', text: '# AGENTS.md instructions unspoken' }]
      }),
      item({ type: 'UserMessage', id: 'b', content: [{ type: 'text', text: 'Export as CSV' }] }),
      item({ type: 'Reasoning', id: 'c', summary: ['unspoken thought'] }),
      item({
        type: 'CommandExecution',
        id: 'd',
        command: ['/bin/zsh', '-lc', 'npm test'],
        exit_code: 0,
        status: 'completed',
        aggregated_output: 'passed'
      }),
      item({ type: 'AgentMessage', id: 'e', content: [{ type: 'text', text: 'The export is ready.' }] })
    ],
    35
  )
  const message = (role: string, value: string) => ({
    timestamp: at(2),
    type: 'response_item',
    payload: { type: 'message', role, content: [{ type: 'input_text', text: value }] }
  })
  files.heading = rollout(
    ids.heading,
    '01',
    [
      meta(ids.heading, { source: 'exec' }),
      message('user', '# Nightly report\nof the export'),
      message('assistant', 'Done.')
    ],
    10
  )
  files.older = rollout(
    ids.older,
    '01',
    [
      meta(ids.older),
      message('user', '<environment_context>unspoken</environment_context>'),
      message('user', 'Explain the queue'),
      message('assistant', 'It waits its turn.')
    ],
    5
  )
  fs.writeFileSync(
    path.join(codex, 'session_index.jsonl'),
    JSON.stringify({ id: ids.older, thread_name: 'How the queue works' }) + '\n'
  )
  return { claude, codex, files, ids }
}
module.exports = { pastRecords }
