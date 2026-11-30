import type { FieldMetadata, FieldOptionMetadata } from '../scanner/field'
import type { ResumeReference } from '../profile'
import { normalize } from './concepts'
import type { Concept } from './concepts'

export interface DateParts { year: string; month?: string; day?: string }
const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

export function dateParts(raw: string): DateParts | undefined {
  const value = raw.trim()
  const iso = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(value)
  const numeric = /^(\d{1,2})\/(\d{4})$/.exec(value)
  const written = /^([a-z]+)\.?\s+(\d{4})$/i.exec(value)
  const namedMonth = written && months.findIndex(month =>
    [month, month.slice(0, 3)].some(name => name.toLowerCase() === written[1]!.toLowerCase())) + 1
  const year = iso?.[1] ?? numeric?.[2] ?? (namedMonth ? written?.[2] : undefined)
  if (!year || year === '0000') return
  const month = iso?.[2] ?? numeric?.[1]?.padStart(2, '0') ?? (namedMonth ? String(namedMonth).padStart(2, '0') : undefined)
  const day = iso?.[3]
  if (month && (Number(month) < 1 || Number(month) > 12)) return
  if (day) {
    const isoDate = year + '-' + month + '-' + day
    const calendarDate = new Date(isoDate + 'T00:00:00Z')
    if (!Number.isFinite(calendarDate.getTime()) || calendarDate.toISOString().slice(0, 10) !== isoDate) return
  }
  return { year, month, day }
}

export function formatDate(raw: string, field: FieldMetadata): string | undefined {
  const date = dateParts(raw)
  if (!date) return
  const { year, month, day } = date
  const hint = field.hints.placeholder.trim().toLowerCase()
  const label = normalize(field.label)
  if (field.hints.inputType === 'date' || hint === 'yyyy-mm-dd') return month && day ? [year, month, day].join('-') : undefined
  if (field.hints.inputType === 'month' || hint === 'yyyy-mm') return month ? [year, month].join('-') : undefined
  if (field.kind === 'date') return
  if (field.kind === 'month-year' || /^mm[/-]yyyy$/.test(hint)) {
    return month ? month + (hint === 'mm-yyyy' ? '-' : '/') + year : undefined
  }
  if (hint === 'month yyyy' || hint === 'mmm yyyy') {
    const name = month && months[Number(month) - 1]
    return name ? (hint === 'mmm yyyy' ? name.slice(0, 3) : name) + ' ' + year : undefined
  }
  if (hint === 'yyyy' || /\byear$/.test(label) || field.kind === 'number') return year
  const pattern = field.constraints.pattern
  if (pattern && month) {
    const candidates = [[year, month, day].filter(Boolean).join('-'), month + '/' + year, month + '-' + year]
    return candidates.find(value => fitsConstraints(value, field))
  }
  return [year, month, day].filter(Boolean).join('-')
}

export function phoneParts(phone: { countryCode: string; national: string }): { code: string; national: string; international: string } {
  const raw = phone.national.trim()
  const explicit = /^\s*\+?([1-9]\d{0,2})\s*$/.exec(phone.countryCode)?.[1] ?? ''
  const separated = /^\+([1-9]\d{0,2})[\s-]+(\(?\d.*)$/.exec(raw)
  const code = explicit || separated?.[1] || ''
  const digits = raw.replace(/\D/g, '')
  if ((explicit && separated && explicit !== separated[1])
    || (raw && (!/^\+?[\d().\s-]+$/.test(raw) || digits.length > 15))) {
    return { code: '', national: '', international: '' }
  }
  const isInternational = raw.startsWith('+')
  const national = isInternational
    ? code && digits.startsWith(code) && digits.length > code.length ? digits.slice(code.length) : ''
    : digits
  return {
    code: code ? '+' + code : '',
    national,
    international: isInternational && digits ? '+' + digits : code && digits ? '+' + code + digits : national,
  }
}

export function acceptsFile(file: Pick<ResumeReference, 'name' | 'type'>, accept: string | undefined): boolean {
  const tokens = accept?.toLowerCase().split(',').map(token => token.trim()).filter(Boolean) ?? []
  return !tokens.length || tokens.some(token => {
    if (token.startsWith('.')) return file.name.toLowerCase().endsWith(token)
    if (token.endsWith('/*')) return file.type.toLowerCase().startsWith(token.slice(0, -1))
    return token === file.type.toLowerCase()
  })
}

function standardPattern(pattern: string, value: string): boolean {
  // Only evaluate the flat forms commonly used by job forms. Limit variable repetitions
  // so a site-provided pattern cannot cause exponential backtracking in the popup.
  if (pattern.length > 160 || value.length > 256) return false
  const escaped = pattern.replace(/\\./g, 'L').replace(/\[[^\]]*\]/g, 'C')
  const fixed = escaped.replace(/\{\d{1,3}\}/g, '')
  if (/[()|{}]|[^\\]\^/.test(fixed) || (fixed.match(/[?+*]/g)?.length ?? 0) > 1) return false
  try {
    return new RegExp('^(?:' + pattern + ')$', 'v').test(value)
  } catch {
    // Browsers ignore an invalid HTML pattern.
    return true
  }
}

