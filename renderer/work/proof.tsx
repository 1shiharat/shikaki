import type { ReactNode } from 'react'
import { Camera, FileDiff, FlaskConical } from 'lucide-react'
import type { Work } from '../../core/work/model'
import { tr } from '../i18n'

export type Evidence = Work['evidence'][number]
export const kinds = { testing: FlaskConical, diff: FileDiff, capture: Camera } as const
export const kindNames = { testing: 'testing', diff: 'diff', capture: 'proofScreen' } as const

/** One thing that was checked, in the words of the person who checked it. */
export function Proof({ item, off, children }: { item: Evidence; off?: boolean; children?: ReactNode }) {
  const Icon = kinds[item.kind]
  return (
    <article className="proof" data-off={off}>
      <Icon />
      <div>
        <small>{tr(kindNames[item.kind])}</small>
        <pre>{item.value}</pre>
      </div>
      {children}
    </article>
  )
}
