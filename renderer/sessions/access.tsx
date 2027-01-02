import { ChevronDown, Eye, Pencil, Power, ShieldAlert, Undo2 } from 'lucide-react'
import { ability } from '../../shared/abilities'
import { accessChoices, unrestricted, type Access } from '../../shared/catalog'
import type { Run, Snapshot } from '../../shared/model'
import { tr } from '../i18n'
import { openMenu } from '../shell/menu'
import { toast } from '../shell/toast'

/** How one level of access is shown for an AI. The same level promises different things for each of them. */
export function accessLook(access: Access, provider: string) {
  if (access === 'full') return { Icon: ShieldAlert, label: 'accessFull', help: 'accessFullHelp' }
  if (access === 'edit')
    return {
      Icon: Pencil,
      label: 'accessEdit',
      help:
        provider === 'codex'
          ? 'accessBoxHelp'
          : unrestricted(provider) && !ability(provider).reads
            ? 'accessTrustHelp'
            : 'accessEditHelp'
    }
  // Programs without a read-only mode do not run at all until they may write.
  return unrestricted(provider) && !ability(provider).reads
    ? { Icon: Power, label: 'accessOff', help: 'accessOffHelp' }
    : { Icon: Eye, label: 'accessRead', help: 'accessReadHelp' }
}
type Props = { sid: number; provider: string; busy: boolean; snapshot: Snapshot; run: Run }
export function AccessChip({ sid, provider, busy, snapshot, run }: Props) {
  const choices = accessChoices(provider)
  if (!choices.length) return null
  const { access, approved } = snapshot
  const now = accessLook(access, provider)
  async function choose(next: Access) {
    if (next === access || !(await run('access', { sid, access: next }))) return
    // Claude Code follows at once. Every other program keeps what it was started with.
    if (busy && provider !== 'claude' && next !== 'full') toast(tr('accessNext'))
  }
  return (
    <button
      className="accessChip"
      data-id="access"
      data-access={access}
      title={tr(now.help)}
      aria-haspopup="menu"
      onClick={(e) =>
        openMenu(e, [
          ...choices.map((x) => {
            const { Icon, label, help } = accessLook(x, provider)
            return {
              id: 'access-' + x,
              label: tr(label),
              detail: tr(help),
              icon: <Icon />,
              checked: x === access,
              caution: x === 'full',
              run: () => void choose(x)
            }
          }),
          approved.length > 0 && '-',
          approved.length > 0 && {
            id: 'forgetApproved',
            label: tr('forgetApproved').replace('{n}', String(approved.length)),
            detail: approved.slice(0, 3).join(' · ') + (approved.length > 3 ? ' …' : ''),
            icon: <Undo2 />,
            run: () => void run('forget', { sid })
          }
        ])
      }
    >
      <now.Icon />
      <span>{tr(now.label)}</span>
      <ChevronDown />
    </button>
  )
}
