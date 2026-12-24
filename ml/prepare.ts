// Builds the training files for ml/finetune.ipynb:
//   npm run ml:data
// Reads the public datasets (see ml/README.md), hides private details with the
// API's own mask, removes near-duplicates, splits, and writes ml/data/*.jsonl.
// The result is the same on every run.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { analyzeEmail, DEFAULT_KEYWORDS, EMAIL_MIN_LENGTH } from '@phishlens/core'
import { maskPrivateDetails } from '../api/src/services/llm/mask.js'
import { fail, pickColumns, readMessages } from '../evals/csv.js'

const DATA = 'ml/data'
const TEST_FILE = 'evals/messages.csv'
const MENDELEY_FILE = `${DATA}/mendeley.csv`
// pinned to one version, so the data can't change between runs
const INDIAN_URL =
  'https://huggingface.co/datasets/Ridham115/indian-scam-sms-synthetic-audited/resolve/45e92c38ba20e973ef3ff5d1893a0a710f622018/data/synthetic_audited.csv'

/** Ordinary chat is most of the Mendeley set; more of it would drown out the scams. */
const MAX_HAM = 1600
const VALIDATION_SHARE = 0.1
/**
 * How alike two messages may be, from 0 to 1, before one is left out. Low on
 * purpose: at 0.27, pairs were still one template with other names and amounts.
 */
const MAX_SIMILARITY = 0.25
/** Longer messages are cut, in training and in the model app alike. */
const MAX_CHARS = 2000

// the answers the API accepts (api/src/services/llm/index.ts)
const SCAM_TYPES = ['kyc', 'job', 'upi', 'lottery', 'courier', 'impersonation', 'other'] as const
type ScamType = (typeof SCAM_TYPES)[number]

interface Example {
  text: string
  /** null: genuine */
  scamType: ScamType | null
  source: string
}

const isScamType = (type: string): type is ScamType => (SCAM_TYPES as readonly string[]).includes(type)

// --- sources ---------------------------------------------------------------

const INDIAN_TYPES: Record<string, ScamType> = {
  fake_kyc: 'kyc',
  job_offer: 'job',
  lottery: 'lottery',
  courier_customs: 'courier',
  electricity_bill: 'impersonation', // poses as the electricity board
  fake_bank_otp: 'impersonation', // poses as the bank
  loan_offer: 'other',
  unknown: 'other',
}

async function indian(): Promise<Example[]> {
  const res = await fetch(INDIAN_URL)
  if (!res.ok) fail(`Couldn't download the Indian Scam SMS dataset (${res.status}).`)
  return pickColumns(await res.text(), 'Indian Scam SMS', ['text', 'label', 'scam_type']).map((row) => {
    if (row.label === 'safe') return { text: row.text, scamType: null, source: 'indian' }
    const scamType = INDIAN_TYPES[row.scam_type]
    if (row.label !== 'scam' || !scamType) return fail(`Indian Scam SMS: unexpected label "${row.label}" / "${row.scam_type}".`)
    return { text: row.text, scamType, source: 'indian' }
  })
}

/** The Mendeley set doesn't say what kind of scam a message is, so this is a guess from its wording. */
function guessType(text: string): ScamType {
  if (/\b(won|win|winner|prize|award(ed)?|lottery|lucky|claim)\b/i.test(text)) return 'lottery'
  if (/\b(kyc|verify|update|suspend(ed)?|account|bank|login|log in)\b/i.test(text)) return 'kyc'
  if (/\b(parcel|delivery|package|courier|customs)\b/i.test(text)) return 'courier'
  return 'other'
}

function mendeley(): Example[] {
  const bytes = readFileSync(MENDELEY_FILE)
  let input: string
  try {
    input = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    input = new TextDecoder('windows-1252').decode(bytes)
  }
  const rows = pickColumns(input, MENDELEY_FILE, ['label', 'text'])
  const labels = new Set(rows.map((r) => r.label.toLowerCase()))
  if (!labels.has('ham') || !labels.has('smishing')) fail(`${MENDELEY_FILE}: expected the labels ham, spam and smishing, got ${[...labels].slice(0, 5).join(', ')}.`)
  // "spam" is left out: adverts are unwanted, but not scams
  const pick = (label: string) => rows.filter((r) => r.label.toLowerCase() === label)
  return [
    ...pick('smishing').map(({ text }): Example => ({ text, scamType: guessType(text), source: 'mendeley' })),
    ...shuffled(pick('ham').filter((r) => r.text.length >= EMAIL_MIN_LENGTH))
      .slice(0, MAX_HAM)
      .map(({ text }): Example => ({ text, scamType: null, source: 'mendeley' })),
  ]
}

function labelled(file: string, source: string): Example[] {
  return readMessages(file).map(({ text, label, type }) => ({
    text,
    scamType: label === 'genuine' ? null : isScamType(type) ? type : 'other',
    source,
  }))
}

// --- near-duplicates and splitting -------------------------------------------

