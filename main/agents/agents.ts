import { claudeEvents } from './claude'
import { seesPictures } from '../../shared/attachments'
import { attached, lead, leavePictures } from './attached'
import { standIn } from './standIn'
import { claude } from './dialogue'
import type { Dialogues } from './residents'
import type { AgentOptions } from '../../shared/model'

import { launchAgent as spawn, executable, commandLine } from '../system/launch'
import * as fs from 'node:fs'
import * as path from 'node:path'
import { commands, acp, tui, unrestricted } from '../../shared/catalog.js'
import { ability } from '../../shared/abilities'
import { asksFirst, onlyReads } from './opencode'
import type { Start } from './rpc'
import { api, apis } from './api.js'
function find(cmd: string) {
  return executable(cmd)
}
function terminal(key: string, words = '') {
  if (!Object.hasOwn(commands, key)) throw Error('CLI')
  const [cmd, ...args] = (tui[key] || commands[key].split(' ')[0]).split(' ')
  // What begins with a dash would be read as an option.
  if (words.trim()) args.push(words.trim().replace(/^-/, ' -'))
  const line = commandLine(find(cmd), args)
  return [line.file, ...line.args]
}
// Only share concurrent reads. Later queries must see newly created files.
const listings = new Map<string, Promise<fs.Dirent[]>>()
function listRoot(root: string) {
  const current = listings.get(root)
  if (current) return current
  const listing = fs.promises.readdir(root, { withFileTypes: true }).finally(() => listings.delete(root))
  listings.set(root, listing)
  return listing
}
/** How a program that speaks ACP has to be started, so that it may do just what the person allowed. */
async function startOf(options: AgentOptions, program: string | undefined): Promise<Start> {
  const { thread: t, access, scheduled, sealed, tools, signal } = options
  if (t.provider !== 'opencode' || !program) return {}
  const place = { program, root: t.root, signal }
  if (access === 'read' || scheduled)
    return onlyReads(place, sealed ? [] : (tools?.list.map((x) => x.name) ?? []))
  return access === 'edit' ? asksFirst(place) : {}
}
async function agent(
  options: AgentOptions,
  live?: Dialogues
): Promise<import('../../shared/model').AgentResult> {
  const { thread: t, emit, signal, files, config } = options
  // Here it ends, whoever asked for it and whatever was overlooked on the way.
  if (unrestricted(t.provider) && !ability(t.provider).reads) {
    if (options.scheduled) throw Error('CLI cannot run scheduled tasks without read-only isolation')
    if (options.access === 'read') throw Error('CLI requires write access')
  }
  if (options.only && !ability(t.provider).only) throw Error('CLI cannot be held to these tools')
  const seen = seesPictures(t.provider)
  if (!seen) await leavePictures(options.ask, files?.filter((x) => x.mime) ?? [])
  const { body, images } = attached(options.body, seen ? files : files?.filter((x) => !x.mime))
  options = { ...options, body, images }
  if (t.provider === 'offline') return require('./offline.js').offline(options)
  if (t.provider.startsWith('@')) {
    emit(await options.plugin(t.provider, body))
    return {}
  }
  if (Object.hasOwn(apis, t.provider)) return api(options)
  if (Object.hasOwn(acp, t.provider) || ['ACP', 'MCP'].includes(t.provider)) {
    const [cmd, ...args] = acp[t.provider]?.split(' ') || []
    const launch = cmd ? { cmd: find(cmd), args } : config(t.provider)
    return require('./rpc.js').rpc(
      launch.cmd,
      launch.args,
      { ...options, mcp: t.provider === 'MCP' },
      await startOf(options, launch.cmd)
    )
  }
  if (['pi', 'amp', 'aider'].includes(t.provider)) {
    const args = ({ pi: ['-p'], amp: ['-x'], aider: ['--message'] } as Record<string, string[]>)[t.provider]!
    const child = spawn(
      find(t.provider)!,
      [...(t.model ? ['--model', t.model] : []), ...args, lead(options, true) + body],
      { cwd: t.root, signal }
    )
    child.stdin.end()
    let err = ''
    child.stderr.on('data', (s: Buffer) => (err = (err + s).slice(-500)))
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', emit)
    const code = await new Promise((ok, no) => {
      child.on('close', ok)
      child.on('error', no)
    })
    if (code !== 0) throw Error(err || String(code))
    return {}
  }
  if (t.provider === 'local') {
    if (!standIn) throw Error('No AI')
    const items = await listRoot(t.root)
    signal.throwIfAborted()
    const q = body === '*' ? '' : body.toLowerCase()
    let count = 0
    for (const f of items) {
      if (f.name.startsWith('.') || !f.name.toLowerCase().includes(q)) continue
      emit(f.name + (f.isDirectory() ? '/' : '') + '\n')
      if (++count === 150) break
    }
    return {}
  }
  const codex = t.provider === 'codex',
    cmd = find(commands[t.provider])
  if (!cmd) throw Error(t.provider)
  if (options.wordsOnly && codex) throw Error('CLI')
  // Nobody is there to answer a scheduled run or a draft, so those print one answer and end. A bot stays:
  // it needs its tools, and what it asks waits for the person. Codex can only be sealed that way.
  if (!options.wordsOnly && (!options.scheduled || options.tools || (codex && options.sealed))) {
    if (live && options.live) return live.run(options, cmd)
    if (!codex) return claude(options, cmd)
  }
  // This way of running Codex cannot work on a copy.
  const remote = codex && options.fork ? null : t.remote
  const mode = options.scheduled
    ? 'read-only'
    : { read: 'read-only', edit: 'workspace-write', full: 'danger-full-access' }[options.access]
  const args = codex
    ? [
        'exec',
        '--json',
        '--skip-git-repo-check',
        '--sandbox',
        mode,
        '-c',
        'approval_policy="never"',
        '-c',
        'features.fast_mode=false',
        '-c',
        'service_tier="default"',
        ...(t.effort ? ['-c', 'model_reasoning_effort="' + t.effort + '"'] : []),
        ...(t.model ? ['-m', t.model] : []),
        ...(remote ? ['resume', remote] : []),
        '-'
      ]
    : [
        '-p',
        ...(options.wordsOnly
          ? ['--no-session-persistence', '--system-prompt', options.wordsOnly]
          : ['--permission-mode', 'plan']),
        '--strict-mcp-config',
        '--disable-slash-commands',
        '--restricted',
        '--tools',
        options.wordsOnly ? '' : 'Read,Glob,Grep',
        '--verbose',
        '--output-format',
        'stream-json',
        '--include-partial-messages',
        ...(t.effort ? ['--effort', t.effort] : []),
        ...(t.model ? ['--model', t.model] : []),
        ...(remote ? ['--resume', remote, ...(options.fork ? ['--fork-session'] : [])] : [])
      ]
  const dir = images.length ? fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'images-')) : null
  const shown: string[] = []
  for (const [i, image] of images.entries()) {
    const file = path.join(dir!, i + '.' + image.mime!.split('/')[1])
    fs.writeFileSync(file, Buffer.from(image.data, 'base64'))
    shown.push('--image', file)
  }
  args.splice(1, 0, ...shown)
  const child = spawn(cmd, args, { cwd: t.root, signal, env: options.env })
  if (dir) child.on('close', () => fs.rmSync(dir, { recursive: true, force: true }))
  child.stdin.on('error', () => {})
  child.stdin.end(lead(options, !remote) + body)
  const result: import('../../shared/model').AgentResult = {}
  const printed = claudeEvents(options, result)
  let err = ''
  child.stderr.on('data', (d) => (err = (err + d).slice(-1500)))
  const finished = new Promise((resolve) => {
    child.on('error', (e) => resolve(e.message))
    child.on('close', (code) => resolve(code ?? 1))
  })
  for await (const line of require('node:readline').createInterface({ input: child.stdout })) {
    let o
    try {
      o = JSON.parse(line)
    } catch {
      continue
    }
    if (!codex) printed(o)
    if (o.thread_id) result.remote = o.thread_id
    if (codex && o.usage) result.usage = o.usage
    if (
      o.type === 'item.started' &&
      o.item?.id &&
      ['command_execution', 'collab_tool_call'].includes(o.item.type)
    )
      emit(JSON.stringify({ ...o.item, status: 'running' }), 'tool')
    if (o.type === 'item.completed') {
      if (o.item.type === 'agent_message') emit(o.item.text)
      else if (o.item.type === 'error') emit(o.item.message, 'failed')
      else
        emit(
          JSON.stringify(o.item),
          o.item.type === 'todo_list' ? 'plan' : o.item.type === 'file_change' ? 'diff' : 'tool'
        )
    }
    if (o.is_error) result.failed = true
    if (o.type === 'error' || o.is_error) err = o.message || o.result || err
  }
  const code = await finished
  if (code || result.failed) throw Error(err || String(code))
  return result
}
export { terminal, agent, find }
