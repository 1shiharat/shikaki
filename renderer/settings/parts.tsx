import { createContext, useContext, useState, type ReactNode } from 'react'

/** Words typed into the search above the menu. Every row decides for itself whether it matches. */
export const SettingsSearch = createContext('')
export const useMatch = () => {
  const query = useContext(SettingsSearch).trim().toLocaleLowerCase()
  return (...words: (string | undefined)[]) =>
    !query || words.some((x) => x?.toLocaleLowerCase().includes(query))
}
export function PageHead({
  title,
  help,
  children
}: {
  title: ReactNode
  help?: ReactNode
  children?: ReactNode
}) {
  return (
    <header className="pageHead">
      <div>
        <h1>{title}</h1>
        {help && <p>{help}</p>}
      </div>
      {children && <div className="pageActions">{children}</div>}
    </header>
  )
}
/**
 * A titled list. While searching it disappears together with its last matching row,
 * or shows all of them when its title matches.
 */
export function Group({
  title,
  help,
  action,
  children,
  plain,
  id
}: {
  title?: ReactNode
  help?: ReactNode
  action?: ReactNode
  children: ReactNode
  /** Content that brings its own frame, such as a gallery. */
  plain?: boolean
  id?: string
}) {
  const query = useContext(SettingsSearch).trim()
  const titled = useMatch()(typeof title === 'string' ? title : undefined)
  return (
    <section className="group" data-id={id}>
      {(title || action) && (
        <header>
          <div>
            {title && <h2>{title}</h2>}
            {help && <p>{help}</p>}
          </div>
          {action}
        </header>
      )}
      <SettingsSearch value={titled ? '' : query}>
        <div className={plain ? 'groupPlain' : 'groupBody'}>{children}</div>
      </SettingsSearch>
    </section>
  )
}
/** One setting: what it is on the left, its control on the right. */
export function Row({
  label,
  help,
  icon,
  words = '',
  stack,
  control,
  children
}: {
  label: string
  help?: ReactNode
  icon?: ReactNode
  /** More words the search should find. */
  words?: string
  /** The control needs the full width. */
  stack?: boolean
  /** The row holds one form control, so pressing its text should reach the control too. */
  control?: boolean
  children?: ReactNode
}) {
  const match = useMatch()
  const hidden = !match(label, typeof help === 'string' ? help : '', words)
  const Tag = control ? 'label' : 'div'
  return (
    <Tag className="setting" hidden={hidden} data-stack={stack}>
      {icon && <span className="settingIcon">{icon}</span>}
      <span className="settingText">
        <b>{label}</b>
        {help && <small>{help}</small>}
      </span>
      {children && <span className="settingControl">{children}</span>}
    </Tag>
  )
}
export function Switch({
  label,
  help,
  checked,
  change,
  disabled,
  id
}: {
  label: string
  help?: ReactNode
  checked: boolean
  change: (on: boolean) => void
  disabled?: boolean
  id?: string
}) {
  return (
    <Row label={label} help={help} control>
      <input
        type="checkbox"
        role="switch"
        data-id={id}
        checked={checked}
        disabled={disabled}
        onChange={(e) => change(e.target.checked)}
      />
    </Row>
  )
}
/** Opens in place. What is folded away cannot be reached with the keyboard either. */
export function Fold({ open, children }: { open: boolean; children: ReactNode }) {
  const [used, use] = useState(open)
  if (open && !used) use(true)
  return (
    <div className="fold" data-open={open} inert={!open}>
      <div>{used && children}</div>
    </div>
  )
}
