import type { FieldKind, FieldMetadata } from '../scanner/field'

const text: readonly FieldKind[] = ['text', 'textarea', 'contenteditable']
const choice: readonly FieldKind[] = ['select', 'combobox', 'listbox', 'radio-group']
const entry = [...text, ...choice] as const
const phone = [...entry, 'tel'] as const
const numeric = [...entry, 'number'] as const
const dates = [...text, 'date', 'month-year', 'number', 'select', 'combobox'] as const

type Section = 'education' | 'experience'
type Rule = { labels: string; kinds: readonly FieldKind[]; section?: Section; scopedLabels?: string }
const definitions = {
  'identity.givenName': { labels: 'given name|given names|first name|legal first name|forename|nombre', kinds: text },
  'identity.middleName': { labels: 'middle name|middle names|legal middle name|segundo nombre', kinds: text },
  'identity.familyName': { labels: 'family name|family or last name|last name|legal last name|surname|apellido|apellidos', kinds: text },
  'identity.fullName': { labels: 'full name|legal name|legal full name|nombre completo', kinds: text },
  'identity.preferredName': { labels: 'preferred name|preferred first name', kinds: text },
  'identity.pronouns': { labels: 'pronouns|personal pronouns', kinds: entry },
  'contact.email': { labels: 'email|e mail|email address|e mail address|correo electrónico', kinds: [...text, 'email'] },
  'contact.phone.countryCode': { labels: 'country phone code|phone country code|country calling code|phone country calling code|international dialing code|dialing code|dial code', kinds: phone },
  'contact.phone.national': { labels: 'phone|phone number|telephone|telephone number|mobile|mobile phone|mobile phone number|cell phone|cell phone number|teléfono', kinds: phone },
  'contact.phone.ext': { labels: 'phone extension|phone number extension|telephone extension|extension|ext', kinds: [...phone, 'number'] },
  'address.line1': { labels: 'address|street address|address line 1|street address line 1', kinds: text },
  'address.line2': { labels: 'address line 2|street address line 2|apartment suite unit|apartment or suite', kinds: text },
  'address.line3': { labels: 'address line 3|street address line 3', kinds: text },
  'address.city': { labels: 'city|town|city or town|locality|ciudad', kinds: entry },
  'address.state': { labels: 'state|province|region|state or province|state province|state region', kinds: entry },
  'address.postal': { labels: 'zip|zip code|postal code|zip postal code|post code|postcode|código postal', kinds: [...text, 'number'] },
  'address.country': { labels: 'country|country or territory|country region|country of residence|país', kinds: entry },
  'links.linkedin': { labels: 'linkedin|linkedin url|linkedin profile|linkedin profile url', kinds: text },
  'links.github': { labels: 'github|github url|github profile|github profile url', kinds: text },
  'links.portfolio': { labels: 'portfolio|portfolio url|personal website|personal website url|portfolio website|website', kinds: text },
  'edu.school': { labels: 'school|school name|university|university name|college|college name|school or university|educational institution', kinds: entry },
  'edu.degree': { labels: 'degree|degree type|qualification|degree or qualification', kinds: entry },
  'edu.field': { labels: 'field of study|major|academic discipline|area of study', kinds: entry },
  'edu.start': { labels: 'education start date|school start date|enrollment date', scopedLabels: 'from|start|start date|start year', section: 'education', kinds: dates },
  'edu.end': { labels: 'graduation date|graduation year|education end date', scopedLabels: 'to|end|end date|end year', section: 'education', kinds: dates },
  'edu.gpa': { labels: 'gpa|overall gpa|grade point average', kinds: numeric },
  'edu.location': { labels: 'school location|university location', scopedLabels: 'location', section: 'education', kinds: entry },
  'exp.title': { labels: 'job title|position title|employment title|current job title|role title', scopedLabels: 'title|position|role', section: 'experience', kinds: entry },
  'exp.company': { labels: 'employer|employer name|current employer|company name', scopedLabels: 'company|organization|organisation', section: 'experience', kinds: entry },
  'exp.location': { labels: 'job location|employment location', scopedLabels: 'location', section: 'experience', kinds: entry },
  'exp.start': { labels: 'employment start date|job start date', scopedLabels: 'from|start|start date|start year', section: 'experience', kinds: dates },
  'exp.end': { labels: 'employment end date|job end date', scopedLabels: 'to|end|end date|end year', section: 'experience', kinds: dates },
  'exp.current': { labels: 'i currently work here|currently work here|this is my current job|current position', kinds: ['checkbox'] },
  'exp.description': { labels: 'role description|job description|job responsibilities', scopedLabels: 'description|responsibilities|duties', section: 'experience', kinds: text },
  'experience.years': { labels: 'years of experience|total years of experience|years of professional experience|how many years of experience do you have', kinds: numeric },
  skills: { labels: 'skills|technical skills|relevant skills', kinds: text },
  certifications: { labels: 'certifications|professional certifications|licenses and certifications', kinds: text },
  languages: { labels: 'languages|languages spoken', kinds: text },
  'preferences.salary': { labels: 'salary expectations|expected salary|desired salary|expected compensation|what are your salary expectations', kinds: numeric },
  'preferences.noticePeriod': { labels: 'notice period|what is your notice period', kinds: numeric },
  'preferences.relocation': { labels: 'willing to relocate|are you willing to relocate|willingness to relocate|open to relocation', kinds: entry },
  'preferences.remote': { labels: 'remote work preference|work location preference|work arrangement preference', kinds: entry },
  'preferences.workAuth': { labels: 'work authorization|work authorisation', kinds: entry },
  'preferences.sponsorship': { labels: 'sponsorship|visa sponsorship|do you require sponsorship|will you require sponsorship|do you require visa sponsorship|will you require visa sponsorship|will you now or in the future require sponsorship|will you now or in the future require visa sponsorship', kinds: entry },
  'eeo.gender': { labels: 'gender|gender identity', kinds: entry },
  'eeo.race': { labels: 'race|ethnicity|race or ethnicity|race ethnicity', kinds: entry },
  'eeo.veteran': { labels: 'veteran status|protected veteran status', kinds: entry },
  'eeo.disability': { labels: 'disability status|disability self identification', kinds: entry },
  'documents.resume': { labels: 'resume|résumé|cv|curriculum vitae|upload resume|upload your resume|resume cv', kinds: ['file'] },
  'documents.coverLetterTemplate': { labels: 'cover letter', kinds: ['textarea', 'contenteditable'] },
} satisfies Record<string, Rule>

