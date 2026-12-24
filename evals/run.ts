// Measures the message rules against labelled messages:
//   npm run eval                       evals/messages.csv (your private test set)
//   npm run eval -- evals/example.csv  any other file
// The CSV needs the columns text,label,type; label is "scam" or "genuine".
// Uses the default keywords and no link lookups, so results are repeatable.

import { existsSync } from 'node:fs'
import { analyzeEmail, DEFAULT_KEYWORDS } from '@phishlens/core'
import { fail, readMessages } from './csv.js'

const file = process.argv[2] ?? 'evals/messages.csv'
if (!existsSync(file)) fail(`${file} not found. Create it with the columns text,label,type, or try: npm run eval -- evals/example.csv`)

const results = readMessages(file).map(({ text, label, type }) => {
  const { riskScore, riskLevel } = analyzeEmail(text, DEFAULT_KEYWORDS)
  return { text, label, type, riskScore, riskLevel, flagged: riskLevel !== 'low' }
})

const scams = results.filter((r) => r.label === 'scam')
const genuine = results.filter((r) => r.label === 'genuine')
const count = (part: typeof results, whole: typeof results) =>
  `${part.length} of ${whole.length}${whole.length ? ` (${Math.round((part.length / whole.length) * 100)}%)` : ''}`

console.log(`${file}: ${results.length} messages. Medium or High counts as flagged.\n`)
console.log(`Scams caught:  ${count(scams.filter((r) => r.flagged), scams)}`)
console.log(`False alarms:  ${count(genuine.filter((r) => r.flagged), genuine)}`)

const wrong = results.filter((r) => r.flagged !== (r.label === 'scam'))
if (wrong.length) {
  console.log('\nWrong results:')
  for (const r of wrong) {
    const preview = r.text.replace(/\s+/g, ' ')
    console.log(`  ${r.label === 'scam' ? 'missed scam' : 'false alarm'}  ${r.type}  ${r.riskScore}%  ${preview.length > 70 ? `${preview.slice(0, 69)}…` : preview}`)
  }
}
