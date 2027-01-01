import { inputs, type Payload } from '../../shared/ipc'
import type { Store } from '../context'
import { trustedRoot } from '../storage/trust'
import { answerThread, failedLog, readTalk, sendNotes, settleThread } from './reviews'
import { fileStory, lineStory, storyPatch } from './story'

/** What came before the change on screen, and what others say about it. */
export function further(s: Store) {
  const root = (p: { sid: number }) => trustedRoot(s, s.thread(p.sid).root)
  return {
    fileStory: [inputs.fileStory, (p: Payload<'fileStory'>) => fileStory(root(p), p.file, p.skip)] as const,
    storyPatch: [
      inputs.storyPatch,
      (p: Payload<'storyPatch'>) => storyPatch(root(p), p.hash, p.file, p.calm)
    ] as const,
    lineStory: [
      inputs.lineStory,
      (p: Payload<'lineStory'>) => lineStory(root(p), p.file, p.from, p.to, p.body)
    ] as const,
    prTalk: [inputs.prTalk, (p: Payload<'prTalk'>) => readTalk(root(p), p.number)] as const,
    answerThread: [
      inputs.answerThread,
      async (p: Payload<'answerThread'>) => {
        await answerThread(root(p), p.number, p.head, p.thread, p.body)
        return true as const
      }
    ] as const,
    settleThread: [
      inputs.settleThread,
      async (p: Payload<'settleThread'>) => {
        await settleThread(root(p), p.number, p.head, p.thread, p.resolved)
        return true as const
      }
    ] as const,
    sendNotes: [
      inputs.sendNotes,
      (p: Payload<'sendNotes'>) => sendNotes(root(p), p.number, p.head, p.notes, p.body)
    ] as const,
    failedLog: [inputs.failedLog, (p: Payload<'failedLog'>) => failedLog(root(p), p.url)] as const
  }
}
