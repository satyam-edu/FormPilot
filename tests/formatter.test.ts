import { describe, expect, it } from 'vitest'
import { dateParts, fitsConstraints, formatDate, matchOption, phoneParts } from '../src/matching/format'
import type { FieldMetadata, FieldOptionMetadata } from '../src/scanner/field'

function field(kind: FieldMetadata['kind'], inputType = '', placeholder = ''): FieldMetadata {
  return {
    id: 'test', label: 'Start date', kind, scopeId: 1, sectionPath: [], required: false, options: [],
    constraints: { multiple: false }, currentValue: '',
    hints: { inputType, placeholder, labelSource: 'explicit', name: '', domId: '', autocomplete: '' },
  }
}

const option = (label: string, value = label, properties: Partial<FieldOptionMetadata> = {}): FieldOptionMetadata => ({
  label, value, disabled: false, selected: false, placeholder: false, ...properties,
})

describe('formatting', () => {
  it('formats dates without inventing precision', () => {
    expect(formatDate('2024-06-02', field('date', 'date'))).toBe('2024-06-02')
    expect(formatDate('2024-06', field('date', 'date'))).toBeUndefined()
    expect(formatDate('June 2024', field('date', 'month'))).toBe('2024-06')
    expect(formatDate('2024-06', field('month-year', 'text', 'MM/YYYY'))).toBe('06/2024')
    expect(formatDate('2024-06', field('month-year', 'text', 'MM-YYYY'))).toBe('06-2024')
    expect(formatDate('2024-06', field('text', 'text', 'Month YYYY'))).toBe('June 2024')
    expect(formatDate('2024', field('date', 'month'))).toBeUndefined()
    expect(dateParts('2024-02-30')).toBeUndefined()
    expect(dateParts('2024-13-99')).toBeUndefined()
    expect(dateParts('2024-06-99')).toBeUndefined()
  })

  it('handles split and full phone numbers without double prefixes', () => {
    expect(phoneParts({ countryCode: '+91', national: '+919000012345' })).toEqual({
      code: '+91', national: '9000012345', international: '+919000012345',
    })
    expect(phoneParts({ countryCode: '', national: '+1 (202) 555-0104' })).toEqual({
      code: '+1', national: '2025550104', international: '+12025550104',
    })
    expect(phoneParts({ countryCode: '', national: '+12025550104' })).toEqual({
      code: '', national: '', international: '+12025550104',
    })
  })

  it('honors common patterns, length, and number limits', () => {
    const telephone = field('tel', 'tel')
    telephone.constraints = { multiple: false, pattern: '[0-9]{10}', maxLength: 10 }
    expect(fitsConstraints('2025550104', telephone)).toBe(true)
    expect(fitsConstraints('+12025550104', telephone)).toBe(false)
    const number = field('number', 'number')
    number.constraints = { multiple: false, min: '0', max: '10', step: '0.5' }
    expect(fitsConstraints('1.5', number)).toBe(true)
    expect(fitsConstraints('1.1', number)).toBe(false)
    expect(fitsConstraints('11', number)).toBe(false)
  })
})

describe('select matching', () => {
  it('prefers exact and equivalent choices, and never selects a disabled or placeholder choice', () => {
    expect(matchOption('B.Tech', [option("Bachelor's"), option('Bachelor of Technology')], 'edu.degree', false)?.option.label)
      .toBe('Bachelor of Technology')
    expect(matchOption('B.Tech', [option('Bachelor of Arts'), option('Bachelor of Science')], 'edu.degree', false)).toBeUndefined()
    expect(matchOption('India', [option('India', 'IN', { disabled: true }), option('India', '', { placeholder: true })], 'address.country', false))
      .toBeUndefined()
  })

  it('abstains from ambiguous options and blocks fuzzy matches for sensitive answers', () => {
    expect(matchOption('+1', [option('Canada (+1)'), option('United States (+1)')], 'contact.phone.countryCode', false)).toBeUndefined()
    expect(matchOption('Prefer not to answer', [option('Prefer to answer')], 'eeo.race', true)).toBeUndefined()
    expect(matchOption('Computer Science', [option('Computer Sciense')], 'edu.field', false)?.score).toBeGreaterThanOrEqual(0.85)
  })
})
