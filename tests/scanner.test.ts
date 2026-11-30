// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { scanFields } from '../src/scanner/scan'
import type { Field } from '../src/scanner/field'

function openFixture(name: string) {
  document.open()
  document.write(readFileSync(resolve(import.meta.dirname, 'fixtures', name), 'utf8'))
  document.close()
}

function byId(fields: Field[], id: string) {
  return fields.find(field => field.hints.domId === id)
}

describe('Workday-style application fixture', () => {
  it('preserves distinct name and address labels, phone constraints, and section context', () => {
    openFixture('workday-like.html')
    const fields = scanFields(document)
    expect(fields.map(field => field.label)).toEqual([
      'Given Name', 'Middle Name', 'Family or Last Name', 'Local Given Name',
      'Address Line 1', 'Address Line 2', 'Address Line 3',
      'Country Phone Code', 'Phone Number', 'Phone Extension',
      'From', 'To', 'I currently work here', 'Role Description',
      'From', 'To', 'I currently work here',
      'From', 'Degree', 'Field of Study', 'How did you hear about us?',
      'Are you authorized to work here?', 'Will you require sponsorship?', 'WhatsApp opt-in', 'Resume',
    ])
    expect(byId(fields, 'given')).toMatchObject({
      required: true, sectionPath: ['Legal Name'],
      hints: { autocomplete: 'section-legal given-name', labelSource: 'explicit' },
    })
    expect(fields.find(field => field.label === 'Phone Number')).toMatchObject({
      kind: 'tel', sectionPath: ['Phone'], constraints: { pattern: '[0-9]+', maxLength: 14 },
    })
  })

  it('disambiguates repeated and same-label sections, recognizes dates, and reads existing values', () => {
    openFixture('workday-like.html')
    const fields = scanFields(document)
    expect(fields.filter(field => field.label === 'From')).toMatchObject([
      { kind: 'month-year', sectionPath: ['Work Experience', 'Work Experience 1'], repeatIndex: 0 },
      { kind: 'month-year', sectionPath: ['Work Experience', 'Work Experience 2'], repeatIndex: 1 },
      { kind: 'date', sectionPath: ['Education'], currentValue: '2020-08', hints: { inputType: 'month' } },
    ])
    expect(fields.filter(field => field.label === 'Role Description')[0]).toMatchObject({
      kind: 'textarea', currentValue: '12',
    })
    expect(fields.filter(field => field.label === 'I currently work here').map(field => field.currentValue)).toEqual([true, false])
  })

  it('records native and custom options, groups radios, and keeps the consent checkbox unchecked', () => {
    openFixture('workday-like.html')
    const fields = scanFields(document)
    expect(fields.find(field => field.label === 'Country Phone Code')).toMatchObject({
      kind: 'combobox', currentValue: '',
      options: [
        { label: 'India (+91)', value: 'IN' },
        { label: 'United States (+1)', value: 'US', disabled: true },
      ],
    })
    expect(fields.find(field => field.label === 'Degree')).toMatchObject({
      kind: 'select', options: [{ placeholder: true }, { value: 'BS' }, { value: 'MS' }],
    })
    expect(fields.find(field => field.label === 'Field of Study')).toMatchObject({ currentValue: 'Design' })
    expect(fields.find(field => field.label === 'How did you hear about us?')).toMatchObject({
      kind: 'combobox', constraints: { multiple: true }, currentValue: ['referral'],
    })
    expect(fields.filter(field => field.kind === 'radio-group')).toMatchObject([
      { label: 'Are you authorized to work here?', required: true, currentValue: 'no',
        options: [{ label: 'Yes', value: 'yes' }, { label: 'No', value: 'no', selected: true }] },
      { label: 'Will you require sponsorship?', required: true, currentValue: 'no' },
    ])
    expect(fields.find(field => field.label === 'WhatsApp opt-in')).toMatchObject({ kind: 'checkbox', currentValue: false })
    expect(fields.find(field => field.label === 'Resume')).toMatchObject({ kind: 'file', constraints: { accept: '.pdf,.docx' } })
  })

  it('performs a read-only scan with no page changes or dispatched events', () => {
    openFixture('workday-like.html')
    const spy = vi.fn()
    for (const event of ['click', 'input', 'change', 'focusin', 'submit']) {
      document.querySelector('form')!.addEventListener(event, spy)
    }
    const observer = new MutationObserver(spy)
    observer.observe(document.documentElement, { subtree: true, attributes: true, characterData: true, childList: true })
    const html = document.documentElement.outerHTML
    const values = () => Array.from(document.querySelectorAll('input,select,textarea'), element =>
      [(element as HTMLInputElement).value, (element as HTMLInputElement).checked])
    const before = values()
    scanFields(document)
    expect(document.documentElement.outerHTML).toBe(html)
    expect(values()).toEqual(before)
    expect(observer.takeRecords()).toEqual([])
    expect(spy).not.toHaveBeenCalled()
    observer.disconnect()
  })
})

