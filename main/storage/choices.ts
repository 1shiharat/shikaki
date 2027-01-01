import { z } from 'zod'

// Model IDs and reasoning levels are stored by agent name.
export const choices = z.record(z.string(), z.array(z.string())).default({})
