import { emptyEducation, emptyExperience } from '../profile'
import type { Education, Experience, Profile } from '../profile'

type Section = 'header' | 'education' | 'experience' | 'skills' | 'certifications' | 'languages' | 'other'
type ResumeLists = Pick<Profile, 'education' | 'experience' | 'skills' | 'certifications' | 'languages'>

const headings: Record<string, Section> = {
  education: 'education',
  qualifications: 'education',
  experience: 'experience',
  'work experience': 'experience',
  'professional experience': 'experience',
  employment: 'experience',
  'employment history': 'experience',
  skills: 'skills',
  'technical skills': 'skills',
  certifications: 'certifications',
  'licenses and certifications': 'certifications',
  languages: 'languages',
  'summary': 'other',
  'professional summary': 'other',
  'profile': 'other',
  objective: 'other',
  projects: 'other',
  'selected projects': 'other',
  awards: 'other',
  publications: 'other',
  volunteering: 'other',
  references: 'other',
}

export interface ResumeDraft extends ResumeLists {
  identity: Partial<Profile['identity']>
  email?: string
  phone?: Profile['contact']['phone']
  links: Partial<Pick<Profile['links'], 'linkedin' | 'github' | 'portfolio'>>
}

const monthNames = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?'
const dateToken = '(?:\\d{4}(?:-\\d{2}(?:-\\d{2})?)?|\\d{1,2}/\\d{4}|(?:' + monthNames + ')\\.?\\s+\\d{4})'
const dateRange = new RegExp('^(' + dateToken + ')\\s*(?:[-–—]|\\bto\\b)\\s*(' + dateToken + '|present|current|now)$', 'i')
const monthNumbers = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

function normalizeDate(value: string): string {
  if (/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(value)) return value
  const parts = /^(\d{1,2})\/(\d{4})$/.exec(value)
  if (parts) return parts[2] + '-' + parts[1]!.padStart(2, '0')
  const month = monthNumbers.indexOf(value.slice(0, 3).toLowerCase()) + 1
  if (month && /\d{4}$/.test(value)) return value.slice(-4) + '-' + String(month).padStart(2, '0')
  return ''
}

function datesFrom(line: string) {
  const range = dateRange.exec(line)
  if (!range) return
  const current = /^(present|current|now)$/i.test(range[2]!)
  return { start: normalizeDate(range[1]!), end: current ? '' : normalizeDate(range[2]!), current }
}

function sectionLines(text: string): Record<Section, string[]> {
  const sections: Record<Section, string[]> = {
    header: [], education: [], experience: [], skills: [], certifications: [], languages: [], other: [],
  }
  let section: Section = 'header'
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/\s+/g, ' ')
    if (!line) continue
    const label = line.replace(/:$/, '').toLowerCase()
    if (Object.hasOwn(headings, label)) section = headings[label]!
    else sections[section].push(line)
  }
  return sections
}

function listValues(lines: string[], separator: RegExp): string[] {
  return Array.from(new Set(lines.flatMap(line => line.split(separator))
    .map(value => value.trim().replace(/^[•▪●]\s*/, ''))
    .filter(Boolean)))
}

function extractIdentity(header: string[], hasContact: boolean): ResumeDraft['identity'] {
  const named: ResumeDraft['identity'] = {}
  for (const line of header) {
    const value = /^(given name|first name|middle name|family name|last name|surname|preferred name):\s*(.+)$/i.exec(line)
    if (!value) continue
    const label = value[1]!.toLowerCase()
    if (label === 'given name' || label === 'first name') named.givenName = value[2]
    else if (label === 'middle name') named.middleName = value[2]
    else if (label === 'preferred name') named.preferredName = value[2]
    else named.familyName = value[2]
  }
  if (Object.keys(named).length) return named

  const firstLine = header[0]?.replace(/^(full )?name:\s*/i, '')
  if (!firstLine || !hasContact || roleWords.test(firstLine)
    || /^(résumé|resume|curriculum vitae)\b/i.test(firstLine)) return {}
  const name = /^([\p{L}\p{M}][\p{L}\p{M}’'-]*) ([\p{L}\p{M}][\p{L}\p{M}’'-]*)$/u.exec(firstLine)
  return name ? { givenName: name[1], familyName: name[2] } : {}
}

