import type { Answer, Profile, ResumeReference } from '../profile'
import type { FieldMetadata } from '../scanner/field'
import { fieldPolicy, matchConcept, normalize, safeProfileConcept } from './concepts'
import type { Concept } from './concepts'
import { acceptsFile, countryName, dateParts, fitsConstraints, formatDate, matchOption, phoneParts } from './format'

export const confidenceThreshold = 0.6
const choiceKinds = new Set(['select', 'combobox', 'listbox', 'radio-group'])

export type SkipReason = 'blocked' | 'no-match' | 'missing-value' | 'existing-value' | 'ambiguous-entry'
  | 'wrong-format' | 'no-option' | 'already-set'

interface Row {
  id: string
  label: string
  sectionPath: string[]
  required: boolean
}

export type PlanRow = Row & (
  | { status: 'proposed'; concept: Concept | 'answer-bank'; confidence: number; value: string | boolean; optionValue?: string; awaitsOption?: boolean }
  | { status: 'skipped'; reason: SkipReason }
)

interface PlanProfile {
  profile: Profile
  answerBank: Answer[]
  resume: ResumeReference | null
}

function lookup(value: unknown, key: string): unknown {
  if (value && typeof value === 'object' && Object.hasOwn(value, key)) return (value as Record<string, unknown>)[key]
}

function workAuthorization(profile: Profile, label: string): string | undefined {
  const destination = /\b(?:to work in|work authori[sz]ation (?:in|for)) (?:the )?(.+)$/.exec(normalize(label))?.[1]
  if (!destination) return
  const country = countryName(destination)
  const matches = Object.entries(profile.preferences.workAuth).filter(([key]) => countryName(key) === country)
  if (matches.length === 1) return matches[0]?.[1]
}

function experienceYears(profile: Profile, now: Date): string | undefined {
  if (!profile.experience.length) return
  const monthNumber = (raw: string) => {
    const date = dateParts(raw)
    return date?.month ? Number(date.year) * 12 + Number(date.month) - 1 : undefined
  }
  const currentMonth = now.getFullYear() * 12 + now.getMonth()
  const periods: [number, number][] = []
  for (const job of profile.experience) {
    const start = monthNumber(job.start)
    const end = job.current ? currentMonth : monthNumber(job.end)
    if (start === undefined || end === undefined || start > end || end > currentMonth) return
    periods.push([start, end])
  }
  let months = 0
  let covered = 0
  for (const [start, end] of periods.sort((a, b) => a[0] - b[0])) {
    if (end <= covered) continue
    months += end - Math.max(start, covered)
    covered = end
  }
  return String(Math.floor(months / 12))
}

function savedValue(
  field: FieldMetadata, concept: Concept, source: PlanProfile, neighbors: ReadonlySet<Concept>, now: Date,
): string | boolean | undefined {
  const { profile, resume } = source
  const [group, key, leaf] = concept.split('.')
  if (concept === 'documents.resume') return resume && acceptsFile(resume, field.constraints.accept) ? resume.name : undefined
  if (concept === 'preferences.workAuth') return workAuthorization(profile, field.label)
  if (concept === 'experience.years') return experienceYears(profile, now)
  if (concept === 'identity.fullName') {
    const { givenName, middleName, familyName } = profile.identity
    return givenName.trim() && familyName.trim() ? [givenName, middleName, familyName].map(value => value.trim()).filter(Boolean).join(' ') : undefined
  }
  if (concept === 'address.line1' && !neighbors.has('address.line2') && !neighbors.has('address.line3')) {
    return [profile.address.line1, profile.address.line2, profile.address.line3].map(value => value.trim()).filter(Boolean).join(', ')
  }
  if (concept === 'contact.phone.national' || concept === 'contact.phone.countryCode') {
    const phone = phoneParts(profile.contact.phone)
    if (concept === 'contact.phone.countryCode') return phone.code
    return neighbors.has('contact.phone.countryCode') || field.hints.autocomplete.split(/\s+/).includes('tel-national')
      ? phone.national : phone.international
  }
  if (concept === 'contact.phone.ext') return /^\d+$/.test(profile.contact.phone.ext.trim()) ? profile.contact.phone.ext.trim() : undefined
  if (group === 'edu' || group === 'exp') {
    const index = field.repeatIndex ?? 0
    const jobOrSchool = group === 'edu' ? profile.education[index] : profile.experience[index]
    if (group === 'exp' && key === 'end' && profile.experience[index]?.current) return
    const raw = lookup(jobOrSchool, key!)
    if (key === 'start' || key === 'end') return typeof raw === 'string' ? formatDate(raw, field) : undefined
    if (group === 'exp' && key === 'description' && typeof raw === 'string' && !raw.trim()) {
      return profile.experience[index]?.bullets.join('\n')
    }
    if (typeof raw === 'string' || typeof raw === 'boolean') return raw
    return
  }
  const root = lookup(profile, group!)
  const raw = leaf ? lookup(lookup(root, key!), leaf) : key ? lookup(root, key) : root
  if (typeof raw === 'string' || typeof raw === 'boolean') return raw
  if (Array.isArray(raw)) return raw.join(', ')
}

