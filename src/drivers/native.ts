import { matchConcept } from '../matching/concepts'
import { acceptsFile, fitsConstraints } from '../matching/format'
import type { ResumeReference } from '../profile'
import type { Field } from '../scanner/field'
import { notifyEdit, revalidateField, writeNative } from './approval'
import type { BrowserWindow, FieldApproval, FieldResult, Proposal, Value } from './approval'

export interface ResumeAttachment {
  reference: ResumeReference
  file: File
}

export type NativeApproval = FieldApproval & { attachment?: ResumeAttachment }
export type NativeResult = FieldResult

const textTypes = new Set(['text', 'email', 'tel', 'url', 'search', 'number', 'date', 'month'])
const textKinds = new Set(['text', 'textarea', 'email', 'tel', 'number', 'date'])

function result(previous: Value, actual: Value, accepted: boolean): NativeResult {
  return { status: accepted ? 'applied' : 'rejected', previous, actual }
}

function applyText(field: Field, proposal: Proposal, view: BrowserWindow, alternate: boolean): NativeResult {
  const el = field.el
  const isInput = el instanceof view.HTMLInputElement
  const isArea = el instanceof view.HTMLTextAreaElement
  if ((!isInput && !isArea) || (isInput && !textTypes.has(el.type))) {
    return { status: 'skipped', reason: 'unsupported' }
  }
  const { value } = proposal
  if (typeof value !== 'string' || !value.trim() || !fitsConstraints(value, field)) return { status: 'skipped', reason: 'invalid' }

  const previous = el.value
  if (previous === value) return { status: 'unchanged', actual: previous }
  const prototype = isInput ? view.HTMLInputElement.prototype : view.HTMLTextAreaElement.prototype
  // The detached copy checks browser type sanitization and live HTML constraints.
  const probe = el.cloneNode(false) as HTMLInputElement | HTMLTextAreaElement
  probe.value = value
  if (probe.value !== value || !probe.validity.valid) return { status: 'skipped', reason: 'invalid' }
  if (!writeNative(prototype, el, 'value', value)) return { status: 'skipped', reason: 'unsupported' }
  if (alternate) {
    el.dispatchEvent(new view.InputEvent('input', { bubbles: true, composed: true, inputType: 'insertReplacementText', data: value }))
    if (el.isConnected) el.dispatchEvent(new view.Event('change', { bubbles: true }))
  } else {
    notifyEdit(view, el, true)
  }
  return result(previous, el.value, el.isConnected && el.value === value)
}

function approvedOption(field: Field, proposal: Proposal) {
  const eligible = field.options.filter(option => option.value === proposal.optionValue
    && option.label === proposal.value && !option.disabled && !option.placeholder)
  return eligible.length === 1 ? eligible[0] : undefined
}

function applySelect(field: Field, proposal: Proposal, view: BrowserWindow): NativeResult {
  const el = field.el
  if (!(el instanceof view.HTMLSelectElement)) return { status: 'skipped', reason: 'unsupported' }
  const option = approvedOption(field, proposal)?.el
  if (!(option instanceof view.HTMLOptionElement) || el.options[option.index] !== option) {
    return { status: 'skipped', reason: 'stale' }
  }
  const previous = field.currentValue
  const selectedOptions = () => Array.from(el.options).filter(item => item.selected)
  const before = selectedOptions()
  if (before.length === 1 && before[0] === option) return { status: 'unchanged', actual: previous }
  if (!writeNative(view.HTMLSelectElement.prototype, el, 'selectedIndex', option.index)) {
    return { status: 'skipped', reason: 'unsupported' }
  }
  notifyEdit(view, el)
  const selected = selectedOptions()
  const actual = el.multiple ? selected.map(item => item.value) : el.value
  return result(previous, actual, el.isConnected && selected.length === 1 && selected[0] === option)
}

