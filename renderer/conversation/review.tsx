import { useEffect, useState } from 'react'
import { FileCode2, FileDiff, GitBranch, GitCommitHorizontal, PencilLine, Wrench } from 'lucide-react'
import { noCommands } from '../../core/work/commands'
import type { Finding } from '../../core/text/findings'
import type { Reply } from '../../shared/ipc'
import type { Run } from '../../shared/model'
import { locale, tr } from '../i18n'
import { Markdown } from '../sessions/markdown'
import { Modal } from '../shell/modal'

const kinds = [
  { kind: 'changes', Icon: FileDiff, label: 'reviewOpen', help: 'reviewOpenHelp' },
  { kind: 'branch', Icon: GitBranch, label: 'reviewBranch', help: 'reviewBranchHelp' },
  { kind: 'commit', Icon: GitCommitHorizontal, label: 'reviewCommit', help: 'reviewCommitHelp' },
  { kind: 'words', Icon: PencilLine, label: 'reviewWords', help: 'reviewWordsHelp' }
] as const
type Kind = (typeof kinds)[number]['kind']
/** Asks what to review, and hands it to the review that the agent brings along. */
export function ReviewDialog({
  sid,
  project,
  provider,
  run,
  close
}: {
  sid: number
  project: number
  provider: string
  run: Run
  close: () => void
}) {
  const [kind, setKind] = useState<Kind>('changes')
  const [trees, setTrees] = useState<Reply<'treeOptions'>>()
  const [commits, setCommits] = useState<Reply<'commits'>>()
  const [branch, setBranch] = useState('')
  const [sha, setSha] = useState('')
  const [words, setWords] = useState('')
  const [sending, setSending] = useState(false)
  useEffect(() => {
    void window.shikaki
      .call('treeOptions', { project })
      .then((value) => {
        setTrees(value)
        setBranch(value.branches.find((x) => x !== value.current && x === value.base) ?? '')
      })
      .catch(() =>
        setTrees({ branches: [], current: '', base: '', folder: '', used: [], commands: noCommands })
      )
    void window.shikaki
      .call('commits', { project })
      .then((value) => {
        setCommits(value)
        setSha(value[0]?.sha ?? '')
      })
      .catch(() => setCommits([]))
  }, [project])
  const others = trees?.branches.filter((x) => x !== trees.current) ?? []
  const target = {
    changes: '',
    branch: provider === 'codex' ? 'branch ' + branch : branch,
    commit: provider === 'codex' ? `commit ${sha} ${commits?.find((x) => x.sha === sha)?.title ?? ''}` : sha,
    words: words.trim()
  }[kind]
  const ready = { changes: true, branch: !!branch, commit: !!sha, words: !!words.trim() }[kind]
  async function begin() {
    setSending(true)
    const body = ((provider === 'codex' ? '/review ' : '/code-review ') + target).trim()
    await run('send', { sid, body, interrupt: false, files: [] })
    close()
  }
  return (
    <Modal title={tr('reviewing')} id="reviewDialog" close={close} busy={sending}>
      <form
        className="reviewForm"
        onSubmit={(e) => {
          e.preventDefault()
          if (ready && !sending) void begin()
        }}
      >
        <div className="reviewKinds" role="radiogroup" aria-label={tr('reviewTarget')}>
          {kinds.map(({ kind: value, Icon, label, help }) => (
            <label key={value} data-kind={value}>
              <input
                type="radio"
                name="reviewKind"
                checked={kind === value}
                onChange={() => setKind(value)}
              />
              <Icon />
              <span>
                <b>{tr(label)}</b>
                <small>{tr(help)}</small>
              </span>
            </label>
          ))}
        </div>
        {kind === 'branch' &&
          (others.length ? (
            <label className="field">
              {tr('reviewBase')}
              <select data-id="reviewBranch" value={branch} onChange={(e) => setBranch(e.target.value)}>
                {!branch && <option value="">{tr('choose')}</option>}
                {others.map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
          ) : (
            <p className="quiet">{trees ? tr('reviewNoBranch') : <i className="spinner" />}</p>
          ))}
        {kind === 'commit' && (
          <div className="reviewCommits" role="listbox" aria-label={tr('reviewCommit')}>
            {!commits && <i className="spinner" />}
            {commits?.length === 0 && <p className="quiet">{tr('reviewNoCommit')}</p>}
            {commits?.map((x) => (
              <button
                type="button"
                role="option"
                key={x.sha}
                aria-selected={x.sha === sha}
                onClick={() => setSha(x.sha)}
              >
                <code>{x.sha}</code>
                <span className="clip">{x.title}</span>
                <time>{new Date(x.at).toLocaleDateString(locale, { month: 'numeric', day: 'numeric' })}</time>
              </button>
            ))}
          </div>
        )}
        {kind === 'words' && (
          <textarea
            data-id="reviewWords"
            aria-label={tr('reviewWords')}
            rows={3}
            maxLength={4000}
            autoFocus
            placeholder={tr('reviewWordsHint')}
            value={words}
            onChange={(e) => setWords(e.target.value)}
          />
        )}
        <footer className="row">
          <small className="quiet grow">{tr('reviewNote')}</small>
          <button type="button" onClick={close}>
            {tr('close')}
          </button>
          <button className="primary" data-id="reviewStart" disabled={!ready || sending}>
            {sending && <i className="spinner" />}
            {tr('reviewStart')}
          </button>
        </footer>
      </form>
    </Modal>
  )
}

/** What a review found, each with the place it is about and a way to have it fixed. */
export function Findings({
  list,
  root,
  showFile,
  edit
}: {
  list: Finding[]
  root: string
  showFile?: (path: string) => void
  edit?: (body: string) => void
}) {
  const base = root.replace(/[\\/]+$/, '')
  const near = (file: string) =>
    base && file.startsWith(base) ? file.slice(base.length).replace(/^[\\/]+/, '') : file
  const place = (x: Finding) => near(x.file) + (x.line ? ':' + x.line : '')
  const ask = (some: Finding[]) =>
    edit?.(
      tr('findingAsk') +
        '\n\n' +
        some.map((x) => `- ${x.title}（${place(x)}）\n  ${x.body}`.trimEnd()).join('\n')
    )
  if (!list.length)
    return (
      <p className="eventLine" data-event="clean">
        {tr('findingsNone')}
      </p>
    )
  return (
    <section className="findings" aria-label={tr('findings')}>
      <header>
        <b>
          {tr('findings')} <span className="tabular">{list.length}</span>
        </b>
        {edit && list.length > 1 && (
          <button data-id="fixAll" onClick={() => ask(list)}>
            <Wrench />
            {tr('findingsFix')}
          </button>
        )}
      </header>
      <ol>
        {list.map((x, i) => (
          <li key={i} data-level={x.level}>
            <div className="findingHead">
              {x.level !== undefined && <em title={tr('findingLevel')}>{'P' + x.level}</em>}
              <b>{x.title}</b>
              {edit && (
                <button data-id="fixFinding" onClick={() => ask([x])}>
                  <Wrench />
                  {tr('findingFix')}
                </button>
              )}
            </div>
            {x.body && <Markdown text={x.body} showFile={showFile} />}
            {showFile ? (
              <button className="fileLink" title={place(x)} onClick={() => showFile(place(x))}>
                <FileCode2 />
                {place(x)}
              </button>
            ) : (
              <code>{place(x)}</code>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}
