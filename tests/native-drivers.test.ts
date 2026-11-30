// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { applyNativeField } from '../src/drivers/native'
import type { NativeApproval } from '../src/drivers/native'
import { buildPlan } from '../src/matching/plan'
import { emptyEducation, emptyExperience, emptyProfile } from '../src/profile'
import { scanMetadata } from '../src/scanner/metadata'
import { scanFields } from '../src/scanner/scan'
import type { Field } from '../src/scanner/field'

type Approved = Extract<NativeApproval, { approved: true }>

const fixture = readFileSync(resolve(import.meta.dirname, 'fixtures/native-controls.html'), 'utf8')

const input = (id: string) => document.getElementById(id) as HTMLInputElement

function field(id: string): Field {
  return scanFields(document).find(item => item.hints.domId === id)!
}

function approval(preview: Field, proposal: Pick<Approved['proposal'], 'concept' | 'value' | 'optionValue'>): Approved {
  return { approved: true, proposal: {
    ...proposal, id: preview.id, label: preview.label, sectionPath: preview.sectionPath,
    required: preview.required, status: 'proposed', confidence: 0.98,
  } }
}

beforeEach(() => {
  document.open()
  document.write(fixture)
  document.close()
})

describe('approved native fill', () => {
  it('writes planned text, numeric, dates, native choices, and checkboxes without clicking site actions', () => {
    const profile = emptyProfile()
    profile.identity.givenName = 'Jamie'
    profile.contact.email = 'jamie@example.test'
    profile.contact.phone.national = '202 555 0143'
    profile.preferences.salary = '120000'
    profile.preferences.relocation = 'Yes'
    profile.education = [{ ...emptyEducation(), start: '2017-08', end: '2021-06-03', degree: 'B.S.' }]
    profile.experience = [{ ...emptyExperience(), current: true, start: '2022-10' }]

    const action = vi.fn(event => event.preventDefault())
    document.querySelector('form')!.addEventListener('submit', action)
    input('submit').addEventListener('click', action)
    input('next').addEventListener('click', action)
    const previews = new Map(scanFields(document).map(item => [item.id, item]))
    const choices = buildPlan(scanMetadata(document), {
      profile, resume: null, answerBank: [
        { questionPattern: 'Why do you want this role?', answer: 'To build accessible tools.', source: 'user' },
      ],
    }).filter(row => row.status === 'proposed')
    const byLabel = Object.fromEntries(choices.map(proposal => [proposal.label,
      applyNativeField(document, previews.get(proposal.id)!, { approved: true, proposal })]))
    expect(byLabel).toMatchObject({
      'Given Name': { status: 'applied', previous: '', actual: 'Jamie' },
      Email: { status: 'applied', actual: 'jamie@example.test' },
      'Phone Number': { status: 'applied', actual: '2025550143' },
      'Why do you want this role?': { status: 'applied', actual: 'To build accessible tools.' },
      'Expected Salary': { status: 'applied', actual: '120000' },
      'Graduation Date': { status: 'applied', actual: '2021-06-03' },
      'Education Start Date': { status: 'applied', actual: '2017-08' },
      Degree: { status: 'applied', actual: 'bs' },
      'Are you willing to relocate?': { status: 'applied', actual: 'yes' },
      'I currently work here': { status: 'applied', actual: true },
      From: { status: 'skipped', reason: 'unsupported' },
    })
    expect(input('given').value).toBe('Jamie')
    expect(input('relocate-yes').checked).toBe(true)
    expect(input('relocate-no').checked).toBe(false)
    expect(input('current').checked).toBe(true)
    expect(input('consent').checked).toBe(false)
    expect(input('masked').value).toBe('')
    expect(action).not.toHaveBeenCalled()
  })

  it('uses the native setter and announces the updated value to form listeners', () => {
    const given = input('given')
    const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!
    const ownSetter = vi.fn()
    Object.defineProperty(given, 'value', { configurable: true, set: ownSetter, get: native.get })
    const events: [string, string][] = []
    for (const type of ['input', 'change', 'blur', 'focusout']) {
      given.addEventListener(type, event => events.push([event.type, given.value]))
    }
    const preview = field('given')
    const approved = approval(preview, { concept: 'identity.givenName', value: 'Jamie' })
    expect(applyNativeField(document, preview, approved)).toEqual({ status: 'applied', previous: '', actual: 'Jamie' })
    expect(ownSetter).not.toHaveBeenCalled()
    expect(events).toEqual([['input', 'Jamie'], ['change', 'Jamie'], ['blur', 'Jamie'], ['focusout', 'Jamie']])
  })

  it('uses the approved option element even when another option shares its submitted value', () => {
    const select = document.querySelector<HTMLSelectElement>('#degree')!
    select.options[2]!.value = 'ba'
    const preview = field('degree')
    const approved = approval(preview, { concept: 'edu.degree', value: 'Bachelor of Arts', optionValue: 'ba' })
    const changes = vi.fn()
    select.addEventListener('change', changes)
    expect(applyNativeField(document, preview, approved)).toMatchObject({ status: 'applied', actual: 'ba' })
    expect(select.selectedOptions[0]?.label).toBe('Bachelor of Arts')
    expect(applyNativeField(document, field('degree'), approved)).toEqual({ status: 'unchanged', actual: 'ba' })
    expect(changes).toHaveBeenCalledTimes(1)
  })

  it('uses the target frame’s native constructors and supports an open shadow tree', () => {
    const iframe = document.createElement('iframe')
    document.body.append(iframe)
    iframe.contentDocument!.body.innerHTML = '<label>Given Name <input id="framed"></label>'
    const framed = field('framed')
    expect(applyNativeField(document, framed, approval(framed, { concept: 'identity.givenName', value: 'Jamie' })))
      .toMatchObject({ status: 'applied', actual: 'Jamie' })
    const host = document.createElement('div')
    document.body.append(host)
    const shadow = host.attachShadow({ mode: 'open' })
    shadow.innerHTML = '<label>Family Name <input id="shadow-name"></label>'
    const embedded = field('shadow-name')
    expect(applyNativeField(document, embedded, approval(embedded, { concept: 'identity.familyName', value: 'Example' })))
      .toMatchObject({ status: 'applied', actual: 'Example' })
  })
})