function applyRadio(field: Field, proposal: Proposal, view: BrowserWindow): NativeResult {
  const el = field.el
  const option = approvedOption(field, proposal)?.el
  if (!option) return { status: 'skipped', reason: 'stale' }
  if (!(el instanceof view.HTMLInputElement) || !(option instanceof view.HTMLInputElement)
    || el.type !== 'radio' || option.type !== 'radio') return { status: 'skipped', reason: 'unsupported' }

  const root = option.getRootNode() as Document | ShadowRoot
  const group = option.name
    ? Array.from(root.querySelectorAll<HTMLInputElement>('input[type=radio]'))
      .filter(radio => radio.name === option.name && radio.form === option.form)
    : [option]
  if (!group.includes(el) || field.options.some(item => !group.includes(item.el as HTMLInputElement))) {
    return { status: 'skipped', reason: 'unsupported' }
  }
  const selected = group.find(radio => radio.checked)
  if (selected && !field.options.some(item => item.el === selected)) return { status: 'skipped', reason: 'stale' }
  if (option === selected) return { status: 'unchanged', actual: option.value }
  view.HTMLElement.prototype.click.call(option)
  return result(selected?.value ?? '', group.find(radio => radio.checked)?.value ?? '', option.isConnected && option.checked)
}

function applyCheckbox(field: Field, proposal: Proposal, view: BrowserWindow): NativeResult {
  const el = field.el
  if (proposal.concept !== 'exp.current' || matchConcept(field)?.concept !== 'exp.current') {
    return { status: 'skipped', reason: 'blocked' }
  }
  if (!(el instanceof view.HTMLInputElement) || el.type !== 'checkbox') return { status: 'skipped', reason: 'unsupported' }
  if (typeof proposal.value !== 'boolean') return { status: 'skipped', reason: 'invalid' }
  const previous = el.checked
  if (previous === proposal.value && !el.indeterminate) return { status: 'unchanged', actual: previous }
  if (el.indeterminate) return { status: 'skipped', reason: 'stale' }
  view.HTMLElement.prototype.click.call(el)
  return result(previous, el.checked, el.isConnected && el.checked === proposal.value)
}

function applyFile(field: Field, proposal: Proposal, attachment: ResumeAttachment | undefined, view: BrowserWindow): NativeResult {
  const el = field.el
  if (proposal.concept !== 'documents.resume' || matchConcept(field)?.concept !== 'documents.resume') {
    return { status: 'skipped', reason: 'blocked' }
  }
  if (!(el instanceof view.HTMLInputElement) || el.type !== 'file') {
    return { status: 'skipped', reason: 'unsupported' }
  }
  if (!attachment) return { status: 'skipped', reason: 'missing-resume' }
  const { reference, file } = attachment
  if (proposal.value !== reference.name || file.name !== reference.name || file.type !== reference.type
    || file.size !== reference.size || !file.size || !acceptsFile(file, el.accept)) {
    return { status: 'skipped', reason: 'invalid' }
  }
  const previous = Array.from(el.files ?? [], item => item.name)
  if (previous.length) return { status: 'skipped', reason: 'stale' }
  if (typeof view.DataTransfer !== 'function') return { status: 'skipped', reason: 'unsupported' }
  const transfer = new view.DataTransfer()
  if (!transfer.items.add(file) || !writeNative(view.HTMLInputElement.prototype, el, 'files', transfer.files)) {
    return { status: 'skipped', reason: 'unsupported' }
  }
  notifyEdit(view, el)
  const actual = Array.from(el.files ?? [], item => item.name)
  const stored = el.files?.item(0)
  return result(previous, actual, el.isConnected && actual.length === 1
    && stored?.name === file.name && stored.size === file.size && stored.type === file.type)
}

export function applyNativeField(document: Document, preview: Field, approval: NativeApproval, alternate = false): NativeResult {
  const target = revalidateField(document, preview, approval)
  if (target.status !== 'ready') return target
  const { live, proposal, view } = target
  if (textKinds.has(live.kind)) return applyText(live, proposal, view, alternate)
  switch (live.kind) {
    case 'select': return applySelect(live, proposal, view)
    case 'radio-group': return applyRadio(live, proposal, view)
    case 'checkbox': return applyCheckbox(live, proposal, view)
    case 'file': return applyFile(live, proposal, approval.attachment, view)
    default: return { status: 'skipped', reason: 'unsupported' }
  }
}