function extractPhone(header: string[]): ResumeDraft['phone'] {
  const candidates: Profile['contact']['phone'][] = []
  for (const part of header.flatMap(line => line.split(/[|•]/))) {
    const value = part.trim().replace(/^(phone|mobile|tel(?:ephone)?):\s*/i, '')
    const phone = /^(?:(\+\d{1,3})[\s-]+)?([+\d(][\d(). -]+?)(?:\s+(?:ext\.?|x)\s*(\d{1,8}))?$/i.exec(value)
    if (!phone || /^(?:\d{4}\s*-\s*\d{4}|\d{3}-\d{2}-\d{4})$/.test(value)) continue
    const digits = phone[2]!.replace(/\D/g, '')
    const minimum = value === part.trim() && !value.startsWith('+') ? 10 : 7
    if (digits.length < minimum || digits.length > 15) continue
    const national = phone[2]!.startsWith('+') ? '+' + digits : digits
    if (!candidates.some(candidate => candidate.national === national && candidate.countryCode === (phone[1] ?? ''))) {
      candidates.push({ countryCode: phone[1] ?? '', national, ext: phone[3] ?? '' })
    }
  }
  return candidates.length === 1 ? candidates[0] : undefined
}

function contactLinks(header: string[]): ResumeDraft['links'] {
  const links: ResumeDraft['links'] = {}
  for (const part of header.flatMap(line => line.split(/[|•]/))) {
    const value = part.trim().replace(/^(linkedin|github|portfolio|website):\s*/i, '')
    if (/^(?:https?:\/\/)?(?:[a-z]{2,3}\.|www\.)?linkedin\.com\/in\/[\w%/-]+\/?$/i.test(value)) {
      links.linkedin = /^https?:/i.test(value) ? value : 'https://' + value
    } else if (/^(?:https?:\/\/)?(?:www\.)?github\.com\/[\w-]+\/?$/i.test(value)) {
      links.github = /^https?:/i.test(value) ? value : 'https://' + value
    } else if (/^\s*(portfolio|website):/i.test(part) && /^https?:\/\/[^\s]+$/i.test(value)) {
      links.portfolio = value
    }
  }
  return links
}

function educationFrom(lines: string[]): Education[] {
  const entries: Education[] = []
  let entry: Education | undefined
  for (const line of lines) {
    for (const part of line.split(/\s*\|\s*/)) {
      const labeled = /^(school|university|college|degree|field(?: of study)?|major|gpa|location|graduation(?: year)?):\s*(.+)$/i.exec(part)
      const value = labeled?.[2] ?? part
      const label = labeled?.[1]?.toLowerCase() ?? ''
      const dates = datesFrom(value)
      const degree = label === 'degree' || (!label && /^(associate|bachelor|master|doctor|ph\.?d\b|b\.?(?:a|s|sc|tech|eng)\b|m\.?(?:a|s|sc|ba|tech|eng)\b)/i.test(value))
      const school = /^(school|university|college)$/.test(label)
        || (!label && !degree && /\b(university|college|institute|polytechnic)\b/i.test(value))

      if (school || degree) {
        if (!entry || (school && entry.school) || (degree && entry.degree)) {
          entry = emptyEducation()
          entries.push(entry)
        }
        if (school) entry.school = value
        else entry.degree = value
      } else if (entry) {
        if (dates) {
          entry.start = dates.start
          entry.end = dates.end
        } else if (/^graduation/.test(label) || /^\d{4}$/.test(value)) entry.end = normalizeDate(value)
        else if (/^(field|major)/.test(label)) entry.field = value
        else if (label === 'gpa') entry.gpa = value
        else if (label === 'location') entry.location = value
      }
    }
  }
  return entries
}

const roleWords = /\b(engineer|designer|analyst|manager|developer|lead|director|intern|specialist|consultant|coordinator|associate|assistant|researcher|officer|teacher|writer|architect|scientist|technician|supervisor|administrator|recruiter|nurse)\b/i

function experienceFrom(lines: string[]): Experience[] {
  const entries: Experience[] = []
  let entry: Experience | undefined
  for (const line of lines) {
    const labeled = /^(job title|title|role|company|employer|location|description):\s*(.+)$/i.exec(line)
    const label = labeled?.[1]?.toLowerCase() ?? ''
    const value = labeled?.[2] ?? line
    const [left, right, date, extra] = value.split(/\s*\|\s*/)
    const role = /^(job title|title|role)$/.test(label)
    const company = /^(company|employer)$/.test(label)
    const bullet = /^[•▪●-]\s+(.+)$/.exec(value)
    const paired = !label && !bullet && left && right && !extra && (roleWords.test(left) !== roleWords.test(right))
      && !datesFrom(left) && !datesFrom(right) && (!date || !!datesFrom(date))

    if (paired) {
      const dates = date ? datesFrom(date) : undefined
      entry = {
        ...emptyExperience(), ...dates,
        title: roleWords.test(left) ? left : right,
        company: roleWords.test(left) ? right : left,
      }
      entries.push(entry)
    } else if (role || company) {
      if (!entry || (role && entry.title) || (company && entry.company)) {
        entry = emptyExperience()
        entries.push(entry)
      }
      if (role) entry.title = value
      else entry.company = value
    } else if (entry) {
      const dates = datesFrom(value)
      if (dates) Object.assign(entry, dates)
      else if (label === 'location') entry.location = value
      else if (label === 'description') entry.description = value
      else if (bullet?.[1]) entry.bullets.push(bullet[1])
    }
  }
  return entries
}

export function parseResume(text: string): ResumeDraft {
  const sections = sectionLines(text)
  const emails = new Set(sections.header.join(' ').match(/[\w.%+-]+@[\w.-]+\.[a-z]{2,}\b/gi) ?? [])
  const email = emails.size === 1 ? emails.values().next().value : undefined
  const phone = extractPhone(sections.header)
  return {
    identity: extractIdentity(sections.header, Boolean(email || phone)),
    email,
    phone,
    links: contactLinks(sections.header),
    education: educationFrom(sections.education),
    experience: experienceFrom(sections.experience),
    skills: listValues(sections.skills, /[,;|•]/),
    certifications: listValues(sections.certifications, /[;|•]/),
    languages: listValues(sections.languages, /[,;|•]/),
  }
}

export function mergeResume(profile: Profile, draft: ResumeDraft): { profile: Profile; added: number } {
  const merged = structuredClone(profile)
  let added = 0
  function fillFields<T extends object>(target: T, values: Partial<T>) {
    for (const key of Object.keys(values) as (keyof T)[]) {
      const value = values[key]
      if (!target[key] && value) {
        target[key] = value
        added++
      }
    }
  }
  fillFields(merged.identity, draft.identity)
  fillFields(merged.links, draft.links)
  fillFields(merged.contact, { email: draft.email })
  if (draft.phone && !Object.values(profile.contact.phone).some(Boolean)) {
    fillFields(merged.contact.phone, draft.phone)
  }
  const lists: ResumeLists = merged
  function fillList<K extends keyof ResumeLists>(key: K) {
    if (lists[key].length || !draft[key].length) return
    lists[key] = structuredClone(draft[key])
    added += draft[key].length
  }
  fillList('education')
  fillList('experience')
  fillList('skills')
  fillList('certifications')
  fillList('languages')
  return { profile: merged, added }
}
