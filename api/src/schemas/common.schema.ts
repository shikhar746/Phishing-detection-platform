import { z } from 'zod'
import { isObjectId } from '../lib/db.js'

export const idParam = z.object({ id: z.string().refine(isObjectId, 'Invalid id') })
