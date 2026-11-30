import { correctionOptions, normalize } from '../matching/concepts'
import type { Concept } from '../matching/concepts'
import type { FieldMetadata } from '../scanner/field'

interface LearnedMapping { siteKey: string; labelHash: string; concept: Concept; confirmedByUser: true }

async function labelHash(field: FieldMetadata): Promise<string> {
  const key = JSON.stringify([field.kind, normalize(field.label),
    ...field.sectionPath.map(section => normalize(section).replace(/^(work experience|education) \d+$/, '$1'))])
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

async function readMappings(): Promise<LearnedMapping[]> {
  const { learnedMap } = await chrome.storage.local.get('learnedMap')
  return Array.isArray(learnedMap) ? learnedMap as LearnedMapping[] : []
}

export async function mappingsFor(host: string, fields: FieldMetadata[]): Promise<Map<string, Concept>> {
  const known = new Map((await readMappings()).filter(mapping => mapping.siteKey === host && mapping.confirmedByUser === true)
    .map(mapping => [mapping.labelHash, mapping.concept]))
  const matches = new Map<string, Concept>()
  if (!known.size) return matches
  await Promise.all(fields.map(async field => {
    const concept = known.get(await labelHash(field))
    if (concept) matches.set(field.id, concept)
  }))
  return matches
}

export async function rememberMapping(host: string, field: FieldMetadata, concept: Concept): Promise<void> {
  if (!correctionOptions(field).some(option => option.concept === concept)) throw new Error('This field cannot be learned.')
  const hash = await labelHash(field)
  await navigator.locks.request('formpilot-learned', async () => {
    const before = (await readMappings()).filter(mapping => mapping.siteKey !== host || mapping.labelHash !== hash)
    const mapping: LearnedMapping = { siteKey: host, labelHash: hash, concept, confirmedByUser: true }
    await chrome.storage.local.set({ learnedMap: [...before, mapping] })
  })
}
