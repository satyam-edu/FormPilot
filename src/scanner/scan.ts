import {
  ariaLabel, controls, createLabelReader, createSectionReader, disabled, legendOf, parentOf, precedingText,
  readAttribute, references, rootOf, textOf, visible,
} from './dom'
import { splitDateFor, splitDateValue, workdayChipsFor, workdayWidgetFor } from '../drivers/workday-dom'
import type { Field, FieldConstraints, FieldKind, FieldOption } from './field'

const ignoredInputTypes = new Set(['button', 'submit', 'reset', 'image', 'hidden', 'password', 'color', 'range'])
const dateInputTypes = new Set(['date', 'month', 'datetime-local', 'time', 'week'])
const governmentId = /\b(ssn|sin number|social security|social insurance number|national (?:id|identification|insurance number)|government (?:id|identification)|tax (?:id|identification)|passport(?: number| id)?|driver'?s? licen[sc]e|aadhaar|aadhar|pan (?:card|number))\b/i
const payment = /\b(?:credit card|debit card|card number|cardholder|cvv|cvc|security code|bank account|routing number|iban)\b/i
const placeholderOption = /^(?:[-–—\s]+|(?:please )?(?:select|choose)(?: an?)? (?:one|option|value)[.…]*)$/i

function sensitive(el: Element, label: string): boolean {
  if (readAttribute(el, 'autocomplete').split(/\s+/).some(token => /^(cc-|current-password|new-password|one-time-code)/i.test(token))) return true
  const text = [label, el.id, readAttribute(el, 'name'), readAttribute(el, 'aria-label'), readAttribute(el, 'placeholder')]
    .join(' ').replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
  return governmentId.test(text) || payment.test(text) || /\bpassword\b/i.test(text)
}

function kindOf(el: Element): FieldKind | undefined {
  const role = readAttribute(el, 'role')
  switch (role) {
    case 'radio': return 'radio-group'
    case 'checkbox': return 'checkbox'
    case 'combobox': return 'combobox'
    case 'listbox': return 'listbox'
  }
  if (el.localName === 'button') return 'combobox'
  if (el.localName === 'select') return 'select'
  if (el.localName === 'textarea') return 'textarea'
  if (el.localName !== 'input') return 'contenteditable'
  const input = el as HTMLInputElement
  if (ignoredInputTypes.has(input.type)) return
  if (dateInputTypes.has(input.type)) return 'date'
  switch (input.type) {
    case 'checkbox': case 'email': case 'tel': case 'number': case 'file':
      return input.type
    case 'radio':
      return 'radio-group'
    default:
      return /\bmm\s*[/-]\s*yyyy\b/i.test(input.placeholder)
        || /\bmm\s*[/-]\s*yyyy\b/i.test(readAttribute(el, 'aria-placeholder')) ? 'month-year' : 'text'
  }
}

function constraintsOf(el: Element): FieldConstraints {
  function length(name: string) {
    const raw = readAttribute(el, name)
    return /^\d+$/.test(raw) ? Number(raw) : undefined
  }
  return {
    min: readAttribute(el, 'min') || undefined,
    max: readAttribute(el, 'max') || undefined,
    step: readAttribute(el, 'step') || undefined,
    minLength: length('minlength'),
    maxLength: length('maxlength'),
    pattern: readAttribute(el, 'pattern') || undefined,
    accept: readAttribute(el, 'accept') || undefined,
    multiple: el.matches('[multiple],[aria-multiselectable=true i]'),
  }
}

const required = (el: Element) => el.matches('[required],[aria-required=true i]')
const listboxSelector = '[role=listbox]'

function listboxesFor(el: Element): Element[] {
  return [...new Set([
    ...references(el, 'aria-controls'),
    ...references(el, 'aria-owns'),
    ...el.querySelectorAll(listboxSelector),
  ].filter(node => node !== el && node.matches(listboxSelector)))]
}

export function optionOf(el: Element): FieldOption {
  if (el.localName === 'option') {
    const option = el as HTMLOptionElement
    const label = option.label.trim()
    return {
      el, label, value: option.value, selected: option.selected,
      disabled: disabled(option) || Boolean(option.closest('optgroup[disabled]')),
      placeholder: !option.value || placeholderOption.test(label),
    }
  }
  const label = ariaLabel(el)?.label || textOf(el)
  const value = readAttribute(el, 'data-value') || readAttribute(el, 'value') || label
  return {
    el, label, value, disabled: disabled(el),
    selected: el.matches('[aria-selected=true i],[aria-checked=true i]'),
    placeholder: !value || placeholderOption.test(label),
  }
}

function roleOptions(el: Element, listboxes: Element[]): FieldOption[] {
  const containers = el.matches(listboxSelector) ? [el] : listboxes.length ? listboxes : [el]
  return [...new Set(containers.flatMap(container => [
    ...container.querySelectorAll('[role=option]'),
    ...references(container, 'aria-owns').filter(option => option.matches('[role=option]')),
  ]))].map(optionOf)
}

function currentValueOf(el: Element, kind: FieldKind, options: FieldOption[], isMultiple: boolean): Field['currentValue'] {
  if (kind === 'checkbox') {
    return el.localName === 'input' ? (el as HTMLInputElement).checked : el.matches('[aria-checked=true i]')
  }
  if (kind === 'file') return Array.from((el as HTMLInputElement).files ?? [], file => file.name)
  if (kind === 'select' || kind === 'listbox' || kind === 'combobox') {
    const chips = kind === 'combobox' ? workdayChipsFor(workdayWidgetFor(el)) : []
    if (chips.length) return isMultiple || chips.length > 1 ? chips : chips[0]!
    const selected = options.filter(option => option.selected && !option.placeholder).map(option => option.value)
    if (isMultiple) return selected
    if (selected[0]) return selected[0]
    if (kind === 'combobox') {
      const input = el.localName === 'input' ? el as HTMLInputElement : el.querySelector('input')
      if (input) return input.value
      const value = readAttribute(el, 'aria-valuetext') || textOf(el)
      return placeholderOption.test(value) ? '' : value
    }
    return ''
  }
  if (el.localName === 'input' || el.localName === 'textarea') return (el as HTMLInputElement | HTMLTextAreaElement).value
  return el.textContent ?? ''
}

function ancestor(el: Element, selector: string): Element | null {
  for (let node = parentOf(el); node; node = parentOf(node)) {
    if (node.matches(selector)) return node
  }
  return null
}

export function scanFields(document: Document): Field[] {
  const { explicitLabel, labelOf } = createLabelReader()
  const sectionOf = createSectionReader()
  const candidates = Array.from(controls(document)).flatMap(el => {
    const split = splitDateFor(el)
    if (split && (el !== split.month || !visible(split.year) || disabled(split.year) || split.year.readOnly)) return []
    const kind = split ? 'month-year' : kindOf(el)
    if (!kind || (el.localName === 'input' && ignoredInputTypes.has((el as HTMLInputElement).type))) return []
    if (el.localName === 'input' && ancestor(el, '[role=combobox]')) return []
    if (kind === 'contenteditable' && ancestor(el, '[contenteditable]:not([contenteditable=false i])')) return []
    const label = split
      ? ariaLabel(split.root) ?? explicitLabel(split.root) ?? labelOf(el)
      : labelOf(el)
    if (sensitive(el, label.label)) return []
    return [{ el, kind, label, split, listboxes: kind === 'combobox' ? listboxesFor(el) : [] }]
  })
  const ownedLists = new Set(candidates.flatMap(candidate => candidate.listboxes))
  const fields: Field[] = []
  const ariaGroups = new Map<Element, Field>()
  const nativeGroups = new Map<Document | ShadowRoot, Map<HTMLFormElement | null, Map<string, Field>>>()

  function nativeGroupFor(input: HTMLInputElement) {
    const root = rootOf(input)
    let forms = nativeGroups.get(root)
    if (!forms) nativeGroups.set(root, forms = new Map())
    let names = forms.get(input.form)
    if (!names) forms.set(input.form, names = new Map())
    return names
  }

  for (const { el, kind, label, listboxes, split } of candidates) {
    if (ownedLists.has(el)) continue
    const input = el.localName === 'input' ? el as HTMLInputElement : undefined
    const inputType = input?.type ?? ''
    let name = label.label
    let source = label.source
    let group: Element | null = null
    let field: Field | undefined
    let radio: FieldOption | undefined
    let nativeGroup: Map<string, Field> | undefined

    if (kind === 'radio-group') {
      group = ancestor(el, '[role=radiogroup]')
      if (group && sensitive(group, ariaLabel(group)?.label || precedingText(group))) continue
      if (!group && input?.name) nativeGroup = nativeGroupFor(input)
      field = group ? ariaGroups.get(group) : nativeGroup?.get(input!.name)
      const optionLabel = explicitLabel(el)?.label || (input ? input.value : textOf(el))
      radio = {
        el, label: optionLabel, value: input?.value ?? (readAttribute(el, 'data-value') || optionLabel),
        disabled: false, selected: input?.checked ?? el.matches('[aria-checked=true i]'), placeholder: false,
      }
      if (field) {
        field.options.push(radio)
        if (radio.selected) field.currentValue = radio.value
        field.required ||= required(el)
        continue
      }
      const legend = ancestor(el, 'fieldset')
      const title = (group && ariaLabel(group)) || undefined
      if (title) ({ label: name, source } = title)
      else {
        const nearby = (group && precedingText(group)) || (legend && legendOf(legend))
        if (nearby) {
          name = nearby
          source = 'nearby'
        } else if (input?.name) {
          name = input.name
          source = 'name'
        }
      }
    }

    const options = radio ? [radio] : kind === 'select'
      ? Array.from((el as HTMLSelectElement).options, optionOf)
      : kind === 'combobox' || kind === 'listbox' ? roleOptions(el, listboxes) : []
    const constraints = split ? { multiple: false } : constraintsOf(el)
    if (listboxes.some(listbox => listbox.matches('[aria-multiselectable=true i]'))) constraints.multiple = true

    field = {
      id: 'field-' + (fields.length + 1), el, kind, label: name,
      ...sectionOf(el), options, required: required(el) || Boolean(group && required(group)), constraints,
      currentValue: split ? splitDateValue(split) : radio ? radio.selected ? radio.value : ''
        : currentValueOf(el, kind, options, constraints.multiple),
      hints: {
        labelSource: source, name: readAttribute(el, 'name'), domId: el.id,
        autocomplete: readAttribute(el, 'autocomplete'),
        placeholder: split ? 'MM/YYYY' : readAttribute(el, 'placeholder') || readAttribute(el, 'aria-placeholder'),
        inputType,
      },
    }
    fields.push(field)
    if (group) ariaGroups.set(group, field)
    if (nativeGroup) nativeGroup.set(input!.name, field)
  }
  return fields
}
