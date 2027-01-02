import { standIn } from './standIn'
import { trustedRoot } from '../storage/trust'
import { commandLine } from '../system/launch'
import { modelPath, hasEngine } from './offline'
import { install, specification } from './model'
import { choices, keepOffer, titles } from '../storage/choices'
import { readModels } from './modelList'
import { z } from 'zod'
type Output = { stdout: string; stderr: string }
import type { Store, Shell } from '../context'
import { inputs, type Payload } from '../../shared/ipc'
import * as fs from 'node:fs'
import { apis, endpoint } from './api.js'
import { loopback } from '../files/workspace.js'
import { commands, tui, acp } from '../../shared/catalog.js'
import { find } from './agents.js'
const exec = require('node:util').promisify(require('node:child_process').execFile)
/** These print their models without being asked anything else. */
const listing = ['antigravity', 'opencode']
function vault(s: Store) {
  const key = (encrypt: boolean, value: string): string =>
    value ? require('../platform.js').keyring(encrypt, value) : ''
  return { seal: (v: string) => key(true, v), unseal: (v: string) => key(false, v) }
}
const profile = z
  .object({
    url: z.string().optional(),
    secret: z.string().optional(),
    cmd: z.string().optional(),
    args: z.array(z.string()).optional()
  })
  .optional()
