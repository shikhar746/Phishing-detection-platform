import { RISK_THRESHOLDS, type CheckResult } from '@phishlens/core'
import { z } from 'zod'
import { env } from '../../config/env.js'
import { maskPrivateDetails } from './mask.js'

// Asks the fine-tuned model whether a message is a scam. The model runs in a
// Gradio app with one endpoint, "predict": message in, {"isScam","scamType"} out.
// It can only add risk: "genuine", an error or a timeout all add 0 points, so a
// message that talks the model into "safe" still gets its full rule score.

/** Rates a message Medium by itself. Raise to RISK_THRESHOLDS.high only if false alarms prove low (plan.md, phase 3). */
const AI_WEIGHT = RISK_THRESHOLDS.medium

const SCAM_DETAIL = {
  kyc: 'Looks like a KYC or account-update scam.',
  job: 'Looks like a job scam.',
  upi: 'Looks like a UPI payment scam.',
  lottery: 'Looks like a lottery or prize scam.',
  courier: 'Looks like a courier or parcel scam.',
  impersonation: 'Looks like someone pretending to be a person or organisation you trust.',
  other: 'Looks like a scam.',
  none: 'Looks like a scam.',
} as const

type ScamType = keyof typeof SCAM_DETAIL

const answerSchema = z.object({
  isScam: z.boolean(),
  scamType: z.enum(Object.keys(SCAM_DETAIL) as [ScamType, ...ScamType[]]),
})
export type ModelAnswer = z.infer<typeof answerSchema>

const check = (detail: string, severity: CheckResult['severity'], weight = 0): CheckResult => ({ id: 'ai', label: 'AI analysis', detail, severity, weight })

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    // JSON.parse quotes its input in the error, and that must not reach the logs
    return undefined
  }
}

/** The outputs in Gradio's event stream: the data line of its "complete" event. */
function completedData(stream: string): unknown {
  for (const event of stream.replace(/\r\n/g, '\n').split('\n\n')) {
    if (/^event: complete$/m.test(event)) return parseJson(/^data: (.*)$/m.exec(event)?.[1] ?? '')
  }
  throw new Error('the model app reported an error')
}

/** Gradio answers in two steps: POST the input for an event id, then GET that event's result. */
async function askModel(message: string, spaceUrl: string): Promise<ModelAnswer> {
  const endpoint = `${spaceUrl.replace(/\/+$/, '')}/gradio_api/call/predict`
  const auth: Record<string, string> = env.LLM_API_KEY ? { authorization: `Bearer ${env.LLM_API_KEY}` } : {}
  const signal = AbortSignal.timeout(env.LLM_TIMEOUT_MS) // for both steps together

  const queued = await fetch(endpoint, {
    method: 'POST',
    headers: { ...auth, 'content-type': 'application/json' },
    body: JSON.stringify({ data: [message] }),
    signal,
  })
  if (!queued.ok) throw new Error(`the model app answered ${queued.status}`)
  const { event_id } = z.object({ event_id: z.string() }).parse(await queued.json())

  const result = await fetch(`${endpoint}/${encodeURIComponent(event_id)}`, { headers: auth, signal })
  if (!result.ok) throw new Error(`the model app answered ${result.status}`)
  const data = completedData(await result.text())

  // a JSON output arrives as an object, a text output as a string of JSON
  const output: unknown = Array.isArray(data) ? data[0] : undefined
  const answer = answerSchema.safeParse(typeof output === 'string' ? parseJson(output) : output)
  if (!answer.success) throw new Error('the model gave an invalid answer')
  return answer.data
}

/** The AI check for a message, or null when no model is configured. Never rejects. */
export async function checkWithAi(message: string): Promise<CheckResult | null> {
  if (!env.LLM_SPACE_URL) return null
  try {
    const { isScam, scamType } = await askModel(maskPrivateDetails(message), env.LLM_SPACE_URL)
    return isScam ? check(SCAM_DETAIL[scamType], 'fail', AI_WEIGHT) : check('No signs of a scam found.', 'pass')
  } catch (err) {
    const timedOut = err instanceof DOMException && err.name === 'TimeoutError'
    console.error('AI check failed:', err instanceof Error ? err.message : 'unknown error')
    return check(timedOut ? 'The AI model did not respond in time.' : 'The AI model is unavailable right now.', 'info')
  }
}
