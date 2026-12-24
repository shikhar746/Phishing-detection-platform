import { Types } from 'mongoose'
import { analyzeEmail, analyzeUrl, normalizeUrl, riskiestLink, type ScanResult } from '@phishlens/core'
import { scansRepo, type UnsavedScan } from '../repositories/scans.repo.js'
import { activeKeywords } from './keywords.js'
import { checkWithAi } from './llm/index.js'
import { checkReputation } from './reputation/index.js'

// Runs a scan end to end: rules + reputation (+ AI for messages), then persistence. Signed-in
// users' scans are saved; anonymous scans are returned but not stored.

async function save(scan: UnsavedScan, userId: string | undefined): Promise<ScanResult> {
  if (!userId) return { ...scan, id: new Types.ObjectId().toString(), createdAt: new Date().toISOString() }
  return scansRepo.record(userId, scan)
}

export async function scanUrl(input: string, userId?: string): Promise<ScanResult> {
  const url = normalizeUrl(input)
  // independent lookups: keyword list (DB/cache) and both reputation services
  const [keywords, reputation] = await Promise.all([activeKeywords(), checkReputation(url)])
  return save({ type: 'url', content: url, ...analyzeUrl(url, keywords, reputation) }, userId)
}

export async function scanEmail(input: string, userId?: string): Promise<ScanResult> {
  const content = input.trim()
  const keywords = await activeKeywords()
  // One lookup per message, to protect the free quotas. Links in messages can be
  // personal (password resets, invites), so they are never submitted for analysis.
  const link = riskiestLink(content, keywords)
  const [reputation, ai] = await Promise.all([link ? checkReputation(link, { submitUnknown: false }) : [], checkWithAi(content)])
  return save({ type: 'email', content, ...analyzeEmail(content, keywords, reputation, ai ? [ai] : []) }, userId)
}
