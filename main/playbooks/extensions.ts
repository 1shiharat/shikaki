import { z } from 'zod'
import { personalPlugin, installed as distributed } from './library'
import type { Thread } from '../../shared/model'
import type { Shell } from '../context'
import { inputs, type Payload } from '../../shared/ipc'
import { operation, theme, plugin } from '../../shared/ipc'
import * as fs from 'node:fs'
import { Worker } from 'node:worker_threads'
function transform(op: string, input: string) {
  operation.parse(op)
  return new Promise<string>((resolve, reject) => {
    const worker = new Worker(require.resolve('./transform.js'), {
      workerData: { op, input },
      resourceLimits: { maxOldGenerationSizeMb: 24 }
    })
    const timer = setTimeout(() => {
      worker.terminate()
      reject(Error('Timeout'))
    }, 1500)
    worker.once('message', resolve)
    worker.once('error', reject)
    worker.once('exit', () => {
      clearTimeout(timer)
      reject(Error('Worker'))
    })
  })
}
function extensions({ s, win, dialog, allowed }: Shell & { allowed: () => boolean }) {
  const safe =
    process.argv.includes('--safe-mode') || require('node:worker_threads').workerData?.safe === true
  type Manifest = ReturnType<typeof plugin.parse>
  const installed = (): Manifest[] =>
      s.load('plugins', z.array(z.unknown()).default([])).flatMap((p: unknown) => {
        const result = plugin.safeParse(p)
        return result.success ? [result.data] : []
      }),
    disabled = (): string[] => s.load('disabled', z.array(z.string()).default([])),
    enabled = () => {
      if (safe || !allowed()) return []
      const managed = distributed(s)
        .filter((item) => item.kind === 'plugins')
        .map((item) => plugin.parse(JSON.parse(item.body)))
      return [
        ...managed,
        ...installed().filter((x) => personalPlugin(s, x.name) && !managed.some((p) => p.name === x.name))
      ].filter((x) => !disabled().includes(x.name))
    }
  let pending: ReturnType<typeof plugin.parse> | null = null
  let file = ''
  function isolate(name: string) {
    s.set('disabled', [...new Set([...disabled(), name])])
  }
  function perform(name: string, k: 'tool' | 'provider', input: string) {
    const op = enabled().find((x) => x.name === name)?.[k]
    if (typeof op !== 'string') throw Error('Disabled')
    return transform(op, input).catch((e) => {
      if (!(op === 'json' && e instanceof SyntaxError)) isolate(name)
      throw e
    })
  }
  function stage(f: string, kind: string, name?: string) {
    pending = null
    const stat = fs.lstatSync(f)
    if (!stat.isFile() || stat.size > 64000) throw Error('64 KB')
    const value = JSON.parse(fs.readFileSync(f, 'utf8'))
    if (kind === 'theme') return theme.parse(value)
    const p = plugin.parse(value)
    if (name && name !== p.name) throw Error('Invalid input')
    if (p.schedule) require('../sessions/jobs.js').next(p.schedule, Date.now())
    file = f
    pending = p
    return p
  }
  const actions = {
    reread: [
      inputs.reread,
      (p: Payload<'reread'>) => {
        if (!allowed() || safe || !installed().some((x) => x.name === p.name)) throw Error('Disabled')
        try {
          return stage(s.read('source:' + p.name, ''), 'plugin', p.name)
        } catch (e) {
          isolate(p.name)
          throw e
        }
      }
    ] as const,
    withdraw: [
      inputs.withdraw,
      (p: Payload<'withdraw'>) => {
        pending = null
        const next = installed().flatMap((item) => {
          if (item.name !== p.name) return [item]
          const permissions = item.permissions.filter((x) => x !== p.permission)
          if (!permissions.length) {
            s.set('source:' + item.name, null)
            return []
          }
          const updated = { ...item, permissions }
          delete updated[p.permission]
          return [plugin.parse(updated)]
        })
        s.set('plugins', next)
      }
    ] as const,
    importJson: [
      inputs.importJson,
      async (p: Payload<'importJson'>) => {
        if (p.kind === 'plugin' && p.sample) {
          const samples = {
            Count: { permissions: ['tool', 'provider'], tool: 'count', provider: 'count' },
            Review: {
              permissions: ['panel', 'command'],
              panel: 'Review checklist · tests / documentation / compatibility',
              command: 'Review the following change for regressions.\n'
            },
            Daily: {
              permissions: ['schedule'],
              schedule: { kind: 'cron', expr: '0 9 * * 1-5', zone: 'Etc/UTC', body: 'README' }
            }
          }
          if (installed().some((x) => x.name === p.sample)) throw Error('Already installed')
          file = ''
          pending = plugin.parse({ name: p.sample, ...samples[p.sample] })
          return pending
        }
        const d = await dialog.showOpenDialog(win, {
          properties: ['openFile'],
          filters: [{ name: 'JSON', extensions: ['json'] }]
        })
        if (!d.canceled) {
          return stage(d.filePaths[0], p.kind)
        }
      }
    ] as const,
    exportTheme: [
      inputs.exportTheme,
      async (p: Payload<'exportTheme'>) => {
        const d = await dialog.showSaveDialog(win, { defaultPath: 'theme.json' })
        if (!d.canceled) fs.writeFileSync(d.filePath, JSON.stringify(p.theme, null, 2))
      }
    ] as const,
    reject: [
      inputs.reject,
      () => {
        pending = null
      }
    ] as const,
    enable: [
      inputs.enable,
      (p: Payload<'enable'>) => {
        if (!allowed() || safe || !installed().some((x) => x.name === p.name)) throw Error('Disabled')
        const names = disabled().filter((n) => n !== p.name)
        s.set('disabled', p.enabled ? names : [...names, p.name])
      }
    ] as const,
    approve: [
      inputs.approve,
      (p: Payload<'approve'>) => {
        if (!allowed() || safe || pending?.name !== p.name) throw Error('Disabled')
        s.set('source:' + p.name, file)
        s.set('plugins', [...installed().filter((x) => x.name !== p.name), pending])
        s.set(
          'disabled',
          disabled().filter((n) => n !== p.name)
        )
        pending = null
      }
    ] as const,
    remove: [
      inputs.remove,
      (p: Payload<'remove'>) => {
        s.set('source:' + p.name, null)
        s.set(
          'plugins',
          installed().filter((x) => x.name !== p.name)
        )
      }
    ] as const,
    transform: [inputs.transform, (p: Payload<'transform'>) => perform(p.name, 'tool', p.input)] as const
  }
  return {
    actions,
    summary: () => ({
      safe,
      blocked: !allowed(),
      disabled: disabled(),
      installed: installed().map((x) => x.name),
      grants: installed().map((x) => ({
        name: x.name,
        permissions: x.permissions,
        reload: !!s.read('source:' + x.name)
      })),
      plugins: enabled()
    }),
    providers: () =>
      enabled()
        .filter((p) => p.provider)
        .map((p) => '@' + p.name),
    resolve: (t: Thread) => {
      if (!t.provider.startsWith('@')) return
      const profile = enabled().find((p) => '@' + p.name === t.provider)?.provider
      if (!profile) throw Error('Disabled')
      if (typeof profile === 'object') {
        const value = plugin.parse(enabled().find((p) => '@' + p.name === t.provider)).provider
        if (value && typeof value === 'object') {
          t.provider = value.connection
          t.model = value.model
          t.remote = null
        }
      }
    },
    execute: (key: string, input: string) => perform(key.slice(1), 'provider', input)
  }
}
export { extensions, theme, plugin, transform }
