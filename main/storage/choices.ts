import { z } from 'zod'
import type { Offer } from '../../shared/model'
import type { open } from './store'

// Model IDs and reasoning levels are stored by agent name.
export const choices = z.record(z.string(), z.array(z.string())).default({})
/** What agents call their models, by agent and model. */
export const titles = z.record(z.string(), z.record(z.string(), z.string())).default({})

/** Keeps what an agent told about its models. An empty answer never replaces a list that is known. */
export function keepOffer(s: ReturnType<typeof open>, provider: string, { models, names, efforts }: Offer) {
  if (models?.length) s.set('models', { ...s.load('models', choices), [provider]: models })
  if (names && Object.keys(names).length)
    s.set('modelNames', { ...s.load('modelNames', titles), [provider]: names })
  if (!efforts) return
  const known = Object.entries(s.load('efforts', choices)).filter(
    // An agent that names one list for all its models says nothing about the others.
    ([key]) => key.split(':')[0] !== provider || (Object.keys(efforts).join() === '' && key !== provider)
  )
  for (const [model, steps] of Object.entries(efforts)) known.push([provider + (model && ':' + model), steps])
  s.set('efforts', Object.fromEntries(known))
}
