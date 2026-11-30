import { expect, it } from 'vitest'
import { emptyProfile, migratePrototype } from '../src/profile'

it('preserves recognizable prototype fields and leaves sensitive answers blank', () => {
  const profile = migratePrototype({
    firstName: ' Alex ', lastName: 'Example', email: 'alex@example.test', phone: '+1 202 555 0104',
    address: 'Sample Road\nUnit 4\nBuilding A', city: 'Example City', zip: '00000',
    website: 'https://example.test', gradYear: '2018', fieldOfStudy: 'Design',
    company: 'Example Co', startDate: '2020-03-01', jobDescription: 'Sample description',
    salary: '100', summary: 'Example draft', yearsExperience: '4',
  })
  expect(profile).toMatchObject({
    identity: { givenName: 'Alex', familyName: 'Example' },
    contact: { email: 'alex@example.test', phone: { countryCode: '', national: '+1 202 555 0104' } },
    address: { line1: 'Sample Road', line2: 'Unit 4', line3: 'Building A', city: 'Example City', postal: '00000' },
    links: { portfolio: 'https://example.test' },
    education: [{ field: 'Design', end: '2018' }],
    experience: [{ company: 'Example Co', start: '2020-03-01', description: 'Sample description', current: false }],
    preferences: { salary: '100', workAuth: {}, sponsorship: '' },
    eeo: emptyProfile().eeo,
    documents: { coverLetterTemplate: 'Example draft' },
  })
})

it('does not add empty records for an unused prototype', () => {
  expect(migratePrototype({ firstName: '', school: ' ', company: null })).toEqual(emptyProfile())
})