describe('scanner safeguards and DOM boundaries', () => {
  it('applies the requested label order and avoids borrowing another field’s label', () => {
    openFixture('scanner-controls.html')
    const fields = scanFields(document)
    expect(['everything', 'wrapped', 'references', 'direct', 'adjacent', 'placeholder', 'has-id', 'only-id']
      .map(id => [byId(fields, id)?.label, byId(fields, id)?.hints.labelSource])).toEqual([
      ['Explicit Label', 'explicit'], ['Wrapped', 'wrapping'], ['Reference An ARIA', 'labelledby'],
      ['Direct Label', 'aria-label'], ['Adjacent question', 'nearby'], ['Placeholder fallback', 'placeholder'],
      ['name_fallback', 'name'], ['only-id', 'id'],
    ])
  })

  it('omits hidden, disabled, read-only, action, and sensitive controls without reading sensitive values', () => {
    openFixture('scanner-controls.html')
    const excluded = [
      'hidden-input', 'readonly-input', 'disabled-input', 'password', 'tax-input', 'payment-by-label', 'payment-autocomplete',
      'payment-wrapper', 'hidden-parent', 'inert-parent', 'aria-hidden-parent', 'display-none', 'transparent',
      'visibility-hidden', 'closed-details', 'aria-disabled', 'readonly-custom', 'readonly-inner', 'disabled-fieldset',
      'submit-input', 'nested-editor',
    ]
    for (const id of ['password', 'tax-input', 'payment-by-label', 'payment-autocomplete', 'payment-wrapper']) {
      Object.defineProperty(document.getElementById(id), 'value', { get() { throw new Error('Sensitive value read') } })
    }
    const fields = scanFields(document)
    for (const id of excluded) expect(byId(fields, id), id).toBeUndefined()
    expect(byId(fields, 'legend-exception')?.label).toBe('Legend exception')
    expect(byId(fields, 'editor')).toMatchObject({ kind: 'contenteditable', currentValue: 'Draft answer here' })
    expect(byId(fields, 'multi')).toMatchObject({
      constraints: { multiple: true }, currentValue: ['html', 'sql'],
      options: [{ value: 'html' }, { value: 'other', disabled: true }, { value: 'sql' }],
    })
  })

  it('keeps equal radio names in separate forms and scans accessible frames and open shadow trees', () => {
    openFixture('scanner-controls.html')
    const frame = document.querySelector<HTMLIFrameElement>('#same-frame')!.contentDocument!
    frame.body.innerHTML = '<label for="framed">Frame text</label><input id="framed">'
    const inaccessible = document.querySelector<HTMLIFrameElement>('#other-frame')!
    Object.defineProperty(inaccessible, 'contentDocument', { value: null })
    const shadow = document.querySelector('#shadow-host')!.attachShadow({ mode: 'open' })
    shadow.innerHTML = '<fieldset><legend>Shadow profile</legend><label for="shadow-text">Shadow text</label><input id="shadow-text"><slot name="field"></slot></fieldset>'
    document.querySelector('#closed-shadow-host')!.attachShadow({ mode: 'closed' }).innerHTML = '<input id="closed">'

    const fields = scanFields(document)
    expect(fields.filter(field => field.kind === 'radio-group')).toMatchObject([
      { currentValue: '', options: [{ value: 'yes' }, { value: 'no' }] },
      { currentValue: 'yes', options: [{ value: 'yes' }, { value: 'no' }] },
    ])
    expect(byId(fields, 'framed')).toMatchObject({ label: 'Frame text', el: frame.querySelector('#framed') })
    expect(byId(fields, 'shadow-text')).toMatchObject({ label: 'Shadow text', sectionPath: ['Shadow profile'] })
    expect(byId(fields, 'slotted')).toMatchObject({ label: 'Slotted input', sectionPath: ['Shadow profile'] })
    expect(byId(fields, 'unslotted')).toBeUndefined()
    expect(byId(fields, 'closed')).toBeUndefined()
    expect(new Set(fields.map(field => field.id)).size).toBe(fields.length)
  })

  it('tracks sibling heading levels without carrying an earlier section into a new group', () => {
    openFixture('scanner-controls.html')
    document.body.innerHTML = '<form><h2>Work Experience</h2><h3>Work Experience 1</h3><div><input id="one"></div>'
      + '<h3>Work Experience 2</h3><div><input id="two"></div><h2>Education</h2><div><input id="three"></div></form>'
    const fields = scanFields(document)
    expect(fields.map(field => field.sectionPath)).toEqual([
      ['Work Experience', 'Work Experience 1'], ['Work Experience', 'Work Experience 2'], ['Education'],
    ])
  })
})
