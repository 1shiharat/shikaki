import { locale, tr } from '../i18n'

/** A sentence with a number in it. */
export const Counted = ({ name, n }: { name: string; n: number }) => (
  <>{tr(name).replace('{n}', n.toLocaleString(locale))}</>
)