function settings({ s, win, dialog }: Shell) {
  const { seal, unseal } = vault(s),
    custom = ['ACP', 'MCP']
  const detect = () => Object.keys(commands).filter((k) => find(commands[k].split(' ')[0]))
  let detected = detect()
  const rescan = () => {
    detected = detect()
  }
  const providers = () => [
    ...detected.filter((k) => !tui[k]),
    ...custom.filter((k) => s.read(k)),
    ...Object.keys(apis),
    ...(require('./offline.js').available() ? ['offline'] : []),
    ...(standIn ? ['local'] : [])
  ]
  /** Can answer right away, the best first. */
  const ready = () => [
    ...detected.filter((k) => !tui[k]),
    ...Object.keys(apis).filter(answers),
    ...custom.filter((k) => s.read(k)),
    ...(require('./offline.js').available() ? ['offline'] : [])
  ]
  const saved = (key: string) => s.load(key, profile)
  /** A service on this computer needs no key, but the person has set it up. */
  const answers = (k: string) => {
    const known = saved(k)
    return !!known && (!!known.secret || loopback(known.url ?? ''))
  }
  const config = (k: string) => {
    const c = saved(k) ?? { url: apis[k] }
    return { ...c, key: unseal(c.secret || '') }
  }
  function saveModels(provider: string, models: string[]) {
    const picks = s.load('modelPicks', choices)
    if (models.length) picks[provider] = models
    else delete picks[provider]
    s.set('modelPicks', picks)
    return true
  }
  function summary() {
    const modelPicks = s.load('modelPicks', choices)
    const detectedModels = s.load('models', choices)
    return {
      providers: providers(),
      configured: Object.keys(apis).filter((k) => saved(k)?.secret),
      detected,
      terminal: detected,
      acp: Object.keys(acp),
      efforts: s.load('efforts', choices),
      apis: Object.fromEntries(Object.entries(apis).map(([k, v]) => [k, saved(k)?.url ?? v])),
      modelPicks,
      detectedModels,
      models: { ...detectedModels, ...modelPicks },
      modelNames: s.load('modelNames', titles),
      ready: ready(),
      recentModels: s.load('recentModels', choices),
      rpc: custom.map((k) => saved(k)?.cmd || '')
    }
  }
  const asked = new Map<string, { at: number; done: Promise<boolean> }>()
  /** Asks a program for its models, without a request and without a conversation. */
  function listModels(provider: string, every = 0): Promise<boolean> {
    if (!listing.includes(provider) || !detected.includes(provider)) return Promise.resolve(false)
    const last = asked.get(provider)
    if (last && Date.now() - last.at < every) return last.done
    const line = commandLine(find(commands[provider].split(' ')[0]), ['models'])
    const done = exec(line.file, line.args, {
      cwd: require('node:os').tmpdir(),
      // It asks its service, which takes some seconds.
      timeout: 30000,
      maxBuffer: 1000000,
      windowsHide: true,
      windowsVerbatimArguments: line.verbatim
    }).then(
      ({ stdout }: Output) => {
        const told = readModels(provider, stdout)
        keepOffer(s, provider, told)
        return !!told.models?.length
      },
      () => false
    )
    asked.set(provider, { at: Date.now(), done })
    // What did not work is tried again the next time.
    void done.then((ok: boolean) => ok || asked.delete(provider))
    return done
  }
  const actions = {
    listModels: [
      inputs.listModels,
      (p: Payload<'listModels'>) => listModels(p.provider, 10 * 60000)
    ] as const,
    installModel: [
      inputs.installModel,
      async (p: Payload<'installModel'>) => {
        if (!hasEngine) throw Error('Offline engine')
        if (p.source === 'import') {
          const selected = await dialog.showOpenDialog(win, {
            properties: ['openFile'],
            filters: [{ name: 'GGUF', extensions: ['gguf'] }]
          })
          if (selected.canceled) return
          await install(modelPath, specification, selected.filePaths[0])
        } else await install(modelPath, specification)
      }
    ] as const,
    cliModels: [inputs.cliModels, (p: Payload<'cliModels'>) => saveModels(p.provider, p.models)] as const,
    clearKey: [
      inputs.clearKey,
      (p: Payload<'clearKey'>) => {
        const old = saved(p.provider)
        if (old) s.set(p.provider, { ...old, secret: '' })
      }
    ] as const,
    configure: [
      inputs.configure,
      (p: Payload<'configure'>) => {
        const url = endpoint(p.url)
        if (new URL(url).searchParams.size && new URL(url).search !== '?alt=sse') throw Error('Query')
        const old = saved(p.provider)
        const secret = p.key ? seal(p.key) : old?.url === url ? old.secret : ''
        if (p.key && unseal(secret || '') !== p.key) throw Error('Key storage unavailable')
        s.set(p.provider, { url, secret })
        return saveModels(p.provider, p.models)
      }
    ] as const,
    rpc: [
      inputs.rpc,
      async (p: Payload<'rpc'>) => {
        const selected = await dialog.showOpenDialog(win, { properties: ['openFile'] })
        if (!selected.canceled)
          s.set(p.provider, { cmd: fs.realpathSync(selected.filePaths[0]), args: p.args })
      }
    ] as const,
    probe: [
      inputs.probe,
      async (p: Payload<'probe'>) => {
        const active = s.read('active', 0)
        if (!active) throw Error('Folder trust required')
        trustedRoot(s, s.thread(active).root)
        const cmd = find(commands[p.provider].split(' ')[0])
        const run = (args: string[]) => {
          const line = commandLine(cmd, args)
          return exec(line.file, line.args, {
            cwd: require('node:os').tmpdir(),
            timeout: 5000,
            maxBuffer: 100000,
            windowsHide: true,
            windowsVerbatimArguments: line.verbatim
          })
        }
        const v = await run(['--version'])
        const version = (v.stdout || v.stderr).trim().split('\n')[0].slice(0, 150)
        const auth = { codex: ['login', 'status'], claude: ['auth', 'status'], copilot: ['auth', 'status'] }[
          p.provider
        ]
        let status = auth
          ? await run(auth).then(
              ({ stdout, stderr }: Output) => {
                const value = stdout + stderr
                if (/not (logged|signed) in/i.test(value)) return false
                try {
                  const parsed = JSON.parse(stdout)
                  return parsed.loggedIn ?? parsed.authenticated ?? null
                } catch {
                  return /logged in|signed in|authenticated/i.test(value) ? true : null
                }
              },
              () => false
            )
          : null
        if (!auth) {
          const help = await run(['--help']).then(
            (v: { stdout: string; stderr: string }) => v.stdout + '\n' + v.stderr,
            () => ''
          )
          const match = help.match(/^\s*(?:\S+\s+)?(auth|login) status\b/m)
          if (match)
            status = await run([match[1], 'status']).then(
              ({ stdout, stderr }: Output) =>
                /not (logged|signed) in/i.test(stdout + stderr)
                  ? false
                  : /logged in|authenticated|signed in/i.test(stdout + stderr)
                    ? true
                    : null,
              () => null
            )
          if (/^\s*(?:\S+\s+)?models\s+list\b/m.test(help)) {
            const list = await run(['models', 'list']).catch(() => null)
            if (list) keepOffer(s, p.provider, readModels(p.provider, list.stdout))
          }
        }
        if (p.provider === 'antigravity') {
          if (!(await listModels(p.provider))) status = null
        } else await listModels(p.provider)
        return { version, status }
      }
    ] as const
  }
  return { actions, summary, config, providers, ready, rescan }
}
export { settings, vault }