export type Concept = keyof typeof definitions
export type Match = { concept: Concept; confidence: number }

export function normalize(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .toLowerCase().replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ')
}

const rules = (Object.entries(definitions) as [Concept, Rule][]).map(([concept, rule]) => ({
  ...rule, concept,
  exact: new Set(rule.labels.split('|').map(normalize)),
  contextual: new Set(rule.scopedLabels?.split('|').map(normalize) ?? []),
}))

const completion: Readonly<Record<string, Concept>> = {
  'given-name': 'identity.givenName', 'additional-name': 'identity.middleName',
  'family-name': 'identity.familyName', 'nickname': 'identity.preferredName', name: 'identity.fullName',
  email: 'contact.email', tel: 'contact.phone.national', 'tel-national': 'contact.phone.national',
  'tel-country-code': 'contact.phone.countryCode', 'tel-extension': 'contact.phone.ext',
  'street-address': 'address.line1', 'address-line1': 'address.line1', 'address-line2': 'address.line2',
  'address-line3': 'address.line3', 'address-level2': 'address.city', 'address-level1': 'address.state',
  'postal-code': 'address.postal', country: 'address.country', 'country-name': 'address.country',
}

const protectedText = /\b(?:consent|opt in|optin|whatsapp|marketing|privacy policy|terms and conditions|terms of use|certify|attest|acknowledge|felony|criminal history|criminal conviction|background check|social security|ssn|government id|passport|national id|drivers license|aadhaar|tax id|password|credit card|card number|cvv|bank account)\b/u
const sensitiveText = /\b(?:sponsor\w*|visa|work authori[sz]\w*|authori[sz]ed to work|right to work|eligible to work|entitled to work|work permit|immigration|citizen\w*|gender|race|ethnicity|veteran|disabilit\w*|equal employment opportunity)\b/u

const identityName = (concept: Concept) => concept.startsWith('identity.') && concept !== 'identity.pronouns'

export function fieldPolicy(field: Pick<FieldMetadata, 'label' | 'hints' | 'sectionPath'>): 'blocked' | 'sensitive' | 'normal' {
  const signal = normalize([field.label, field.hints.name, field.hints.domId, field.hints.placeholder].join(' '))
  if (protectedText.test(signal) || /\b(?:i agree|agree to|i accept|text messages|sms alerts|subscribe to)\b/u.test(signal)
    || /(?:^|\s)(?:cc-|current-password\b|new-password\b|one-time-code\b)/i.test(field.hints.autocomplete)) return 'blocked'
  const section = normalize(field.sectionPath.join(' '))
  return sensitiveText.test(signal) || /\b(?:voluntary disclosures|self identification|equal opportunity)\b/u.test(section)
    ? 'sensitive' : 'normal'
}

