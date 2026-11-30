import { describe, expect, it } from 'vitest'
import { emptyExperience, emptyProfile } from '../src/profile'
import { mergeResume, parseResume } from '../src/resume/parse'

const resume = [
  'Alex Example',
  'alex@example.test | +1 (202) 555-0104 x 5',
  'linkedin.com/in/alex-example | github.com/alex-example',
  'Education',
  'Example University | Bachelor of Science | 2015–2019',
  'Major: Information Systems',
  'Work Experience',
  'Software Engineer | Sample Labs | Mar 2022 – Present',
  '• Developed an internal reporting tool',
  'Title: Support Analyst',
  'Company: Sample Co',
  '06/2019 to 02/2022',
  'Education Assistant | Sample Center | 2018–2019',
  'Technical Skills',
  'TypeScript, SQL; TypeScript',
  'Certifications',
  'Sample Certificate, Level 1',
  'Languages',
  'English | Spanish',
].join('\n')

describe('resume text parser', () => {
  it('extracts contact details while keeping phone components separate', () => {
    expect(parseResume(resume)).toMatchObject({
      identity: { givenName: 'Alex', familyName: 'Example' },
      email: 'alex@example.test',
      phone: { countryCode: '+1', national: '2025550104', ext: '5' },
      links: { linkedin: 'https://linkedin.com/in/alex-example', github: 'https://github.com/alex-example' },
    })
  })

  it('extracts separate entries with dates and leaves a current role end blank', () => {
    const { education, experience, skills, certifications, languages } = parseResume(resume)
    expect(education).toMatchObject([{
      school: 'Example University', degree: 'Bachelor of Science', field: 'Information Systems',
      start: '2015', end: '2019',
    }])
    expect(experience).toMatchObject([
      { company: 'Sample Labs', start: '2022-03', end: '', current: true, bullets: ['Developed an internal reporting tool'] },
      { company: 'Sample Co', start: '2019-06', end: '2022-02', current: false },
      { company: 'Sample Center', start: '2018', end: '2019', current: false },
    ])
    expect(skills).toEqual(['TypeScript', 'SQL'])
    expect(certifications).toEqual(['Sample Certificate, Level 1'])
    expect(languages).toEqual(['English', 'Spanish'])
  })

  it('leaves ambiguous names, competing emails, and ID-shaped values blank', () => {
    const draft = parseResume([
      'Alex River Example', 'alex@example.test', 'a@example.test', '000-00-0000',
      'References', 'someone@example.test', '+1 (202) 555-0110',
    ].join('\n'))
    expect(draft.identity).toEqual({})
    expect(draft.email).toBeUndefined()
    expect(draft.phone).toBeUndefined()
  })

  it('preserves explicitly labeled name parts and does not use a role as a name', () => {
    expect(parseResume('Software Engineer\nalex@example.test').identity).toEqual({})
    expect(parseResume('Given name: Alex\nFamily name: River Example').identity).toEqual({
      givenName: 'Alex', familyName: 'River Example',
    })
  })

  it('does not treat unknown text or email addresses in references as profile data', () => {
    expect(parseResume('One line of unknown text\nReferences\nref@example.test')).toEqual(parseResume(''))
  })
})

describe('resume review draft', () => {
  it('populates missing fields while preserving existing phone and experience entries', () => {
    const profile = emptyProfile()
    profile.identity.givenName = 'Sam'
    profile.contact.phone.national = '2025550111'
    profile.experience.push({ ...emptyExperience(), company: 'Manually entered company' })
    profile.eeo.gender = 'User-entered answer'
    const { profile: merged, added } = mergeResume(profile, parseResume(resume))

    expect(added).toBeGreaterThan(0)
    expect(merged.identity).toMatchObject({ givenName: 'Sam', familyName: 'Example' })
    expect(merged.contact.phone).toEqual(profile.contact.phone)
    expect(merged.experience).toEqual(profile.experience)
    expect(merged.eeo).toEqual(profile.eeo)
    expect(profile.education).toEqual([])
  })

  it('keeps an empty draft empty when there are no recognized values', () => {
    const profile = emptyProfile()
    expect(mergeResume(profile, parseResume(''))).toEqual({ profile, added: 0 })
  })
})
