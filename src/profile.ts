export interface Education {
  school: string
  degree: string
  field: string
  start: string
  end: string
  gpa: string
  location: string
}

export interface Experience {
  title: string
  company: string
  location: string
  start: string
  end: string
  current: boolean
  description: string
  bullets: string[]
}

export interface Profile {
  identity: { givenName: string; middleName: string; familyName: string; preferredName: string; pronouns: string }
  contact: { email: string; phone: { countryCode: string; national: string; ext: string } }
  address: { line1: string; line2: string; line3: string; city: string; state: string; postal: string; country: string }
  links: { linkedin: string; github: string; portfolio: string; other: string[] }
  education: Education[]
  experience: Experience[]
  skills: string[]
  certifications: string[]
  languages: string[]
  preferences: {
    salary: string
    noticePeriod: string
    relocation: string
    remote: string
    workAuth: Record<string, string>
    sponsorship: string
  }
  eeo: { gender: string; race: string; veteran: string; disability: string }
  documents: { coverLetterTemplate: string }
}

export interface Answer {
  questionPattern: string
  answer: string
  source: 'user' | 'llm-approved'
  concept?: string
  lastUsed?: number
}

export interface ResumeReference {
  id: string
  name: string
  size: number
  type: string
}

export function emptyEducation(): Education {
  return { school: '', degree: '', field: '', start: '', end: '', gpa: '', location: '' }
}

export function emptyExperience(): Experience {
  return { title: '', company: '', location: '', start: '', end: '', current: false, description: '', bullets: [] }
}

export function emptyProfile(): Profile {
  return {
    identity: { givenName: '', middleName: '', familyName: '', preferredName: '', pronouns: '' },
    contact: { email: '', phone: { countryCode: '', national: '', ext: '' } },
    address: { line1: '', line2: '', line3: '', city: '', state: '', postal: '', country: '' },
    links: { linkedin: '', github: '', portfolio: '', other: [] },
    education: [],
    experience: [],
    skills: [],
    certifications: [],
    languages: [],
    preferences: { salary: '', noticePeriod: '', relocation: '', remote: '', workAuth: {}, sponsorship: '' },
    eeo: { gender: '', race: '', veteran: '', disability: '' },
    documents: { coverLetterTemplate: '' },
  }
}

export function migratePrototype(previous: Record<string, unknown>): Profile {
  const profile = emptyProfile()
  const get = (key: string) => typeof previous[key] === 'string' ? previous[key].trim() : ''
  profile.identity.givenName = get('firstName')
  profile.identity.familyName = get('lastName')
  profile.contact.email = get('email')
  profile.contact.phone.national = get('phone')
  const [line1 = '', line2 = '', ...remainingLines] = get('address').split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  profile.address = {
    line1, line2, line3: remainingLines.join(', '),
    city: get('city'), state: get('state'), postal: get('zip'), country: get('country'),
  }
  profile.links.linkedin = get('linkedin')
  profile.links.github = get('github')
  profile.links.portfolio = get('website')
  profile.preferences.salary = get('salary')
  profile.documents.coverLetterTemplate = get('summary')

  const education = {
    ...emptyEducation(),
    school: get('school'), degree: get('degree'), field: get('fieldOfStudy'), end: get('gradYear'), gpa: get('gpa'),
  }
  if (Object.values(education).some(Boolean)) profile.education.push(education)
  const experience = {
    ...emptyExperience(),
    company: get('company'), title: get('title'), start: get('startDate'), end: get('endDate'),
    description: get('jobDescription'),
  }
  if (experience.company || experience.title || experience.start || experience.end || experience.description) {
    profile.experience.push(experience)
  }
  return profile
}