describe('native fill safety and result reporting', () => {
  it('does not dispatch events or change a value while approval is pending', () => {
    const spy = vi.fn()
    input('given').addEventListener('input', spy)
    expect(applyNativeField(document, field('given'), { approved: false })).toEqual({
      status: 'skipped', reason: 'approval-required',
    })
    expect(input('given').value).toBe('')
    expect(spy).not.toHaveBeenCalled()
  })

  it('rejects protected fields, arbitrary checkboxes, and low confidence', () => {
    for (const id of ['consent', 'unrelated']) {
      const preview = field(id)
      const approved = approval(preview, { concept: 'exp.current', value: true })
      expect(applyNativeField(document, preview, approved)).toEqual({ status: 'skipped', reason: 'blocked' })
      expect(input(id).checked).toBe(false)
    }
    const preview = field('given')
    const proposed = approval(preview, { concept: 'identity.givenName', value: 'Jamie' })
    proposed.proposal.confidence = 0.59
    expect(applyNativeField(document, preview, proposed)).toEqual({ status: 'skipped', reason: 'invalid' })
    const blocked = { ...preview, el: input('password') }
    proposed.proposal.confidence = 0.98
    expect(applyNativeField(document, blocked, proposed)).toEqual({ status: 'skipped', reason: 'stale' })
    expect(input('password').value).toBe('')
  })

  it('preserves manual edits and skips controls that change after preview', () => {
    const given = field('given')
    const proposed = approval(given, { concept: 'identity.givenName', value: 'Jamie' })
    input('given').value = 'Manual'
    expect(applyNativeField(document, given, proposed)).toEqual({ status: 'skipped', reason: 'stale' })
    expect(input('given').value).toBe('Manual')
    input('given').value = ''
    input('given').type = 'password'
    expect(applyNativeField(document, given, proposed)).toEqual({ status: 'skipped', reason: 'stale' })

    const select = document.querySelector<HTMLSelectElement>('#degree')!
    const degree = field('degree')
    const choice = approval(degree, { concept: 'edu.degree', value: 'Bachelor of Arts', optionValue: 'ba' })
    select.options[3]!.label = 'Different option'
    expect(applyNativeField(document, degree, choice)).toEqual({ status: 'skipped', reason: 'stale' })
    expect(select.value).toBe('')
  })

  it('keeps an unexpected selection in a hidden native radio unchanged', () => {
    const preview = field('relocate-yes')
    const approved = approval(preview, { concept: 'preferences.relocation', value: 'Yes', optionValue: 'yes' })
    const hidden = document.createElement('input')
    hidden.type = 'radio'
    hidden.name = 'relocation'
    hidden.hidden = true
    hidden.checked = true
    document.querySelector('form')!.append(hidden)
    expect(applyNativeField(document, preview, approved)).toEqual({ status: 'skipped', reason: 'stale' })
    expect(hidden.checked).toBe(true)
    expect(input('relocate-yes').checked).toBe(false)
  })

  it('checks live constraints and reports when a site clears an applied value', () => {
    const phone = field('phone')
    const proposal = approval(phone, { concept: 'contact.phone.national', value: '2025550143' })
    input('phone').maxLength = 8
    expect(applyNativeField(document, phone, proposal)).toEqual({ status: 'skipped', reason: 'invalid' })
    expect(input('phone').value).toBe('')
    const email = field('email')
    const emailProposed = approval(email, { concept: 'contact.email', value: 'jamie@example.test' })
    input('email').addEventListener('input', () => { input('email').value = '' })
    expect(applyNativeField(document, email, emailProposed)).toEqual({ status: 'rejected', previous: '', actual: '' })
  })

  it('requires the approved saved resume and the file type accepted by the input', () => {
    const resume = field('resume')
    const approved = approval(resume, { concept: 'documents.resume', value: 'sample.pdf' })
    expect(applyNativeField(document, resume, approved)).toEqual({ status: 'skipped', reason: 'missing-resume' })
    const wrong = new File(['test'], 'sample.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
    approved.attachment = { reference: { id: 'example', name: wrong.name, size: wrong.size, type: wrong.type }, file: wrong }
    expect(applyNativeField(document, resume, approved)).toEqual({ status: 'skipped', reason: 'invalid' })
    expect(input('resume').files).toHaveLength(0)
  })
})
