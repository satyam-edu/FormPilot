// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import type { FieldApproval } from '../src/drivers/approval'
import { applyWorkdayChoice } from '../src/drivers/combobox'
import { applyWorkdayDate } from '../src/drivers/date-mask'
import { applyWorkdayRepeats, findWorkdayRepeatSections, planRepeatEntries } from '../src/drivers/repeat-section'
import { buildPlan } from '../src/matching/plan'
import { emptyEducation, emptyExperience, emptyProfile } from '../src/profile'
import { scanMetadata } from '../src/scanner/metadata'
import { scanFields } from '../src/scanner/scan'
import type { Field } from '../src/scanner/field'
import { installWorkdayFixture } from './workday-fixture'

const fixture = readFileSync(resolve(import.meta.dirname, 'fixtures/workday-widgets.html'), 'utf8')
let calls: ReturnType<typeof installWorkdayFixture>

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const field = (id: string) => scanFields(document).find(item => item.hints.domId === id)!

function approval(field: Field, concept: Extract<FieldApproval, { approved: true }>['proposal']['concept'], value: string): FieldApproval {
  return { approved: true, proposal: {
    id: field.id, label: field.label, required: field.required, sectionPath: field.sectionPath,
    status: 'proposed', concept, confidence: 0.95, value,
  } }
}

beforeEach(() => {
  document.open()
  document.write(fixture)
  document.close()
  calls = installWorkdayFixture(document)
})

describe('Workday-style widget drivers', () => {
  it('proposes a saved degree before options render, then verifies the selected alias', async () => {
    const profile = emptyProfile()
    profile.education = [{ ...emptyEducation(), degree: 'B.Tech' }]
    const metadata = scanMetadata(document)
    const snapshot = field('degree')
    const row = buildPlan(metadata, { profile, answerBank: [], resume: null }).find(row => row.id === snapshot.id)
    expect(row).toMatchObject({ status: 'proposed', awaitsOption: true, value: 'B.Tech' })
    if (row?.status !== 'proposed') throw new Error('Missing degree proposal')
    expect(await applyWorkdayChoice(document, snapshot, { approved: true, proposal: row })).toMatchObject({
      status: 'applied', previous: '', actual: 'btech',
    })
    expect(byId('degree').textContent).toBe('Bachelor of Technology')
    expect(calls).toMatchObject({ degree: 1, decoy: 0, actions: 0 })
  })

  it('searches only the owned menu and keeps existing chips', async () => {
    byId('chips').innerHTML = '<span data-automation-id="selectedItem" data-value="event"><span data-automation-id="selectedItemLabel">Hiring event</span></span>'
    const snapshot = field('source')
    expect(snapshot.currentValue).toEqual(['Hiring event'])
    const result = await applyWorkdayChoice(document, snapshot, approval(snapshot, 'answer-bank', 'Referral'))
    expect(result).toMatchObject({ status: 'applied', previous: ['Hiring event'], actual: ['Hiring event', 'Referral'] })
    expect(field('source').currentValue).toEqual(['Hiring event', 'Referral'])
    expect(calls).toMatchObject({ source: 1, decoy: 0, actions: 0 })
  })

  it('skips unsafe choices and restores its search when no owned option matches', async () => {
    const source = field('source')
    expect(await applyWorkdayChoice(document, source, approval(source, 'answer-bank', 'Unknown source'))).toEqual({
      status: 'skipped', reason: 'no-option',
    })
    const consent = field('consent')
    expect(await applyWorkdayChoice(document, consent, approval(consent, 'answer-bank', 'Yes'))).toEqual({
      status: 'skipped', reason: 'blocked',
    })
    expect(byId<HTMLInputElement>('source-search').value).toBe('')
    expect(byId('chips').textContent).toBe('')
    expect(calls).toMatchObject({ source: 1, consent: 0, decoy: 0, actions: 0 })
  })

  it('rejects an ambiguous preferred option and never clicks a submit control posing as a choice', async () => {
    const panel = byId('degree-menu')
    panel.hidden = false
    panel.innerHTML = '<button role="option" type="submit">Apply</button><div role="option" data-value="dup-1">B.Tech</div><div role="option" data-value="dup-2">B.Tech</div>'
    panel.querySelector('button')!.addEventListener('click', () => { calls.actions++ })
    const snapshot = field('degree')
    expect(await applyWorkdayChoice(document, snapshot, approval(snapshot, 'edu.degree', 'B.Tech'))).toEqual({
      status: 'skipped', reason: 'no-option',
    })
    expect(calls.actions).toBe(0)
    expect(byId('degree').textContent).toBe('Select One')
  })

  it('types a date through the mask and exposes a split Workday date as a single field', () => {
    const masked = field('masked')
    const split = field('end-month')
    expect(split).toMatchObject({ kind: 'month-year', label: 'To', currentValue: '' })
    expect(field('end-year')).toBeUndefined()
    expect(applyWorkdayDate(document, masked, approval(masked, 'exp.start', '07/2021'))).toMatchObject({
      status: 'applied', previous: '', actual: '07/2021',
    })
    expect(calls.keys).toEqual(['0', '7', '/', '2', '0', '2', '1'])
    expect(applyWorkdayDate(document, split, approval(split, 'exp.end', '11/2024'))).toMatchObject({
      status: 'applied', previous: '', actual: '11/2024',
    })
    expect(byId<HTMLInputElement>('end-month').value).toBe('11')
    expect(byId<HTMLInputElement>('end-year').value).toBe('2024')
  })

  it('rolls back a partial split date and preserves a manual value', () => {
    const split = field('end-month')
    byId('end-year').addEventListener('beforeinput', event => event.preventDefault())
    expect(applyWorkdayDate(document, split, approval(split, 'exp.end', '11/2024'))).toMatchObject({
      status: 'rejected', actual: '',
    })
    expect(byId<HTMLInputElement>('end-month').value).toBe('')
    const masked = field('masked')
    byId<HTMLInputElement>('masked').value = '03/2020'
    expect(applyWorkdayDate(document, masked, approval(masked, 'exp.start', '07/2021'))).toEqual({
      status: 'skipped', reason: 'stale',
    })
    expect(byId<HTMLInputElement>('masked').value).toBe('03/2020')
  })
})

