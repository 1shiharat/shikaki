import { z } from 'zod'
import { createHash } from 'node:crypto'
import {
  initial,
  noRule,
  automatic,
  topic,
  type Rule,
  type Preference,
  preference,
  rule as replyRule
} from '../../core/inbox/rooms'
import type { Entry, Inbox, Review } from '../../shared/integrations/inbox'
import { discussion, type Discussion, prompt, destination, writers } from '../../shared/integrations/inbox'
import { channel, type Letter } from '../../shared/integrations/catalog'
import type { Origin } from '../../shared/integrations/mcp'
import { apis } from '../agents/api'
import { words } from '../agents/words'
import type { Payload } from '../../shared/ipc'
import type { Store } from '../context'
import { currentWork } from '../work/repository'
import type { AgentOptions } from '../../shared/model'
/** Where letters come from: the linked services, and the tools of servers. */
type Links = {
  list: () => Origin[]
  account: (id: string) => Origin
  read: (id: string) => Promise<Letter[]>
  send: ReturnType<typeof import('../integrations/accounts').connections>['send']
  /** The letters of the last reading are written down. */
  settle?: (id: string) => void
}
type Identity = Pick<ReturnType<typeof import('../organization/org').organization>, 'guard' | 'finish'>
const hash = (parts: string[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex')
const receiptSchema = z
  .object({
    automatic: z.boolean().optional(),
    at: z.number(),
    status: z.enum(['pending', 'sent', 'uncertain'])
  })
  .optional()
const writing =
  'You write replies for the person using this computer. Follow the JSON request and answer in the language of the message, unless the instruction says otherwise. Return only the text of the reply, ready to send, without a subject, notes or Markdown.'
const hourSchema = z.number().int().min(0).max(23)
const quietSchema = z.object({ start: hourSchema, end: hourSchema }).default({ start: 22, end: 7 })
export function inboxService(
  store: Store,
  links: Links,
  config: AgentOptions['config'],
  org: Identity,
  accountFor?: ReturnType<typeof import('../agents/accounts').accounts>['draft'],
  arrived?: (letter: Letter) => void
) {
  let pending: { review: Review; expires: number; signature: string } | undefined
  const signature = (a: Origin, m: Entry) =>
    hash([
      a.id,
      a.revision || '',
      m.id,
      m.recipient,
      m.sender,
      m.subject,
      m.body,
      m.preference.draft,
      m.rule.mode
    ])
  let restore: { token: string; sid: number; account: string; apply: () => void } | undefined
  const ask = words(org, accountFor)
  const paused = () => store.read('inboxPaused', false)
  const refreshing = new Map<string, Promise<void>>()
  const letters = (id: string): Letter[] => store.load('letters:' + id, channel.array().max(500).default([]))
  const prefix = (id: string) => 'inbox:' + id + ':'
  const prefs = (account: string, id: string) => prefix(account) + 'pref:' + hash([account, id])
  const ruleKey = (account: string, msg: Letter) =>
    prefix(account) + 'reply:' + hash([account, msg.sender, msg.recipient])
  const workLink = (account: string, id: string) => prefix(account) + 'work:' + hash([account, id])
  const receipt = (a: string, id: string) => prefix(a) + 'delivery:' + hash([a, id])
  const aliases = (a: string, msg: Letter) => prefix(a) + 'topic:' + hash([a, msg.sender, topic(msg.subject)])
  function entry(a: Origin, msg: Letter): Entry {
    const savedPreference = store.load(prefs(a.id, msg.id), preference.optional()) ?? {
      ...initial,
      read: !msg.unread
    }
    const rule: Rule = store.load(ruleKey(a.id, msg), replyRule.optional()) ?? noRule
    const label = savedPreference.topic || store.read(aliases(a.id, msg), '')
    const room = topic(label || msg.subject) || a.id + ':' + msg.id
    const saved = store.load(receipt(a.id, msg.id), receiptSchema)
    return {
      ...msg,
      workSession: store.load(workLink(a.id, msg.id), z.number().int().positive().optional()),
      account: a.id,
      room: a.organization + ':' + room,
      preference: { ...savedPreference, topic: label },
      rule,
      receipt: saved
    }
  }
  async function deliver(a: Origin, msg: Entry, text: string, automaticSend: boolean) {
    const id = receipt(a.id, msg.id)
    if (store.read(id) || !a.config.allowWrite || !msg.recipient) throw Error('Policy')
    const token = crypto.randomUUID()
    store.set(id, { at: Date.now(), status: 'pending', token, automatic: automaticSend })
    try {
      await links.send(a.id, msg.recipient, text, token, () => {
        const latest = entry(a, msg)
        return automaticSend
          ? !paused() &&
              !isQuiet() &&
              latest.rule.mode === 'auto' &&
              JSON.stringify(latest.rule) === JSON.stringify(msg.rule)
          : latest.preference.draft === text && ['auto', 'confirm'].includes(latest.rule.mode)
      })
      store.set(id, { at: Date.now(), status: 'sent', token, automatic: automaticSend })
      store.set(prefs(a.id, msg.id), { ...entry(a, msg).preference, stage: 'done', read: true, draft: '' })
    } catch {
      // Transport failure may mean an acknowledgment was lost. Never retry blindly.
      if (store.read(id))
        store.set(id, { at: Date.now(), status: 'uncertain', token, automatic: automaticSend })
      throw Error('Delivery uncertain')
    }
  }
  function isQuiet() {
    const quiet = store.load('quiet', quietSchema)
    const hour = new Date().getHours()
    return quiet.start < quiet.end
      ? hour >= quiet.start && hour < quiet.end
      : quiet.start !== quiet.end && (hour >= quiet.start || hour < quiet.end)
  }
  async function refresh(a: Origin, before: Letter[]) {
    const received = await links.read(a.id)
    if (links.account(a.id).revision !== a.revision) throw Error('Disconnected')
    const byId = new Map(before.map((m) => [m.id, m]))
    const incoming = new Map(received.map((m) => [m.id, m]))
    const fresh = [...incoming.values()].filter((m) => !byId.has(m.id))
    store.transaction(() => {
      for (const letter of incoming.values()) {
        byId.set(letter.id, letter)
        if (!letter.unread) {
          const key = prefs(a.id, letter.id)
          const saved = store.load(key, preference.optional())
          if (saved && !saved.read) store.set(key, { ...saved, read: true })
        }
      }
      store.set('letters:' + a.id, [...byId.values()].sort((x, y) => y.at - x.at).slice(0, 500))
      links.settle?.(a.id)
    })
    // The first round brings everything there is, and none of it just arrived.
    if (before.length) for (const letter of fresh) if (letter.unread) arrived?.(letter)
    for (const letter of fresh) {
      if (
        !before.length ||
        paused() ||
        isQuiet() ||
        !a.config.allowWrite ||
        links.account(a.id).revision !== a.revision
      )
        break
      const msg = entry(a, letter)
      const rule = ruleKey(a.id, msg)
      const enabled = store.read(rule + ':enabled', 0)
      if (
        !enabled ||
        letter.estimatedTime ||
        letter.at <= enabled ||
        letter.at > Date.now() ||
        !letter.unread ||
        !msg.sender.trim()
      )
        continue
      const key =
        prefix(a.id) +
        'limit:' +
        hash([msg.sender, msg.recipient]) +
        ':' +
        new Date().toISOString().slice(0, 10)
      const used = store.read(key, 0)
      if (!msg.receipt && automatic(msg, msg.rule, used)) {
        store.set(key, used + 1)
        await deliver(a, msg, msg.rule.template, true)
      }
    }
  }
  return async ({ command: c }: Payload<'inbox'>): Promise<Inbox> => {
    let sid: number | undefined
    let undo: string | undefined
    let review: Review | undefined
    let turns: Discussion | undefined
    if (c.action === 'cancelReply' && pending?.review.token === c.token) pending = undefined
    if (c.action === 'undoResume') {
      if (!restore || c.token !== restore.token || store.read('active') !== restore.sid)
        throw Error('File changed')
      links.account(restore.account)
      store.transaction(restore.apply)
      restore = undefined
    }
    if (c.action === 'pauseReplies') store.set('inboxPaused', c.paused)
    if (c.action === 'quiet') store.set('quiet', { start: c.start, end: c.end })
    if ('account' in c) {
      const a = links.account(c.account)
      const before = letters(a.id)
      if (c.action === 'refresh') {
        // One that began before signing in again reads with what is gone by now.
        const round = a.id + ':' + a.revision
        if (!refreshing.has(round))
          refreshing.set(
            round,
            refresh(a, before).finally(() => refreshing.delete(round))
          )
        await refreshing.get(round)
      } else {
        const letter = before.find((m) => m.id === c.id)
        if (!letter) throw Error('Missing message')
        const msg = entry(a, letter)
        const key = prefs(a.id, c.id)
        if (c.action === 'edit') {
          store.set(key, { ...c.preference, draft: msg.preference.draft })
          if (c.preference.topic !== msg.preference.topic)
            store.set(aliases(a.id, msg), c.preference.topic.trim())
        }
        if (c.action === 'saveDraft') {
          if (msg.receipt) throw Error('Policy')
          if (c.text !== msg.preference.draft) {
            if (pending?.review.account === a.id && pending.review.id === c.id) pending = undefined
            store.set(key, { ...msg.preference, draft: c.text })
          }
        }
        if (c.action === 'reviewReply') {
          if (
            msg.receipt ||
            a.config.service === 'mcp' ||
            !a.config.allowWrite ||
            !msg.recipient.trim() ||
            !msg.preference.draft.trim() ||
            !['confirm', 'auto'].includes(msg.rule.mode)
          )
            throw Error('Policy')
          review = {
            token: crypto.randomUUID(),
            account: a.id,
            id: msg.id,
            recipient: msg.recipient,
            text: msg.preference.draft,
            from: a.config.name,
            service: a.config.service,
            subject: msg.subject
          }
          pending = { review, expires: Date.now() + 300000, signature: signature(a, msg) }
        }
        if (c.action === 'rule') {
          if (
            c.rule?.mode === 'auto' &&
            (!a.config.allowWrite ||
              !msg.sender.trim() ||
              !msg.recipient.trim() ||
              !c.rule.condition.trim() ||
              !c.rule.template.trim() ||
              !c.rule.limit ||
              c.rule.recipient !== msg.recipient)
          )
            throw Error('Policy')
          store.transaction(() => {
            store.set(ruleKey(a.id, msg), c.rule)
            store.set(ruleKey(a.id, msg) + ':enabled', c.rule?.mode === 'auto' ? Date.now() : null)
          })
        }
        if (c.action === 'send') {
          if (
            !pending ||
            pending.review.token !== c.token ||
            pending.expires <= Date.now() ||
            signature(a, msg) !== pending.signature ||
            c.recipient !== msg.recipient ||
            c.text !== msg.preference.draft ||
            !['auto', 'confirm'].includes(msg.rule.mode)
          )
            throw Error('Policy')
          pending = undefined
          await deliver(a, msg, c.text, false)
        }
        if (c.action === 'resume') {
          const source = store.thread(c.sid)
          store.transaction(() => {
            const previous = msg.workSession
            const prior = previous ? store.thread(previous) : undefined
            if (previous && prior) {
              sid = previous
              store.run('update threads set archived=0,unread=0 where id=?', sid)
              store.set('active', sid)
            } else {
              sid = store.create(source.project, source.provider, msg.subject.slice(0, 90))
              const item = currentWork(store, sid)
              item.links.push({ kind: 'inbox', ref: hash([a.id, msg.id]) })
              store.set('work:' + sid, item)
              store.set(workLink(a.id, msg.id), sid)
            }
            const opened = sid
            const updated: Preference = { ...msg.preference, stage: 'running', read: true, snooze: 0 }
            store.set(key, updated)
            undo = crypto.randomUUID()
            restore = {
              token: undo,
              sid: opened,
              account: a.id,
              apply: () => {
                if (links.account(a.id).revision !== a.revision || !store.thread(source.id))
                  throw Error('File changed')
                if (store.get('select 1 from tasks where sid=?', opened) && !prior)
                  throw Error('File changed')
                if (!prior) {
                  if (
                    store.get('select 1 from messages where sid=?', opened) ||
                    currentWork(store, opened).revision
                  )
                    throw Error('File changed')
                  store.set(workLink(a.id, msg.id), null)
                  const work = currentWork(store, opened)
                  work.links = work.links.filter((link) => link.kind !== 'inbox')
                  store.set('work:' + opened, work)
                }
                store.run(
                  'update threads set archived=?,unread=? where id=?',
                  prior?.archived ?? 1,
                  prior?.unread ?? 0,
                  opened
                )
                const latest = entry(a, msg).preference
                if (latest.stage === 'running')
                  store.set(key, {
                    ...latest,
                    stage: msg.preference.stage,
                    read: msg.preference.read,
                    snooze: msg.preference.snooze
                  })
                store.set('active', source.id)
              }
            }
          })
        }
        const dialogKey = prefix(a.id) + 'dialog:' + hash([a.id, msg.id])
        if (c.action === 'discussion') turns = store.load(dialogKey, discussion)
        if (c.action === 'draft') {
          const local = c.provider === 'offline'
          const writer = Object.hasOwn(writers, c.provider) ? writers[c.provider] : undefined
          const body = prompt(msg, msg.rule.tone, c.instruction, msg.preference.draft)
          if (msg.receipt || msg.rule.mode === 'notify' || !c.instruction.trim()) throw Error('Policy')
          if (
            !local &&
            (c.localOnly ||
              !(writer || Object.hasOwn(apis, c.provider)) ||
              !c.consent ||
              c.consent.provider !== c.provider ||
              c.consent.model !== c.model ||
              c.consent.body !== body ||
              !(writer || c.model.trim()))
          )
            throw Error('Policy')
          const thread = { ...store.thread(c.sid), provider: c.provider, model: c.model }
          const approved = local
            ? {}
            : writer
              ? { url: writer }
              : (accountFor?.(thread).settings ?? config(c.provider))
          if (!local && (!approved.url || c.consent?.destination !== destination(approved.url, c.model)))
            throw Error('Policy')
          const { text: draft, report } = await ask(thread, { system: writing, body, config: () => approved })
          if (links.account(a.id).revision !== a.revision || !draft) throw Error('File changed')
          const latest: Preference = store.load(key, preference.optional()) ?? msg.preference
          if (latest.draft !== msg.preference.draft || store.load(receipt(a.id, msg.id), receiptSchema))
            throw Error('File changed')
          report()
          turns = [
            ...store.load(dialogKey, discussion),
            {
              provider: c.provider,
              model: c.model,
              instruction: c.instruction,
              answer: draft,
              at: Date.now()
            }
          ].slice(-6)
          store.transaction(() => {
            store.set(dialogKey, turns)
            store.set(key, { ...latest, draft, stage: 'reviewing' })
          })
        }
      }
    }
    // Each of them keeps 500 at most. One limit for all would let the events of one hide the letters of another.
    const items = links
      .list()
      .flatMap((a) => letters(a.id).map((m) => entry(a, m)))
      .sort((x, y) => y.at - x.at)
    return {
      items,
      undo,
      review,
      turns,
      paused: paused(),
      quiet: store.load('quiet', quietSchema),
      sid,
      digest: isQuiet()
        ? 0
        : items.filter((x) => !x.preference.read && x.preference.snooze <= Date.now()).length
    }
  }
}
