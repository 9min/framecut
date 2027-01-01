import { z } from 'zod'
const db = z.number().min(-12).max(12)
export const eqSchema = z.strictObject({
  lowCut: z.union([z.literal(0), z.number().min(40).max(250)]),
  low: db,
  mid: db,
  high: db,
  frequency: z.number().min(200).max(6500),
  q: z.number().min(0.3).max(4),
  bypass: z.boolean(),
})