describe('repeating sections', () => {
  it('plans the remaining saved entries and adds exactly the approved blocks', async () => {
    const [education, experience] = findWorkdayRepeatSections(document)
    const profile = emptyProfile()
    profile.experience = ['Developer', 'Designer', 'Engineer'].map(title => ({ ...emptyExperience(), title }))
    profile.education = ['State College', 'Example College'].map(school => ({ ...emptyEducation(), school }))
    const work = planRepeatEntries(experience!, profile)
    expect(work).toEqual([{ profileIndex: 1, label: 'Designer' }, { profileIndex: 2, label: 'Engineer' }])
    const result = await applyWorkdayRepeats(experience!, { approved: true, entries: [work[1]!] })
    expect(result.status).toBe('applied')
    expect(result.added.map(entry => [entry.profileIndex, entry.element.querySelector('legend')?.textContent]))
      .toEqual([[2, 'Work Experience 2']])
    const schools = await applyWorkdayRepeats(education!, { approved: true, entries: planRepeatEntries(education!, profile) })
    expect(schools.added.map(entry => entry.element.querySelector('legend')?.textContent)).toEqual(['Education 2'])
    expect(calls).toMatchObject({ addEducation: 1, addExperience: 1, actions: 0 })
    expect(result.added[0]?.element.querySelector('input')?.value).toBe('')
  })

  it('does not operate on pending approvals, changed repeat sections, or submit buttons', async () => {
    const snapshot = findWorkdayRepeatSections(document).find(section => section.kind === 'experience')!
    const before = document.body.innerHTML
    const degree = field('degree')
    expect((await applyWorkdayChoice(document, degree, { approved: false })).status).toBe('skipped')
    expect(applyWorkdayDate(document, field('masked'), { approved: false }).status).toBe('skipped')
    expect(await applyWorkdayRepeats(snapshot, { approved: false })).toEqual({
      status: 'skipped', reason: 'approval-required', added: [],
    })
    expect(document.body.innerHTML).toBe(before)
    snapshot.addButton.type = 'submit'
    const approved = { approved: true, entries: [{ profileIndex: 1, label: 'Designer' }] } as const
    expect(await applyWorkdayRepeats(snapshot, approved)).toEqual({ status: 'skipped', reason: 'stale', added: [] })
    expect(calls).toMatchObject({ degree: 0, addExperience: 0, actions: 0 })
  })

  it('stops after a missing block and reports only the additions that were confirmed', async () => {
    const button = document.querySelector('.add-experience')!
    const replacement = button.cloneNode(true) as HTMLButtonElement
    button.replaceWith(replacement)
    let attempts = 0
    replacement.addEventListener('click', () => {
      if (++attempts === 1) replacement.insertAdjacentHTML('beforebegin', '<fieldset><legend>Work Experience 2</legend></fieldset>')
    })
    const section = findWorkdayRepeatSections(document).find(item => item.kind === 'experience')!
    const result = await applyWorkdayRepeats(section, { approved: true, entries: [
      { profileIndex: 1, label: 'Designer' }, { profileIndex: 2, label: 'Engineer' }, { profileIndex: 3, label: 'Analyst' },
    ] })
    expect(result).toMatchObject({ status: 'rejected', reason: 'section-not-added' })
    expect(result.added.map(entry => entry.profileIndex)).toEqual([1])
    expect(attempts).toBe(2)
  })
})
