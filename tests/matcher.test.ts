// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildPlan } from '../src/matching/plan'
import { emptyEducation, emptyExperience, emptyProfile } from '../src/profile'
import type { Answer } from '../src/profile'
import { scanMetadata } from '../src/scanner/metadata'

function fixture(name: string) {
  document.open()
  document.write(readFileSync(resolve(import.meta.dirname, 'fixtures', name), 'utf8'))
  document.close()
}

function saved() {
  const profile = emptyProfile()
  profile.identity.givenName = 'Jamie'
  profile.identity.familyName = 'Example'
  profile.contact.email = 'jamie@example.test'
  profile.contact.phone = { countryCode: '+91', national: '90000 12345', ext: '' }
  profile.address = { line1: '12 Example Road', line2: 'Unit 4', line3: 'Building C', city: '', state: '', postal: '', country: 'IN' }
  profile.experience = [
    { ...emptyExperience(), start: '2022-02', current: true, description: 'Built accessible internal tools.' },
    { ...emptyExperience(), start: '2020-01', end: '2023-06' },
  ]
  profile.education = [{ ...emptyEducation(), degree: 'B.Tech', field: 'Computer Science', start: '2017-07', end: '2021-06' }]
  profile.preferences.workAuth = { India: 'Yes' }
  profile.preferences.sponsorship = 'Yes'
  profile.eeo.race = 'Decline to self-identify'
  const answerBank: Answer[] = [
    { questionPattern: 'Why do you want this role?', answer: 'I enjoy building accessible tools.', source: 'user' },
    { questionPattern: 'Would you like to receive text messages?', answer: 'Yes', source: 'user' },
    { questionPattern: 'Are you authorized to work in the United States?', answer: 'Yes', source: 'user' },
  ]
  return { profile, answerBank, resume: { id: 'fake-resume', name: 'example.pdf', size: 100, type: 'application/pdf' } }
}

describe('matcher on the Workday-style fixture', () => {
  it('matches or safely skips every annotated field without altering the application', () => {
    fixture('workday-like.html')
    const before = document.documentElement.outerHTML
    const fields = scanMetadata(document)
    const rows = buildPlan(fields, saved())
    const expected = [
      ['Given Name', 'Jamie'], ['Middle Name', 'missing-value'],
      ['Family or Last Name', 'Example'], ['Local Given Name', 'no-match'],
      ['Address Line 1', '12 Example Road'], ['Address Line 2', 'Unit 4'], ['Address Line 3', 'Building C'],
      ['Country Phone Code', 'India (+91)'], ['Phone Number', '9000012345'], ['Phone Extension', 'missing-value'],
      ['From', '02/2022'], ['To', 'missing-value'], ['I currently work here', 'already-set'],
      ['Role Description', 'Built accessible internal tools.'],
      ['From', '01/2020'], ['To', '06/2023'], ['I currently work here', 'already-set'],
      ['From', 'existing-value'], ['Degree', "Bachelor's"], ['Field of Study', 'existing-value'],
      ['How did you hear about us?', 'no-match'], ['Are you authorized to work here?', 'blocked'],
      ['Will you require sponsorship?', 'existing-value'], ['WhatsApp opt-in', 'blocked'], ['Resume', 'example.pdf'],
    ]
    expect(rows.map(row => [row.label, row.status === 'proposed' ? row.value : row.reason])).toEqual(expected)
    expect(rows.filter(row => row.status === 'proposed').every(row => row.confidence >= 0.6)).toBe(true)
    expect(document.documentElement.outerHTML).toBe(before)
    expect(fields.some(field => 'el' in field || field.options.some(option => 'el' in option))).toBe(false)
  })
})

describe('matcher rules fixture', () => {
  it('handles autocomplete, formatting, aliases, and safe abstention', () => {
    fixture('matching-rules.html')
    const fields = scanMetadata(document)
    const now = new Date(2025, 0, 1)
    const rows = buildPlan(fields, saved(), now)
    const byId = (id: string) => rows.find(row => row.id === fields.find(field => field.hints.domId === id)?.id)
    const expected = {
      auto: 'Jamie', conflict: 'Example', local: 'no-match', email: 'jamie@example.test',
      existing: 'existing-value', country: 'India', address: '12 Example Road, Unit 4, Building C',
      phone: '+919000012345', extension: 'missing-value', degree: "Bachelor's", major: 'Computer Sciense',
      date: 'missing-value', question: 'I enjoy building accessible tools.', consent: 'blocked',
      work: 'Yes, I am authorized to work here', 'wrong-country': 'missing-value', sponsor: 'Yes',
      eeo: 'Decline to self-identify', years: '5', file: 'missing-value', 'other-code': '+91', 'other-address': 'Unit 4',
    }
    expect(rows).toHaveLength(Object.keys(expected).length)
    for (const [id, answer] of Object.entries(expected)) {
      const row = byId(id)!
      expect(row.status === 'proposed' ? row.value : row.reason, id).toBe(answer)
    }
    expect(byId('auto')).toMatchObject({ confidence: 0.99, concept: 'identity.givenName' })
    expect(byId('work')).toMatchObject({ concept: 'preferences.workAuth', optionValue: 'y' })
  })

  it('leaves ambiguous repeat entries and conflicting saved answers empty', () => {
    fixture('matching-rules.html')
    const form = document.querySelector('form')!
    form.insertAdjacentHTML('beforeend', '<label>Job title <input></label><label>Job title <input></label>')
    const source = saved()
    source.profile.experience[0]!.title = 'Engineer'
    source.answerBank.push({ questionPattern: 'Why do you want this role?', answer: 'Different answer.', source: 'user' })
    const rows = buildPlan(scanMetadata(document), source)
    expect(rows.filter(row => row.label === 'Job title')).toMatchObject([
      { status: 'skipped', reason: 'ambiguous-entry' }, { status: 'skipped', reason: 'ambiguous-entry' },
    ])
    expect(rows.find(row => row.label === 'Why do you want this role?')).toMatchObject({ status: 'skipped', reason: 'no-match' })
  })

  it('keeps sensitive answers blank when only the answer bank has a value', () => {
    fixture('matching-rules.html')
    const source = saved()
    source.profile.preferences.workAuth = {}
    source.profile.preferences.sponsorship = ''
    source.profile.eeo.race = ''
    source.answerBank.push(
      { questionPattern: 'Will you require sponsorship?', answer: 'No', source: 'user' },
      { questionPattern: 'Race or ethnicity', answer: 'Other', source: 'user' },
      { questionPattern: 'Are you legally authorized to work in India?', answer: 'Yes', source: 'user' },
    )
    const rows = buildPlan(scanMetadata(document), source)
    for (const question of ['Will you require sponsorship?', 'Race or ethnicity', 'Are you legally authorized to work in India?']) {
      expect(rows.find(row => row.label === question), question).toMatchObject({ status: 'skipped', reason: 'missing-value' })
    }
  })
})
