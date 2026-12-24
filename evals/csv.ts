// Reading CSV files of messages; shared by evals/run.ts and ml/prepare.ts.

import { readFileSync } from 'node:fs'

export function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

/** Parses CSV with quoted fields, which may contain commas, newlines and "" for a quote. */
export function parseCsv(input: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
  const endRow = () => {
    row.push(field)
    if (row.some((f) => f.trim())) rows.push(row)
    row = []
    field = ''
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quoted) {
      if (c !== '"') field += c
      else if (text[i + 1] === '"') field += text[i++]
      else quoted = false
    } else if (c === '"' && field === '') quoted = true
    else if (c === ',') {
      row.push(field)
      field = ''
    } else if (c === '\n') endRow()
    else field += c
  }
  if (quoted) fail('A quoted field is never closed.')
  endRow()
  return rows
}

/** The named columns of every row; column names are matched ignoring case. */
export function pickColumns<K extends string>(input: string, file: string, names: readonly K[]): Record<K, string>[] {
  const [header = [], ...rows] = parseCsv(input)
  const columns = names.map((name) => {
    const i = header.findIndex((h) => h.trim().toLowerCase() === name)
    return i < 0 ? fail(`${file} has no "${name}" column.`) : ([name, i] as const)
  })
  return rows.map((row) => Object.fromEntries(columns.map(([name, i]) => [name, row[i]?.trim() ?? ''])) as Record<K, string>)
}

export interface LabelledMessage {
  text: string
  label: 'scam' | 'genuine'
  type: string
}

/** Reads a file with the columns text,label,type, and stops at the first mistake in it. */
export function readMessages(file: string): LabelledMessage[] {
  const messages = pickColumns(readFileSync(file, 'utf8'), file, ['text', 'label', 'type']).map((row, i): LabelledMessage => {
    const label = row.label.toLowerCase()
    if (!row.text) fail(`${file}: message ${i + 1} has no text.`)
    if (label !== 'scam' && label !== 'genuine') fail(`${file}: message ${i + 1}: label must be "scam" or "genuine", got "${label}".`)
    return { text: row.text, label, type: row.type || 'unknown' }
  })
  return messages.length ? messages : fail(`${file} has no messages.`)
}
