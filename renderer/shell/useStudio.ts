import { useEffect, useRef, useState } from 'react'
import type { Snapshot } from '../../shared/model'
import type { Action, Reply, Request } from '../../shared/ipc'
import { tr } from '../i18n'
import { toast } from './toast'
const { call, listen } = window.shikaki

/** Reading these never changes what the conversation shows. */
const reads: ReadonlySet<Action> = new Set<Action>([
  'reading',
  'skills',
  'showFile',
  'openOutside',
  'saveCopy',
  'mobile',
  'terminal',
  'terminals',
  'commands',
  'hub',
  'hubItem',
  'saveCommands',
  'runCommand',
  'copy',
  'list',
  'lookup',
  'read',
  'image',
  'history',
  'jump',
  'patch',
  'gitWords',
  'fileStory',
  'storyPatch',
  'lineStory',
  'prTalk',
  'answerThread',
  'settleThread',
  'sendNotes',
  'failedLog',
  'servers',
  'addServers',
  'serverPlan',
  'editServer',
  'switchServer',
  'dropServer',
  'seenServers',
  'takeServers',
  'toolSources',
  'relink',
  'programVersion',
  'updateProgram',
  'park',
  'placeText',
  'memoryDrafts',
  'pr',
  'prDiff',
  'changes',
  'stage',
  'discard',
  'sync',
  'changePR',
  'reviewPR',
  'openPR',
  'checkouts',
  'treeOptions',
  'commits',
  'treeReview',
  'comparison',
  'search',
  'outline',
  'due',
  'ports',
  'paste',
  'reference',
  'preview',
  'navigate',
  'browse',
  'findPage',
  'link',
  'googleClient',
  'founding',
  'invitation',
  'openedLink',
  'attach',
  'export',
  'transform',
  'fullPath',
  'fileHistory',
  'newNote',
  'keepPicture',
  'trash'
])
/** What to say once the request has really succeeded. */
const confirmed: Partial<Record<Action, string>> = {
  policy: 'saved',
  allocate: 'saved',
  privacy: 'saved',
  configure: 'saved',
  cliModels: 'saved',
  rpc: 'saved',
  schedule: 'saved',
  saveCommands: 'saved',
  approve: 'added',
  remove: 'removed'
}
export function explain(text: string) {
  if (/SQLITE_FULL|disk is full|ENOSPC/i.test(text)) return tr('storageError')
  if (/timed? ?out|ETIMEDOUT/i.test(text)) return tr('timedOut')
  if (/EACCES|EPERM|permission denied|Forbidden|Disabled|\b403\b/i.test(text)) return tr('denied')
  if (/fetch failed|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN/i.test(text)) return tr('unreachable')
  const known = {
    'Saved meanwhile': 'skillMeanwhile',
    'Same name': 'skillSameName',
    'SKILL.md is no plain text': 'skillNoText',
    'Too many files': 'skillTooMany',
    'no SKILL.md in it': 'skillNoMain',
    'Error: SKILL.md': 'skillNeedsMain',
    'Error: Path': 'skillPathWrong',
    'points outside of itself': 'skillArchiveOut',
    'archive cannot be read': 'skillArchiveBad',
    'archive is encrypted': 'skillArchiveLocked',
    'no address of GitHub': 'skillNotGitHub',
    'GitHub asks to wait': 'skillGitHubWait',
    'repository is too large': 'skillRepoLarge',
    'No such repository': 'skillRepoNone',
    'Look at it once more': 'skillLookAgain',
    'skills are too long for this AI': 'skillTooLong',
    'no such skill any more': 'skillNoMore',
    'no such copy any more': 'placeCopyGone',
    'Another skill uses this folder': 'placeCopyTaken',
    'more than one skill': 'skillSeveral',
    'version mismatch': 'versionError',
    'Connection /': 'connectError',
    'File changed': 'changed',
    Policy: 'policyError',
    'Folder exists': 'folderExists',
    'Already copying': 'cloneBusy',
    'could not read Username': 'cloneAccess',
    'Repository not found': 'cloneAccess',
    'No words': 'noWords',
    'No changes': 'noChanges',
    'Conflict markers': 'conflictLeft',
    'Staged outside': 'stagedOutside',
    'No command': 'cmdNone',
    'Server exists': 'serverKnown',
    'Key storage unavailable': 'keysUnavailable',
    'Program busy': 'versionBusy',
    'Error: Same': 'versionSame',
    'Pull request changed': 'hubMoved',
    'No remote': 'hubNoRemote',
    'Working tree changed': 'rewindChanged',
    'while a run is active': 'rewindBusy',
    'A folder is in the way': 'rewindFolder',
    'Invalid input': 'invalid',
    'Files full': 'filesFull',
    'Pictures: too many': 'picturesMany',
    'Pictures: too large': 'picturesLarge',
    'Memory full': 'memoryFull',
    'Sources full': 'sourcesFull',
    'Too large': 'readLarge',
    Unreadable: 'readFailed',
    Unsupported: 'readUnsupported',
    'Cannot notice': 'learnNot',
    'Error: HTTPS': 'sourcePublic',
    'Account busy': 'accountBusy',
    'Account open': 'accountOpen',
    'Account beside': 'accountBeside',
    'Login waiting': 'loginStill',
    'Login incomplete': 'loginUnfinished',
    'CLI state: missingAI': 'missingAI',
    'CLI state: oldAI': 'oldAI',
    'CLI state: unknownAI': 'unknownAI',
    'Authorization: denied': 'signDenied',
    'Authorization: late': 'signLate',
    'Authorization: expired': 'signExpired',
    'Authorization: network': 'unreachable',
    'Authorization: busy': 'signBusy',
    'Authorization: launch': 'signNoBrowser',
    'Authorization: keys': 'keysUnavailable',
    'Authorization: unsaved': 'signUnsaved',
    'OS keyring': 'keysUnavailable'
  }
  for (const [part, key] of Object.entries(known)) if (text.includes(part)) return tr(key)
  return tr('failed') + ' · ' + text.replace(/^.*Error: /, '').slice(0, 240)
}
export function useStudio() {
  const [working, setWorking] = useState(0)
  const [snapshot, setSnapshot] = useState<Snapshot>()
  const [failed, setFailed] = useState(false)
  const sequence = useRef(0)
  const loaded = useRef(false)
  const parts = useRef(new Map<number, { sid: number; text: string }>())
  async function reload() {
    const n = ++sequence.current
    const value = await call('state').catch(() => undefined)
    if (sequence.current !== n) return
    setFailed(!value)
    if (!value) return toast(tr('storageError'), { kind: 'error' })
    if (value.recovered && !loaded.current) toast(tr('recovered'))
    loaded.current = true
    // The stored text already contains every part that arrived before this answer.
    parts.current.clear()
    setSnapshot(value)
  }
  async function run<K extends Action>(key: K, value?: Request<K>): Promise<Reply<K> | undefined> {
    let shown = false
    const pending = setTimeout(() => {
      shown = true
      setWorking((n) => n + 1)
    }, 280)
    try {
      const result = await call(key, value)
      if (!reads.has(key)) await reload()
      const done = confirmed[key]
      if (done) {
        const name = value && 'name' in value ? ' · ' + value.name : ''
        toast(tr(done) + name, { kind: 'done' })
      }
      return result
    } catch (e) {
      if (key === 'reread' || key === 'transform') void reload()
      toast(explain(e instanceof Error ? e.message : String(e)), { kind: 'error' })
      return undefined
    } finally {
      clearTimeout(pending)
      if (shown) setWorking((n) => n - 1)
    }
  }
  const latest = useRef(reload)
  latest.current = reload
  useEffect(() => {
    performance.mark('chat-start')
    void latest.current()
    let timer = 0,
      frame = 0
    // Several conversations finish and update at once, so one read answers them all.
    const soon = () => {
      if (timer) return
      timer = window.setTimeout(() => {
        timer = 0
        void latest.current()
      }, 60)
    }
    const flush = () => {
      frame = 0
      const added = new Map(parts.current)
      parts.current.clear()
      setSnapshot((old) => {
        if (!old?.t || ![...added.values()].some((x) => x.sid === old.t!.id)) return old
        return {
          ...old,
          messages: old.messages.map((m) => {
            const part = added.get(m.id)
            return part ? { ...m, body: m.body + part.text } : m
          })
        }
      })
    }
    const stop = listen((...[kind, data]) => {
      if (kind === 'chunk') {
        const part = parts.current.get(data.id)
        parts.current.set(data.id, { sid: data.sid, text: (part?.text || '') + data.part })
        // A hidden window has no frames, and its text must still be complete when it returns.
        if (document.hidden) flush()
        else frame ||= requestAnimationFrame(flush)
      }
      if (kind === 'storageError') toast(tr('storageError'), { kind: 'error' })
      if (kind === 'reload') document.dispatchEvent(new Event('safeReload'))
      if (kind === 'refresh') soon()
    })
    return () => {
      stop()
      clearTimeout(timer)
      cancelAnimationFrame(frame)
    }
  }, [])
  return { snapshot, run, reload, working: working > 0, failed }
}
