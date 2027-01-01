import { useState } from 'react'
import { BellRing, Bot, PencilLine, Save, ShieldCheck } from 'lucide-react'
import type { Rule } from '../../core/inbox/rooms'
import type { Account } from '../../shared/integrations/catalog'
import type { Entry } from '../../shared/integrations/inbox'
import { tr } from '../i18n'
import { Modal } from '../shell/modal'
import { toast } from '../shell/toast'
import { refOf, senderName, type Apply } from './queue'

export const modes = {
  notify: { icon: BellRing, name: 'notifyOnly', help: 'notifyHelp' },
  draft: { icon: PencilLine, name: 'draftOnly', help: 'draftOnlyHelp' },
  confirm: { icon: ShieldCheck, name: 'confirm', help: 'confirmHelp' },
  auto: { icon: Bot, name: 'replyAlone', help: 'replyAloneHelp' }
} as const
/** How far the AI may go with one sender. */
export function RuleDialog({
  item,
  account,
  apply,
  close
}: {
  item: Entry
  account?: Account
  apply: Apply
  close: () => void
}) {
  const [rule, setRule] = useState<Rule>(item.rule)
  const [busy, wait] = useState(false)
  const change = (part: Partial<Rule>) => setRule((old) => ({ ...old, ...part }))
  const send = async (value: Rule | null) => {
    wait(true)
    const done = await apply({ action: 'rule', ...refOf(item), rule: value })
    wait(false)
    if (!done) return
    toast(tr('saved'), { kind: 'done' })
    close()
  }
  const changed = !!(item.rule.tone || item.rule.mode !== 'confirm')
  return (
    <Modal title={tr('replyRule')} close={close} busy={busy} wide id="ruleDialog">
      <form
        className="dialogForm"
        onSubmit={(e) => {
          e.preventDefault()
          void send(
            rule.mode === 'auto'
              ? { ...rule, recipient: item.recipient }
              : { ...rule, condition: '', recipient: '', template: '', limit: 0 }
          )
        }}
      >
        <p>{tr('replyRuleHelp').replace('{name}', senderName(item.sender))}</p>
        <div className="kindPick" role="radiogroup" aria-label={tr('replyRule')}>
          {(['notify', 'draft', 'confirm', 'auto'] as const).map((mode) => {
            const { icon: Icon, name, help } = modes[mode]
            return (
              <button
                key={mode}
                type="button"
                role="radio"
                data-id={'rule-' + mode}
                aria-checked={rule.mode === mode}
                disabled={mode === 'auto' && !account?.config.allowWrite}
                onClick={() =>
                  change({
                    mode,
                    ...(mode === 'auto' && !rule.limit
                      ? { limit: 3, condition: rule.condition || item.subject }
                      : {})
                  })
                }
              >
                <Icon />
                <b>{tr(name)}</b>
                <small>{tr(help)}</small>
              </button>
            )
          })}
        </div>
        {rule.mode !== 'notify' && rule.mode !== 'auto' && (
          <label className="field">
            {tr('tone')}
            <textarea
              name="tone"
              rows={3}
              maxLength={1000}
              placeholder={tr('toneHint')}
              value={rule.tone}
              onChange={(e) => change({ tone: e.target.value })}
            />
          </label>
        )}
        {rule.mode === 'auto' && (
          <>
            <p className="footnote">{tr('ruleExplanation')}</p>
            <div className="formPair">
              <label className="field">
                {tr('exactSubject')}
                <input
                  required
                  name="condition"
                  maxLength={256}
                  value={rule.condition}
                  onChange={(e) => change({ condition: e.target.value })}
                />
              </label>
              <label className="field">
                {tr('limitDay')}
                <input
                  required
                  type="number"
                  name="limit"
                  min={1}
                  max={20}
                  value={rule.limit}
                  onChange={(e) => change({ limit: Math.min(20, Math.max(0, Number(e.target.value))) })}
                />
              </label>
            </div>
            <label className="field">
              {tr('fixedReply')}
              <textarea
                required
                name="template"
                rows={4}
                maxLength={4000}
                value={rule.template}
                onChange={(e) => change({ template: e.target.value })}
              />
              <small>
                {tr('sendsTo')} {item.recipient}
              </small>
            </label>
          </>
        )}
        <footer className="modalFoot">
          {changed && (
            <button
              type="button"
              className="quietButton dangerText"
              disabled={busy}
              onClick={() => send(null)}
            >
              {tr('removeRule')}
            </button>
          )}
          <span className="grow" />
          <button type="button" disabled={busy} onClick={close}>
            {tr('cancelChoice')}
          </button>
          <button className="primary" disabled={busy}>
            <Save />
            {tr('save')}
          </button>
        </footer>
      </form>
    </Modal>
  )
}
