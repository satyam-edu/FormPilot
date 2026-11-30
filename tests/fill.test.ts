// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { findWorkdayRepeatSections } from '../src/drivers/repeat-section'
import { addApprovedEntries, applyJobs, undoReceipts } from '../src/fill/apply'
import { buildPlan } from '../src/matching/plan'
import { emptyExperience, emptyProfile } from '../src/profile'
import { describeFields } from '../src/scanner/metadata'
import { scanFields } from '../src/scanner/scan'
import { installWorkdayFixture } from './workday-fixture'

function fixture(name: string) {
  document.open()
  document.write(readFileSync(resolve(import.meta.dirname, 'fixtures', name), 'utf8'))
  document.close()
}

describe('approved fill workflow', () => {
  it('retries a native text value once with InputEvent when the site clears the first write', async () => {
    fixture('native-controls.html')
    const field = scanFields(document).find(field => field.hints.domId === 'given')!
    const given = field.el as HTMLInputElement
    const profile = emptyProfile()
    profile.identity.givenName = 'Jamie'
    const proposal = buildPlan(describeFields([field]), { profile, answerBank: [], resume: null })[0]!
    if (proposal.status !== 'proposed') throw new Error('Missing proposal')
    const events: string[] = []
    given.addEventListener('input', event => {
      events.push(event.constructor.name)
      if (!(event instanceof InputEvent)) queueMicrotask(() => { given.value = '' })
    })

    const result = await applyJobs(document, [{ field, proposal }], undefined, () => true)
    expect(result[0]?.item.outcome).toBe('filled')
    expect(events).toEqual(['Event', 'InputEvent'])
    expect(given.value).toBe('Jamie')
  })

  it('does not write stale steps and preserves a later manual edit during undo', async () => {
    fixture('native-controls.html')
    const fields = scanFields(document).filter(field => ['given', 'email'].includes(field.hints.domId))
    const profile = emptyProfile()
    profile.identity.givenName = 'Jamie'
    profile.contact.email = 'jamie@example.test'
    const proposals = buildPlan(describeFields(fields), { profile, answerBank: [], resume: null })
    const jobs = proposals.flatMap(proposal => proposal.status === 'proposed'
      ? [{ field: fields.find(field => field.id === proposal.id)!, proposal }] : [])
    const stale = await applyJobs(document, jobs, undefined, () => false)
    expect(stale.map(row => row.item.outcome)).toEqual(['skipped', 'skipped'])
    expect((fields[0]!.el as HTMLInputElement).value).toBe('')
    const result = await applyJobs(document, jobs, undefined, () => true)
    ;(fields[1]!.el as HTMLInputElement).value = 'edited@example.test'
    const undo = await undoReceipts(document, result, () => true)
    expect(undo.map(row => row.item.outcome)).toEqual(['skipped', 'restored'])
    expect((fields[0]!.el as HTMLInputElement).value).toBe('')
    expect((fields[1]!.el as HTMLInputElement).value).toBe('edited@example.test')
  })

  it('uses only the approved saved record for a newly added block', async () => {
    fixture('workday-widgets.html')
    const calls = installWorkdayFixture(document)
    const sections = findWorkdayRepeatSections(document)
    const sectionIndex = sections.findIndex(section => section.kind === 'experience')
    const result = await addApprovedEntries(document, sections, [{
      kind: 'experience', sectionIndex, entries: [{
        label: 'Approved designer', profileIndex: 2, work: { ...emptyExperience(), title: 'Approved designer' },
      }],
    }], () => true)
    expect(result.jobs.map(job => job.proposal.value)).toEqual(['Approved designer'])
    expect(result.receipts[0]?.item.detail).toBe('Section added')
    const applied = await applyJobs(document, result.jobs, undefined, () => true)
    expect(applied[0]?.item.outcome).toBe('filled')
    expect(calls).toMatchObject({ addExperience: 1, actions: 0 })
    expect((await undoReceipts(document, [...result.receipts, ...applied], () => true)).map(receipt => receipt.item.outcome))
      .toEqual(['restored', 'manual'])
  })

  it('uses a remembered mapping only for permitted fields', () => {
    fixture('native-controls.html')
    const profile = emptyProfile()
    profile.identity.givenName = 'Jamie'
    profile.identity.familyName = 'Example'
    const relevant = scanFields(document).filter(field => ['given', 'consent'].includes(field.hints.domId))
    const fields = describeFields(relevant)
    const rows = buildPlan(fields, { profile, answerBank: [], resume: null }, new Date(),
      new Map([[fields[0]!.id, 'identity.familyName'], [fields[1]!.id, 'exp.current']]))
    expect(rows[0]).toMatchObject({ status: 'proposed', value: 'Example' })
    expect(rows[1]).toMatchObject({ status: 'skipped', reason: 'blocked' })
  })
})