function answerFor(field: FieldMetadata, answers: Answer[]): string | undefined {
  if (field.kind === 'file' || field.kind === 'checkbox') return
  const label = normalize(field.label)
  if (!label || ['id', 'name', 'placeholder', 'none'].includes(field.hints.labelSource)) return
  const candidates = new Set(answers.filter(answer => (answer.source === 'user' || answer.source === 'llm-approved')
    && label === normalize(answer.questionPattern)).map(answer => answer.answer.trim()).filter(Boolean))
  if (candidates.size === 1) return candidates.values().next().value
}

function hasExistingValue(field: FieldMetadata, concept: Concept | 'answer-bank'): boolean {
  const current = field.currentValue
  if (Array.isArray(current)) return current.length !== 0
  if (typeof current === 'boolean') return current
  const value = current.trim()
  if (!value) return false
  if (concept === 'exp.description' && /^\d{1,2}$/.test(value)) return false
  if (field.kind === 'email' && !/^[^\s@]+@[^\s@]+$/.test(value)) return false
  return true
}

function sameContext(field: FieldMetadata): string {
  return JSON.stringify([field.scopeId, ...field.sectionPath.map(normalize)])
}

export function buildPlan(fields: FieldMetadata[], source: PlanProfile, now = new Date(), learned?: ReadonlyMap<string, Concept>): PlanRow[] {
  const matches = fields.map(field => matchConcept(field, learned?.get(field.id)))
  const context = new Map<string, Set<Concept>>()
  const repeated = new Map<string, number>()
  const repeatKey = (field: FieldMetadata, concept: Concept) => JSON.stringify([field.scopeId, field.repeatIndex ?? 0, concept])
  for (const [index, field] of fields.entries()) {
    const match = matches[index]
    if (!match || match.confidence < confidenceThreshold) continue
    const key = sameContext(field)
    const neighbors = context.get(key) ?? new Set<Concept>()
    neighbors.add(match.concept)
    context.set(key, neighbors)
    const entry = repeatKey(field, match.concept)
    repeated.set(entry, (repeated.get(entry) ?? 0) + 1)
  }

  return fields.map((field, index) => {
    const row: Row = { id: field.id, label: field.label, sectionPath: field.sectionPath, required: field.required }
    const skip = (reason: SkipReason): PlanRow => ({ ...row, status: 'skipped', reason })
    const policy = fieldPolicy(field)
    const match = matches[index]
    if (policy === 'blocked' || policy === 'sensitive' && (!match || !safeProfileConcept(match.concept))) return skip('blocked')
    if (match && /^(edu|exp)\./.test(match.concept) && (repeated.get(repeatKey(field, match.concept)) ?? 0) > 1) return skip('ambiguous-entry')

    const fromBank = !match && policy === 'normal' ? answerFor(field, source.answerBank) : undefined
    if (!match && !fromBank) return skip('no-match')
    const concept = match?.concept ?? 'answer-bank'
    let confidence = match?.confidence ?? 0.98
    if (confidence < confidenceThreshold) return skip('no-match')

    let value = match ? savedValue(field, match.concept, source, context.get(sameContext(field)) ?? new Set(), now) : fromBank
    if (typeof value === 'string') value = value.trim()
    if (value === undefined || value === '') return skip('missing-value')
    if (field.currentValue === value) return skip('already-set')
    if (hasExistingValue(field, concept)) return skip('existing-value')
    if (typeof value === 'boolean') return { ...row, status: 'proposed', concept, confidence, value }

    if (choiceKinds.has(field.kind)) {
      const option = matchOption(value, field.options, concept, policy === 'sensitive')
      if (!option && !field.options.length && (field.kind === 'combobox' || field.kind === 'listbox')) {
        return { ...row, status: 'proposed', concept, confidence: Math.min(confidence, 0.9), value, awaitsOption: true }
      }
      if (!option) return skip('no-option')
      confidence = Math.min(confidence, option.score)
      value = option.option.label
      return { ...row, status: 'proposed', concept, confidence, value, optionValue: option.option.value }
    }
    if (field.kind !== 'file' && !fitsConstraints(value, field)) return skip('wrong-format')
    return { ...row, status: 'proposed', concept, confidence, value }
  })
}