export function fitsConstraints(value: string, field: Pick<FieldMetadata, 'constraints' | 'kind'>): boolean {
  const { minLength, maxLength, min, max, step, pattern } = field.constraints
  if (minLength !== undefined && value.length < minLength || maxLength !== undefined && value.length > maxLength) return false
  if (pattern && !standardPattern(pattern, value)) return false
  if (field.kind === 'number') {
    if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) return false
    const number = Number(value)
    if (!Number.isFinite(number) || (min && number < Number(min)) || (max && number > Number(max))) return false
    const delta = Number(step ?? 1)
    if (Number.isFinite(delta) && delta > 0) {
      const increments = (number - Number(min ?? 0)) / delta
      if (Math.abs(increments - Math.round(increments)) > 1e-9) return false
    }
  }
  if (field.kind === 'date' && ((min && value < min) || (max && value > max))) return false
  if (field.kind === 'email' && !/^[^\s@]+@[^\s@]+$/.test(value)) return false
  return true
}

const regionNames = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' })
export function countryName(value: string): string {
  const stripped = value.trim().replace(/\s*\(?\+\d{1,3}\)?\s*/g, ' ')
  const normalized = normalize(stripped)
  switch (normalized) {
    case 'usa': case 'u s': case 'u s a': case 'united states of america': return 'united states'
    case 'uk': case 'u k': return 'united kingdom'
  }
  if (/^[a-z]{2}$/i.test(stripped.trim())) return normalize(regionNames.of(stripped.trim().toUpperCase()) ?? stripped)
  return normalized
}

const degreeAliases: Record<string, [string, string]> = {
  btech: ['bachelor of technology', 'bachelor'], bacheloroftechnology: ['bachelor of technology', 'bachelor'],
  bsc: ['bachelor of science', 'bachelor'], bs: ['bachelor of science', 'bachelor'], bachelorofscience: ['bachelor of science', 'bachelor'],
  ba: ['bachelor of arts', 'bachelor'], bachelorofarts: ['bachelor of arts', 'bachelor'],
  bba: ['bachelor of business administration', 'bachelor'],
  beng: ['bachelor of engineering', 'bachelor'], be: ['bachelor of engineering', 'bachelor'], bachelorofengineering: ['bachelor of engineering', 'bachelor'],
  mtech: ['master of technology', 'master'], masteroftechnology: ['master of technology', 'master'],
  msc: ['master of science', 'master'], ms: ['master of science', 'master'], masterofscience: ['master of science', 'master'],
  mba: ['master of business administration', 'master'], masterofbusinessadministration: ['master of business administration', 'master'],
  phd: ['doctor of philosophy', 'doctor'], doctorofphilosophy: ['doctor of philosophy', 'doctor'],
}
const degreeLevel: Record<string, string> = {
  bachelor: 'bachelor', bachelors: 'bachelor', bachelorsdegree: 'bachelor',
  master: 'master', masters: 'master', mastersdegree: 'master',
  doctorate: 'doctor', doctoraldegree: 'doctor', doctoratedegree: 'doctor',
}

function degreeScore(raw: string, option: string): number {
  const left = normalize(raw).replace(/ /g, '')
  const right = normalize(option).replace(/ /g, '')
  const source = degreeAliases[left]
  const destination = degreeAliases[right]
  if (source && destination && source[0] === destination[0]) return 0.97
  const generic = degreeLevel[right]
  if (generic && (degreeLevel[left] === generic || source?.[1] === generic)) return 0.9
  return 0
}

function similarity(left: string, right: string): number {
  if (left.length < 5 || right.length < 5 || left.length > 96 || right.length > 96) return 0
  const length = Math.max(left.length, right.length)
  if (Math.abs(left.length - right.length) / length > 0.15) return 0
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index)
  for (let i = 1; i <= left.length; i++) {
    const next = [i]
    for (let j = 1; j <= right.length; j++) {
      next[j] = Math.min(previous[j]! + 1, next[j - 1]! + 1, previous[j - 1]! + Number(left[i - 1] !== right[j - 1]))
    }
    previous = next
  }
  return 1 - previous[right.length]! / length
}

export function matchOption<Option extends FieldOptionMetadata>(raw: string, options: Option[], concept: Concept | 'answer-bank', sensitive: boolean) {
  const input = normalize(raw)
  if (!input) return
  const ranked = options.filter(option => !option.disabled && !option.placeholder).flatMap(option => {
    const label = normalize(option.label)
    const value = normalize(option.value)
    let score = input === label ? 1 : 0
    if (!score && !sensitive && input === value) score = 0.99
    if (!score && sensitive && /^(yes|no)$/.test(input) && label.split(' ')[0] === input) score = 0.97
    if (!score && concept === 'address.country' && [option.label, option.value].some(candidate => countryName(raw) === countryName(candidate))) score = 0.97
    if (concept === 'contact.phone.countryCode') {
      const codes = [option.label, option.value].flatMap(candidate => candidate.match(/\+[1-9]\d{0,2}\b/g) ?? [])
      if (codes.length) score = codes.includes(raw) ? 0.97 : 0
      else if (value === input) score = 0.97
    }
    if (!score && concept === 'edu.degree') score = degreeScore(raw, option.label)
    if (!score && !sensitive && concept !== 'edu.degree' && concept !== 'address.country' && concept !== 'contact.phone.countryCode') {
      const fuzzy = similarity(input, label)
      if (fuzzy >= 0.85) score = Math.min(0.94, fuzzy)
    }
    return score ? [{ option, score }] : []
  }).sort((a, b) => b.score - a.score)
  const best = ranked[0]
  const second = ranked[1]
  if (!best || (second && best.score - second.score < 0.04 && !(best.score === 1 && second.score < 1))) return
  return best
}