/** A fixed order that looks random: sorted by a hash of the text. */
function shuffled<T extends { text: string }>(items: T[]): T[] {
  const key = (item: T) => createHash('sha256').update(item.text).digest('hex')
  return items.map((item) => [key(item), item] as const).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, item]) => item)
}

/** Pairs of neighbouring words, ignoring numbers, links and punctuation, which is what templates vary. */
function wordPairs(text: string): Set<string> {
  const words = text.toLowerCase().replace(/\bhttps?:\S+|\bwww\.\S+|\[[a-z]+\]/g, ' ').match(/[\p{L}\p{M}]+/gu) ?? []
  return new Set(words.length < 2 ? words : words.slice(1).map((word, i) => `${words[i]} ${word}`))
}

/** Remembers messages and says how alike a new one is to the closest of them, from 0 to 1. */
class Seen {
  private sizes: number[] = []
  private index = new Map<string, number[]>()

  similarity(pairs: Set<string>): number {
    const shared = new Map<number, number>()
    for (const pair of pairs) for (const id of this.index.get(pair) ?? []) shared.set(id, (shared.get(id) ?? 0) + 1)
    let best = 0
    for (const [id, n] of shared) best = Math.max(best, n / (pairs.size + this.sizes[id]! - n))
    return best
  }

  add(pairs: Set<string>): void {
    const id = this.sizes.push(pairs.size) - 1
    for (const pair of pairs) {
      const ids = this.index.get(pair)
      if (ids) ids.push(id)
      else this.index.set(pair, [id])
    }
  }
}

// --- output ----------------------------------------------------------------

const promptTemplate = readFileSync('ml/prompt.txt', 'utf8').replace(/\r\n/g, '\n').trim()

function toRow({ text, scamType, source }: Example) {
  const message = maskPrivateDetails(text).slice(0, MAX_CHARS)
  return {
    prompt: promptTemplate.replace('{message}', () => message),
    answer: `{"isScam": ${scamType !== null}, "scamType": "${scamType ?? 'none'}"}`,
    isScam: scamType !== null,
    source,
    // what the rules say today, so the notebook can compare them with the model
    rulesScore: analyzeEmail(text, DEFAULT_KEYWORDS).riskScore,
  }
}

function write(name: string, examples: Example[]): void {
  writeFileSync(`${DATA}/${name}`, examples.map((e) => `${JSON.stringify(toRow(e))}\n`).join(''))
  const scams = examples.filter((e) => e.scamType).length
  console.log(`${`${DATA}/${name}`.padEnd(24)} ${String(examples.length).padStart(5)} messages: ${scams} scams, ${examples.length - scams} genuine`)
}

// --- main --------------------------------------------------------------------

async function main() {
  mkdirSync(DATA, { recursive: true })

  const test = existsSync(TEST_FILE) ? labelled(TEST_FILE, 'test') : []
  const extra = labelled('ml/extra.csv', 'extra')
  const sources = [extra, await indian(), existsSync(MENDELEY_FILE) ? mendeley() : []]

  // nothing like a test message may be trained on
  const held = new Seen()
  for (const e of [...test, ...labelled('evals/example.csv', 'example')]) held.add(wordPairs(maskPrivateDetails(e.text)))

  const seen = new Seen()
  const kept: Example[] = []
  const dropped = { short: 0, test: 0, duplicate: 0 }
  for (const example of sources.flat()) {
    const pairs = wordPairs(maskPrivateDetails(example.text))
    if (example.text.length < EMAIL_MIN_LENGTH || !pairs.size) dropped.short++
    else if (held.similarity(pairs) >= MAX_SIMILARITY) dropped.test++
    else if (seen.similarity(pairs) >= MAX_SIMILARITY) dropped.duplicate++
    else {
      seen.add(pairs)
      kept.push(example)
    }
  }

  // the same share of every source and label goes to validation
  const groups = Map.groupBy(shuffled(kept), (e) => `${e.source} ${e.scamType !== null}`)
  const train: Example[] = []
  const validation: Example[] = []
  for (const group of groups.values()) {
    const n = Math.round(group.length * VALIDATION_SHARE)
    validation.push(...group.slice(0, n))
    train.push(...group.slice(n))
  }

  write('train.jsonl', shuffled(train))
  write('validation.jsonl', shuffled(validation))
  if (test.length) write('test.jsonl', test)
  console.log(`Left out: ${dropped.duplicate} near-duplicates, ${dropped.short} too short, ${dropped.test} too similar to a test message.`)

  const types = Map.groupBy(train, (e) => e.scamType ?? 'none')
  console.log(`Training types: ${[...types].sort((a, b) => b[1].length - a[1].length).map(([type, all]) => `${type} ${all.length}`).join(', ')}`)
  if (!existsSync(MENDELEY_FILE)) console.log(`\nNote: ${MENDELEY_FILE} is missing, so there is no real SMS data in this set. See ml/README.md.`)
  if (!test.length) console.log(`Note: ${TEST_FILE} is missing, so there is no test set yet.`)
}

main().catch((err: unknown) => fail(err instanceof Error ? err.message : String(err)))