export function safeProfileConcept(concept: Concept): boolean {
  return concept.startsWith('eeo.') || concept === 'preferences.workAuth' || concept === 'preferences.sponsorship'
}

function sectionFor(field: Pick<FieldMetadata, 'sectionPath'>): Section | undefined {
  for (const name of field.sectionPath.toReversed().map(normalize)) {
    if (/^(education|academic background|education history|education and training)(?: \d+)?$/.test(name)) return 'education'
    if (/^(experience|work experience|professional experience|employment|employment history|work history)(?: \d+)?$/.test(name)) return 'experience'
  }
}

function canonicalLabel(label: string): string {
  return normalize(label).replace(/\s+(?:required|optional)$/, '')
}

type MatchField = Pick<FieldMetadata, 'kind' | 'label' | 'hints' | 'sectionPath'>

function allowedRules(field: MatchField, policy: ReturnType<typeof fieldPolicy>, section: Section | undefined) {
  const localName = /\blocal\b/.test(normalize([field.label, field.hints.name, field.hints.domId].join(' ')))
  return rules.filter(rule => rule.kinds.includes(field.kind) && !(localName && identityName(rule.concept))
    && (policy !== 'sensitive' || safeProfileConcept(rule.concept))
    && (policy !== 'normal' || !safeProfileConcept(rule.concept))
    && !(section === 'education' && rule.concept.startsWith('exp.'))
    && !(section === 'experience' && rule.concept.startsWith('edu.')))
}

export function correctionOptions(field: MatchField): { concept: Concept; label: string }[] {
  if (fieldPolicy(field) !== 'normal' || !normalize(field.label) || ['checkbox', 'file', 'contenteditable'].includes(field.kind)) return []
  return allowedRules(field, 'normal', sectionFor(field)).map(rule => ({ concept: rule.concept, label: rule.labels.split('|')[0]! }))
}

export function matchConcept(field: MatchField, learned?: Concept): Match | undefined {
  const label = canonicalLabel(field.label)
  const policy = fieldPolicy(field)
  if (policy === 'blocked') return
  const section = sectionFor(field)
  const hints = field.hints
  const allowed = allowedRules(field, policy, section)
  if (learned && correctionOptions(field).some(option => option.concept === learned)) return { concept: learned, confidence: 0.99 }

  if (policy === 'sensitive' && /\b(?:eligible|authori[sz]ed|entitled|legal right) to work in\b/.test(label)
    && !/\b(?:without|sponsor\w*|unless|citizen\w*)\b/.test(label) && allowed.some(rule => rule.concept === 'preferences.workAuth')) {
    return { concept: 'preferences.workAuth', confidence: 0.96 }
  }

  const exact = allowed.find(rule => rule.exact.has(label)
    || (rule.section === section && rule.contextual.has(label)))
  const token = hints.autocomplete.toLowerCase().split(/\s+/).findLast(value => Object.hasOwn(completion, value))
  const auto = token && allowed.find(rule => rule.concept === completion[token])
  if (policy === 'sensitive') return exact && { concept: exact.concept, confidence: 0.98 }

  if (auto && !exact) {
    const semanticLabel = label && ['explicit', 'wrapping', 'labelledby', 'aria-label', 'nearby'].includes(hints.labelSource)
    if (!semanticLabel || (label === 'name' && identityName(auto.concept))) {
      return { concept: auto.concept, confidence: 0.99 }
    }
  }
  if (exact) return { concept: exact.concept, confidence: exact.exact.has(label) ? 0.98 : 0.9 }

  const meaningfulLabel = label && !['id', 'name', 'placeholder', 'none'].includes(hints.labelSource)
  const candidates = new Map<Concept, number>()
  for (const rule of allowed) {
    const fallback = [hints.name, hints.domId, hints.placeholder].some(value => {
      const signal = canonicalLabel(value)
      return rule.exact.has(signal) || (rule.section === section && rule.contextual.has(signal))
    })
    const tokens = label.split(' ')
    const qualified = tokens.length > 2 && /^(?:your|current|primary|home|personal)$/.test(tokens[0]!)
      && rule.exact.has(tokens.slice(1).join(' '))
    if (qualified) candidates.set(rule.concept, 0.82)
    else if ((!meaningfulLabel || label === 'value') && fallback) candidates.set(rule.concept, 0.7)
  }
  const ranked = [...candidates].sort((a, b) => b[1] - a[1])
  const best = ranked[0]
  return best && (!ranked[1] || best[1] - ranked[1][1] >= 0.1) ? { concept: best[0], confidence: best[1] } : undefined
}
