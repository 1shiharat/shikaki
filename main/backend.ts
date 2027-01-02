import { preparation } from '../core/work/commands'
import { preparationKey } from './work/commands'
import { ability } from '../shared/abilities'
import { origin, originKey } from '../shared/hub'
import { introduction } from './sessions/guide'
import { pendingThread } from './organization/gate'
import { accounts as aiAccounts } from './agents/accounts'
import { work } from '../core/work/model'
import { openRooms } from '../core/inbox/rooms'
import type { Inbox } from '../shared/integrations/inbox'
import { choices } from './storage/choices'
import { simulate } from './policy/evaluate'
import { library, installed } from './playbooks/library'
import { inboxService } from './inbox/service'
import { connections } from './integrations/accounts'
import { linking } from './integrations/mcp/linking'
import { origins } from './integrations/mcp/origins'
import { talk } from './integrations/mcp/talk'
import { provenance } from './provenance/git'
import { workActions, recordRun } from './work/repository'
import { brief } from './work/brief'
import { words } from './agents/words'
import { workerData, parentPort } from 'node:worker_threads'
import { EventEmitter } from 'node:events'

import { inputs, type Payload, type Action } from '../shared/ipc'
import { recover, mirror } from './storage/recovery'
import { turns } from './git/turns'
import { runner } from './sessions/runner'
import { bots } from './bots/service'
import { agent } from './agents/agents'
import { bridged } from './agents/bridge'
import { dialogues } from './agents/residents'
import { serverBook } from './agents/servers'
import { vault } from './agents/settings'
import { updateProgram, versionOf } from './agents/versions'
import { sideWork } from './sessions/beside'
import { duty } from './sessions/duty'
import { talks as everyTalk } from './sessions/talks'
import { firstAI } from './sessions/firstAI'
import { standIn } from './agents/standIn'
import { nextWords } from './sessions/nextWords'
import { gitWords } from './git/gitWords'
import { past } from './sessions/past'
import { native } from './platform'
import { skillService } from './skills/service'
import { allowed, lends } from './browser/allowed'
import { pageTools } from './browser/tools'
import { joined } from './agents/toolbox'
import type { Bounds, RunPolicy } from './sessions/runner'
import type { Thread } from '../shared/model'
import { knowledge } from './knowledge/store'
import { tell } from './knowledge/tell'
import { collector } from './knowledge/collect'
import { keptFor, knowledgeActions } from './knowledge/actions'
import * as fs from 'node:fs'
import { dirname, join } from 'node:path'
import { voice } from './voice'
import { desk, nothing, Refused } from './network/desk'
const channel = parentPort!
function backend() {
  const { s, recovered } = recover(workerData.file)
  const win = new EventEmitter() as unknown as Electron.BrowserWindow
  const dialog = {
    showOpenDialog: (_: unknown, options: unknown) => native('open', options),
    showSaveDialog: (_: unknown, options: unknown) => native('save', options)
  } as Electron.Dialog
  /** A phone waits for news of the conversations. */
  let toPhones: (() => void) | undefined
  let tellWorking: (() => void) | undefined
  const events = (kind: string, value?: unknown) => {
    channel.postMessage({ event: kind, value })
    if (['refresh', 'chunk', 'finish'].includes(kind)) toPhones?.()
    if (kind === 'refresh') tellWorking?.()
  }
  const cfg = (require('./agents/settings.js') as typeof import('./agents/settings')).settings({
    s,
    win,
    dialog
  })
  const outside = serverBook(s, vault(s), events, () => sources.changed())
  const unlinked = new Map<number, string[]>()
  /** Programs that are being replaced right now. Requests to them wait. */
  const replacing = new Set<string>()
  const org = (require('./organization/org.js') as typeof import('./organization/org')).organization({
    s,
    events,
    dialog,
    win
  })
  const first = firstAI(s, () => {
    const allowed = org.policyNow().providers
    return allowed?.length ? cfg.ready().filter((x) => allowed.includes(x)) : cfg.ready()
  })
  s.start.pick = first.pick
  if (!standIn) first.refresh()
  const intro = introduction(s, org.guard)
  const identities = aiAccounts(s, () => org.policyNow(), cfg.config, undefined, {
    changed: () => events('refresh'),
    replaced: (uses, ends) => live.renewAll(uses, ends),
    beside: (uses) => live.beside(uses),
    usage: (sid) => live.usage(sid)
  })
  const sync = setInterval(org.sync, 30000)
  win.on('closed', () => clearInterval(sync))
  const jobs = (require('./sessions/jobs.js') as typeof import('./sessions/jobs')).jobs(s),
    ext = (require('./playbooks/extensions.js') as typeof import('./playbooks/extensions')).extensions({
      s,
      win,
      dialog,
      allowed: () => org.policyNow().plugins
    })
  // A change of destination must not redirect earlier messages or attachments.
  const pending = new Map<number, Payload<'provider'>>()
  const queued = (sid: number) => s.get(`select 1 from tasks where sid=? and ${unsent} limit 1`, sid)
  function applyModel(p: Payload<'provider'>) {
    // What one agent could not reach says nothing about the next one.
    if (s.thread(p.sid).provider !== p.provider) unlinked.delete(p.sid)
    if (p.model) {
      const recent = s.load('recentModels', choices)
      const models = new Set<string>([p.model, ...(recent[p.provider] || [])])
      s.set('recentModels', { ...recent, [p.provider]: [...models].slice(0, 12) })
    }
    if (!s.thread(p.sid).bot) first.remember(p)
    // Claude Code and Codex go on with a conversation in another model of theirs.
    const stays = s.thread(p.sid).provider === p.provider && ['claude', 'codex'].includes(p.provider)
    if (!stays) {
      void live.close(p.sid)
      s.set(roomKey(p.sid), null)
    }
    s.run(
      'update threads set provider=?,model=?,effort=?,remote=case when ? then remote end where id=?',
      p.provider,
      p.model,
      p.effort,
      +stays,
      p.sid
    )
    pending.delete(p.sid)
  }
  function settleModel(sid: number) {
    const p = pending.get(sid)
    if (!p || queued(sid) || own.is(sid)) return
    if ([...cfg.providers(), ...ext.providers()].includes(p.provider)) applyModel(p)
    else pending.delete(sid)
    events('refresh', sid)
  }
  mirror(s, workerData.file)
  const turnService = turns({ s, active: () => r.active })
  win.on('closed', () => turnService.close())
  const beside = sideWork(s, events)
  const duties = duty(s, events)
  const live = dialogues({
    ...beside,
    goal: duties.goal,
    timers: duties.timers,
    unlinked: (sid, names) => {
      if ((unlinked.get(sid) ?? []).join() === names.join()) return
      if (names.length) unlinked.set(sid, names)
      else unlinked.delete(sid)
      events('refresh', sid)
    },
    ended: (sid) => {
      unlinked.delete(sid)
      beside.ended(sid)
      duties.ended(sid)
    },
    woke: (sid) => r.wake(sid),
    room: (sid, room) => {
      s.set(roomKey(sid), room)
      events('refresh', sid)
    }
  })
  const base = knowledge(s)
  const learn = collector(s, base, {
    ask: words(org, identities.draft),
    busy: (sid) => r.busy(sid),
    events,
    config: cfg.config,
    // Tests cannot wait as long as a person rests.
    rest: Number(process.env.SHIKAKI_TEST_REST) || undefined
  })
  win.on('closed', learn.stop)
  const crew = bots(s, base, () => org.policyNow().schedule)
  const sites = allowed(s)
  const web = pageTools(sites, (work, signal) => native('page', work, signal))
  const given = new Map<number, boolean>()
  function browses(t: Thread, task: RunPolicy, bounds: Bounds) {
    if (bounds.tidy || !lends(t.provider, task, crew.of(t.id) && {}) || s.read('tutorial:' + t.id))
      return false
    // Another set of tools means another process, which would end what this one runs in the background.
    const on = live.busyBeside(t.id) ? (given.get(t.id) ?? sites.on()) : sites.on()
    given.set(t.id, on)
    return on
  }
  const packaged = __dirname.includes('app.asar')
  const ears = voice({
    file:
      (!packaged && process.env.SHIKAKI_TEST_EARS) ||
      join(packaged ? workerData.resources : join(__dirname, '..'), 'dictate'),
    events,
    busy: (sid) => r.busy(sid)
  })
  win.on('closed', ears.close)
  const premise = tell(s, base, crew.self)
  const own = ownScreen({
    s,
    events,
    place: dirname(workerData.file),
    live,
    duties,
    tied: (sid) => !!crew.of(sid) || crew.rooms.is(sid) || !!s.read('tutorial:' + sid),
    identities,
    guard: org.guard,
    premise,
    servers: outside.given,
    plugins: () => org.policyNow().plugins,
    runner: () => r,
    back: settleModel
  })
  let terms: { gone: () => Promise<void> } | undefined
  win.on('closed', own.close)
  const waiting = waitingFiles((sid) => !!s.get('select 1 from threads where id=?', sid), events)
  const skills = skillService(
    { s, win, dialog },
    {
      trash: (path) => native('trash', path),
      reveal: (path) => native('reveal', path),
      github:
        !packaged && process.env.SHIKAKI_TEST_GITHUB
          ? { api: process.env.SHIKAKI_TEST_GITHUB, raw: process.env.SHIKAKI_TEST_GITHUB + '/raw' }
          : undefined
    }
  )
  const r: ReturnType<typeof runner> = runner(s, events, {
    refused: waiting.back,
    live,
    premise,
    rests: (sid) =>
      crew.rests(sid) ||
      own.is(sid) ||
      (replacing.size > 0 && replacing.has(s.thread(sid).provider)) ||
      ['waiting', 'running'].includes(s.load(preparationKey(sid), preparation)?.state ?? ''),
    tools: (t, own, task, desk, bounds) => {
      const bot = crew.tools(t, own, bounds)
      const sets = bot ? [bot] : []
      return {
        sets: browses(t, task, bounds) ? [joined([...sets, web.tools(t, desk)]), ...sets] : sets,
        needed: !!bot
      }
    },
    servers: outside.given,
    left: (sid) => void web.done(sid),
    skills: skills.spell,
    given: skills.folder,
    errand: crew.routines.errand,
    bounds: crew.bounds,
    topic: (sid, body) => (/^\s*\//.test(body) ? '' : ears.note(sid)) + crew.topic(sid, body),
    passed: crew.handoffs.passed,
    goal: duties.goalOf,
    execute: (options) => {
      const { sid } = options.live!
      // The agents that stay tell this themselves.
      if (ability(options.thread.provider).tools === 'bridge') unlinked.delete(sid)
      return agent({ ...options, unreached: () => unlinked.set(sid, ['Shikaki']) }, live)
    },
    prepare: identities.prepare,
    config: cfg.config,
    plugin: ext.execute,
    resolveProfile: ext.resolve,
    guard: org.guard,
    turn: turnService.begin,
    finish: (info) => {
      if (info.state === 'done') recordRun(s, info.t, info.task.rules || org.policyNow(), info.task.skill)
      intro.finish(info)
      org.finish(info)
      jobs.finish(info)
      crew.routines.finish(info)
      crew.handoffs.finish(info)
      settleModel(info.task.sid)
      learn.finished(info)
      events('finish', info.task.sid)
    }
  })
  const leaving = new AbortController()
  win.on('closed', () => leaving.abort())
  /** What the agent of a conversation can reach now, or what its next request brings. */
  async function toolSources(sid: number): Promise<ToolSources> {
    const t = s.thread(sid)
    const rows = outside.actions.servers[1]()
    const none = (without: ToolSources['without']): ToolSources => ({ live: false, without, sources: [] })
    if (!['claude', 'codex', 'ACP'].includes(t.provider) && !cfg.summary().acp.includes(t.provider))
      return none('provider')
    if (accessOf(s, t) === 'read') return none('read')
    if (!org.policyNow().plugins) return none('rules')
    const known = await live.sources(sid)
    return {
      live: !!known,
      sources:
        known ??
        rows
          .filter((x) => x.on)
          .map((x) => {
            const strange = t.provider === 'codex' && x.sse
            return {
              name: x.name,
              state: strange ? 'off' : 'wait',
              trouble: strange ? 'SSE' : undefined,
              tools: [],
              own: true
            }
          })
    }
  }
  function tick() {
    try {
      r.resume()
      for (const sid of live.working()) {
        try {
          // The rules may have changed while something runs in the background.
          if (!r.active.has(sid)) org.guard(s.thread(sid), {})
        } catch {
          void live.close(sid)
        }
      }
      for (const sid of pending.keys()) if (!r.active.has(sid)) settleModel(sid)
      void crew.routines.watch()
      crew.rooms.resume()
      fetchLetters()
      fetchFeeds()
      const back = crew.items.wake()
      if (back.length) {
        events('refresh')
        events('back', back)
      }
      if (jobs.tick(Date.now(), crew.routines.idle)) {
        events('refresh')
        r.resume()
      }
    } catch {
      events('storageError')
    }
  }
  const clock = setInterval(tick, 3000)
  win.on('closed', () => clearInterval(clock))
  function choose(p: Payload<'provider'>) {
    const t = s.thread(p.sid)
    if (p.provider === t.provider && p.model === t.model && p.effort === t.effort) {
      pending.delete(p.sid)
      return
    }
    if (![...cfg.providers(), ...ext.providers()].includes(p.provider)) throw Error('provider')
    if (r.active.has(p.sid) || queued(p.sid) || own.is(p.sid)) pending.set(p.sid, p)
    else applyModel(p)
  }
  const phones = desk({
    s,
    r,
    events,
    bots: crew.views,
    handoffs: crew.handoffs.views,
    providers: () => [...cfg.providers(), ...ext.providers()],
    trusted: (root) => inspectFolder(s, root).accepted,
    mark: own.mark
  })
  toPhones = phones.changed
  let told = 0
  tellWorking = () => {
    if (told === r.active.size) return
    told = r.active.size
    channel.postMessage({ working: told })
  }
  /** The small window of this computer speaks like a phone, and may send pictures along. */
  const near = nothing()
  async function fromQuick({
    action,
    body,
    pictures
  }: {
    action: string
    body: unknown
    pictures: string[]
  }) {
    const files = pictures.map((x) => {
      const [prefix, data] = x.split(',')
      const mime = prefix.slice(5, -7)
      return { name: 'image.' + mime.split('/')[1], mime, data }
    })
    try {
      return { value: await phones.act(near, action, body, AbortSignal.timeout(60000), files) }
    } catch (e) {
      if (e instanceof Refused) return { refused: e.code }
      throw e
    }
  }
  const mobile = (require('./network/lan') as typeof import('./network/lan')).lan(
    phones,
    // Tests never open a door to the network.
    !packaged && process.env.SHIKAKI_TEST_LAN
      ? () => [{ address: '127.0.0.1', netmask: '255.0.0.0' }]
      : undefined
  )
  win.on('closed', mobile.stop)
  const accounts = connections(s, undefined, org.perform)
  const sources = origins(s, outside, accounts, words(org, identities.draft))
  const inbox = inboxService(s, sources.links, cfg.config, org, identities.draft, (letter) =>
    crew.routines.tell('letter', {
      title: letter.subject,
      from: letter.sender,
      text: letter.body,
      at: letter.at
    })
  )
  let fetched = Date.now()
  /** Letters are only fetched by themselves while a bot waits for them. */
  function fetchLetters() {
    if (Date.now() - fetched < 300_000 || !crew.routines.listens('letter')) return
    fetched = Date.now()
    for (const { id } of accounts.list())
      void messages({ command: { action: 'refresh', account: id } }).then(
        () => events('refresh'),
        // Without a connection the next round tries again.
        () => undefined
      )
  }
  const feeding = new Set<string>()
  /** What comes from servers of tools comes as often as the person said, whoever looks. */
  function fetchFeeds() {
    for (const { id } of sources.feeds.due()) {
      if (feeding.has(id)) continue
      feeding.add(id)
      void messages({ command: { action: 'refresh', account: id } })
        // Why it did not work is kept with the connection.
        .catch(() => undefined)
        .finally(() => {
          feeding.delete(id)
          events('refresh')
        })
    }
  }
  let accountSet: string | undefined
  let letters: Inbox['items'] = []
  const messages = async (payload: Payload<'inbox'>) => {
    const { command } = payload
    try {
      const view = await inbox(payload)
      letters = view.items
      return view
    } finally {
      if (command.action === 'refresh' && sources.feeds.has(command.account)) events('letters')
    }
  }
  const links = linking(outside, sources, async (id) => {
    const { items } = await messages({ command: { action: 'refresh', account: id } })
    return items.filter((x) => x.account === id).length
  })
  const linkTalk = talk(
    s,
    links,
    () => accounts.list().map(({ config: { name, service } }) => ({ name, service })),
    words(org, identities.draft),
    (value) => events('linkTalk', value)
  )
  async function unreadCount() {
    const current = sources.links
      .list()
      .map((a) => a.id)
      .join(',')
    if (accountSet !== current) {
      await messages({ command: { action: 'list' } })
      accountSet = current
    }
    return openRooms(letters, Date.now()).length
  }
  const actions = {
    library: [inputs.library, library({ s, win, dialog }, org.perform)] as const,
    skills: [inputs.skills, skills.command] as const,
    simulate: [inputs.simulate, (p: Payload<'simulate'>) => simulate(s, p)] as const,
    inbox: [inputs.inbox, messages] as const,
    connectors: [inputs.connectors, accounts.configure] as const,
    googleClient: [inputs.googleClient, accounts.google] as const,
    ...links.actions,
    ...linkTalk.actions,
    mobile: [inputs.mobile, mobile.manage] as const,
    ...ears.actions,
    provenance: [inputs.provenance, (p: Payload<'provenance'>) => provenance(s, p)] as const,
    ...workActions(s),
    brief: brief(s, turnService.list, words(org, identities.draft)),
    gitWords: gitWords(s, words(org, identities.draft), cfg.config),
    nextWords: nextWords(s, words(org, identities.draft), cfg.config, (sid) => r.busy(sid)),
    ...org.actions,
    ...cfg.actions,
    ...identities.actions,
    checkAI: [
      inputs.checkAI,
      (p: Payload<'checkAI'>) => {
        cfg.rescan()
        return identities.actions.checkAI[1](p)
      }
    ] as const,
    ...outside.actions,
    ...parkActions(s),
    toolSources: [inputs.toolSources, ({ sid }: Payload<'toolSources'>) => toolSources(sid)] as const,
    relink: [
      inputs.relink,
      async ({ sid, name }: Payload<'relink'>) => {
        await live.relink(sid, name)
        return toolSources(sid)
      }
    ] as const,
    programVersion: [
      inputs.programVersion,
      async ({ provider }: Payload<'programVersion'>) => {
        const found = await versionOf(provider)
        return found
          ? { version: found.version, latest: found.latest, behind: found.behind, words: found.words }
          : null
      }
    ] as const,
    updateProgram: [
      inputs.updateProgram,
      async ({ provider }: Payload<'updateProgram'>) => {
        const sids = s
          .all<{ id: number }>('select id from threads where provider=?', provider)
          .map((x) => x.id)
        if (replacing.has(provider) || own.any(sids) || sids.some((sid) => r.busy(sid)))
          throw Error('Program busy')
        replacing.add(provider)
        try {
          if (!(await live.rest(sids))) throw Error('Program busy')
          return await updateProgram(provider, leaving.signal)
        } finally {
          replacing.delete(provider)
          cfg.rescan()
          r.resume()
        }
      }
    ] as const,
    ...intro.actions(r.enqueue),
    ...beside.actions(live),
    ...duties.actions(live, r),
    ...past(s),
    ...knowledgeActions({ s, win, dialog }, base, learn),
    ...crew.actions({
      enqueue: r.enqueue,
      stop: r.stop,
      leave: r.leave,
      resume: r.resume,
      wake: r.wake,
      insert: r.insert,
      choose,
      available: cfg.providers,
      async save(name, text) {
        const { canceled, filePath } = await dialog.showSaveDialog(win, {
          defaultPath: name,
          filters: [{ name: 'JSON', extensions: ['json'] }]
        })
        if (canceled || !filePath) return false
        await fs.promises.writeFile(filePath, text, { mode: 0o600 })
        return true
      },
      async open(most) {
        const { canceled, filePaths } = await dialog.showOpenDialog(win, {
          properties: ['openFile'],
          filters: [{ name: 'JSON', extensions: ['json'] }]
        })
        if (canceled || !filePaths[0]) return
        const { size } = await fs.promises.stat(filePaths[0])
        if (size > most * 3) throw Error('Too large')
        return fs.promises.readFile(filePaths[0], 'utf8')
      }
    }),
    ...ext.actions,
    ...jobs.actions,
    ...sites.actions,
    schedule: [
      inputs.schedule,
      (p: Payload<'schedule'>) => {
        if (!org.policyNow().schedule) throw Error('Policy')
        return jobs.actions.schedule[1](p)
      }
    ] as const,
    answer: [
      inputs.answer,
      (p: Payload<'answer'>) => {
        const q = r.questions.get(p.sid)
        if (q?.id === p.id) q.done(p.value)
      }
    ] as const,
    trustFolder: [
      inputs.trustFolder,
      (p: Payload<'trustFolder'>) => trustFolder(s, s.thread(p.sid).root, p.identity)
    ] as const,
    folder: [
      inputs.folder,
      async () => {
        const res = await dialog.showOpenDialog(win, { properties: ['openDirectory'] })
        if (!res.canceled) return s.project(fs.realpathSync(res.filePaths[0]))
      }
    ] as const,
    draft: [inputs.draft, (p: Payload<'draft'>) => s.set('draft:' + p.sid, p.body)] as const,
    state: [
      inputs.state,
      async (p: Payload<'state'>) => {
        const current = p.sid || s.read('active', 0)
        // An AI can be connected while the conversation is open.
        if (current && !standIn && s.thread(current)?.provider === 'local') first.refresh(current)
        const t = current ? s.thread(current) : null,
          folderTrust = t ? inspectFolder(s, t.root) : undefined,
          nextModel = pending.get(current),
          settings = cfg.summary()
        function nextGate() {
          if (!t || !folderTrust?.accepted) return undefined
          const base = pendingThread(t, nextModel)
          if (!cfg.providers().includes(base.provider) && base.provider === 'local')
            return { allowed: false, approval: false, reasons: [{ code: 'ai' as const }] }
          const target = { ...base }
          if (target.provider === 'offline') target.model = require('./agents/offline.js').modelId
          if (target.provider.startsWith('@') && org.policyNow().plugins) {
            try {
              ext.resolve(target)
            } catch {
              return org.gate(base, { trustedPath: folderTrust.path })
            }
          }
          return org.gate(target, { trustedPath: folderTrust.path })
        }
        const talks = everyTalk(s, r).map(own.mark)
        const rooms = crew.rooms.views(talks)
        return {
          gate: nextGate(),
          guide: intro.summary(current),
          hasEngine: require('./agents/offline.js').hasEngine,
          canDictate: process.platform === 'darwin',
          bridged: bridged(),
          recovered,
          unlinked: unlinked.get(current),
          folderTrust,
          pendingModel: nextModel,
          draft: s.read('draft:' + current, ''),
          offlineModel: require('./agents/offline.js').available()
            ? require('./agents/offline.js').modelId
            : null,
          access: t ? accessOf(s, t) : 'read',
          beside: t ? beside.list(current) : [],
          room: (t?.remote && s.load(roomKey(current), savedRoom)) || undefined,
          ...(t ? duties.view(current) : { timers: [] }),
          approved: t ? s.load(ruleKey(current), approvedRules) : [],
          commands: t ? s.load(commandKey(t.root, t.provider), agentCommands) : [],
          traits: t ? s.load(traitKey(t.root, t.provider), agentTraits) : [],
          chosen: t ? s.load(chosenKey(current, t.provider), chosenTraits) : {},
          ...org.summary(current),
          focus: t ? s.load('work:' + t.id, work.optional()) : undefined,
          unread: await unreadCount(),
          kept: t ? keptFor(s, base, t, !!crew.of(t.id)) : undefined,
          distributionTheme: installed(s).find((v) => v.kind === 'theme')?.body,
          ...settings,
          ai: identities.summary(t, [...settings.providers, ...settings.terminal]),
          ...ext.summary(),
          providers: [...settings.providers, ...ext.providers()],
          ready: [...settings.ready, ...ext.providers()],
          ...(current ? jobs.history(current) : { jobs: [], runs: [] }),
          question: r.questions.has(current)
            ? { ...r.questions.get(current), done: undefined, free: undefined }
            : null,
          projects: s.all('select * from projects'),
          waiting: [...r.questions.keys()],
          threads: talks.filter((x) => !x.bot && !rooms.some((y) => y.id === x.id)),
          rooms,
          bots: crew.views(talks),
          handoffs: t ? crew.handoffs.views(current) : [],
          t,
          totals: t
            ? s.get(
                "select sum(json_extract(usage,'$.input')) as i,sum(json_extract(usage,'$.output')) as o from messages where sid=? and usage is not null",
                current
              )
            : {},
          messages: t ? s.history(current) : [],
          turns: t ? turnService.list(current) : [],
          running: [...r.active.keys()],
          own: own.view(current),
          began: (t && s.load(originKey(current), origin)) || undefined,
          preparing: (t && s.load(preparationKey(current), preparation)) || undefined,
          steers: !!t && r.steers(current),
          queue: s
            .all<{
              id: number
              sid: number
              body: string
              names: string
              skills: string
              state: string
              job: number | null
            }>(
              `select id,sid,body,state,job,(select json_group_array(json_extract(value,'$.name')) from json_each(tasks.files)) names,(select json_group_array(key) from json_each(tasks.files) where json_extract(value,'$.skill') is not null) skills from tasks where ${unsent} order by min(ready,0),id`
            )
            .map(({ names, skills, state, job, ...task }) => ({
              ...task,
              editing: state === 'editing' || state === 'heldEditing',
              held: state.startsWith('held'),
              told: r.steered.has(task.id),
              scheduled: job !== null,
              files: JSON.parse(names),
              skills: JSON.parse(skills)
            }))
        }
      }
    ] as const,
    organize: [
      inputs.organize,
      (p: Payload<'organize'>) => {
        s.run(
          'update threads set title=coalesce(?,title),pinned=coalesce(?,pinned),archived=coalesce(?,archived) where id=?',
          p.title ?? null,
          p.pinned == null ? null : +p.pinned,
          p.archived == null ? null : +p.archived,
          p.sid
        )
        if (p.archived && s.read('active', 0) === p.sid)
          s.set(
            'active',
            s.get(
              'select id from threads where archived=0 and bot is null and origin is null order by updated desc limit 1'
            )?.id ?? null
          )
      }
    ] as const,
    select: [
      inputs.select,
      ({ sid }: Payload<'select'>) => {
        if (s.thread(sid)) {
          if (!standIn) first.refresh(sid)
          s.set('active', sid)
          s.run('update threads set unread=0, archived=0 where id=?', sid)
        }
      }
    ] as const,
    create: [
      inputs.create,
      (p: Payload<'create'>) => {
        if (p.provider && ![...cfg.providers(), ...ext.providers()].includes(p.provider))
          throw Error('provider')
        return s.create(p.project, p.provider)
      }
    ] as const,
    access: [
      inputs.access,
      (p: Payload<'access'>) => {
        s.set(editKey(p.sid, s.thread(p.sid).provider), p.access)
        crew.chose(p.sid, { access: p.access })
        r.follow(p.sid, p.access)
      }
    ] as const,
    forget: [
      inputs.forget,
      async ({ sid }: Payload<'forget'>) => {
        s.set(ruleKey(sid), [])
        // The agent remembers the rules as well, for as long as it runs.
        await live.renew(sid)
      }
    ] as const,
    // An agent hears of it with the next request.
    trait: [
      inputs.trait,
      ({ sid, id, value }: Payload<'trait'>) => {
        const key = chosenKey(sid, s.thread(sid).provider)
        const { [id]: _old, ...rest } = s.load(key, chosenTraits)
        s.set(key, value ? { ...rest, [id]: value } : rest)
      }
    ] as const,
    provider: [
      inputs.provider,
      (p: Payload<'provider'>) => {
        crew.chose(p.sid, { provider: p.provider, model: p.model, effort: p.effort })
        choose(p)
      }
    ] as const,
    ...(require('./files/workspace.js') as typeof import('./files/workspace')).workspace({
      s,
      r,
      events,
      win,
      dialog,
      identities,
      guard: org.guard,
      providers: () => [...cfg.providers(), ...ext.providers()],
      give: crew.give,
      waiting,
      chosen: skills.given,
      own: (found) => {
        own.connect(found)
        terms = found
      }
    }),
    ...own.actions,
    ...turnService.actions,
    stop: [
      inputs.stop,
      (p: Payload<'stop'>) => (crew.rooms.is(p.sid) ? crew.rooms.stop : r.stop)(p.sid)
    ] as const
  }

  /** These change what a phone shows, but the window learns of it from its own answer. */
  const forPhones = new Set([
    'select',
    'organize',
    'tidy',
    'create',
    'send',
    'cancel',
    'revise',
    'access',
    'provider',
    'trustFolder',
    'bots',
    'answer'
  ])
  channel.on('message', async ({ id, action, value, quick, shutdown, wake, locked }) => {
    if (locked) return ears.locked()
    if (wake) {
      tick()
      return
    }
    if (shutdown) {
      win.emit('closed')
      for (const c of r.active.values()) c.abort()
      const end = Date.now() + 1600
      linkTalk.stop()
      await Promise.all([live.stop(), identities.close(), sources.servers.stop()])
      while (r.active.size && Date.now() < end) await new Promise((r) => setTimeout(r, 25))
      await terms?.gone()
      s.db.close()
      channel.postMessage({ closed: true })
      return
    }
    if (!id) return
    try {
      if (quick) return channel.postMessage({ id, value: await fromQuick(quick) })
      const fn = actions[action as keyof typeof actions][1] as (p: Payload<Action>) => unknown
      channel.postMessage({ id, value: await fn(value) })
      if (forPhones.has(action)) phones.changed()
    } catch (e) {
      channel.postMessage({ id, error: e instanceof Error ? e.message : String(e) })
    }
  })
  goOn(s, r.enqueue)
  void own.recover()
  tick()
  void org.sync()
  void turnService.pruneOnce()
  void skills.tidy().catch((e: unknown) => console.error(e))
  return actions
}
export type Backend = ReturnType<typeof backend>
backend()

import type { ToolSources } from '../shared/servers'
import { editKey } from '../shared/catalog'
import { waitingFiles } from './files/waiting'
import { goOn, parkActions } from './sessions/again'
import { ownScreen } from './sessions/ownScreen'
import { accessOf } from './policy/access'
import {
  agentCommands,
  agentTraits,
  approvedRules,
  chosenKey,
  chosenTraits,
  commandKey,
  roomKey,
  ruleKey,
  savedRoom,
  traitKey,
  unsent
} from './sessions/approved'

import { inspectFolder, trustFolder } from './storage/trust'
