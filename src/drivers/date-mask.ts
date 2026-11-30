import { fitsConstraints } from '../matching/format'
import { disabled, visible } from '../scanner/dom'
import type { Field } from '../scanner/field'
import { notifyEdit, revalidateField, writeNative } from './approval'
import type { BrowserWindow, FieldApproval, FieldResult } from './approval'
import { monthYearInputTypes, splitDateFor, splitDateValue } from './workday-dom'

function typeMask(view: BrowserWindow, input: HTMLInputElement, value: string): boolean {
  const prototype = view.HTMLInputElement.prototype
  const attribute = input.value
  const digits = (text: string) => text.replace(/\D/g, '')
  const usable = () => input.isConnected && monthYearInputTypes.has(input.type) && !input.readOnly && !disabled(input) && visible(input)
  if (input.value === value) return true
  if (input.value || !usable()) return false

  view.HTMLElement.prototype.focus.call(input, { preventScroll: true })
  if (input.value || !usable()) return false
  let prefix = ''
  for (const key of value) {
    if (!usable()) break
    prefix += key
    const keyDown = new view.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, composed: true })
    const allowed = input.dispatchEvent(keyDown)
    const inputEvent = { data: key, inputType: 'insertText', bubbles: true, composed: true }
    if (allowed && usable()
      && input.dispatchEvent(new view.InputEvent('beforeinput', { ...inputEvent, cancelable: true }))) {
      if (!usable() || !writeNative(prototype, input, 'value', prefix)) break
      input.dispatchEvent(new view.InputEvent('input', inputEvent))
    }
    input.dispatchEvent(new view.KeyboardEvent('keyup', { key, bubbles: true, composed: true }))
    if (digits(input.value) !== digits(prefix)) break
  }
  if (input.isConnected) input.dispatchEvent(new view.Event('change', { bubbles: true }))
  if (input.isConnected) view.HTMLElement.prototype.blur.call(input)
  if (usable() && input.value === value) return true
  if (usable() && input.value !== attribute && writeNative(prototype, input, 'value', attribute)) notifyEdit(view, input)
  return false
}

export function applyWorkdayDate(document: Document, preview: Field, approval: FieldApproval): FieldResult {
  const target = revalidateField(document, preview, approval)
  if (target.status !== 'ready') return target
  const { live, proposal, view } = target
  const input = live.el
  if (live.kind !== 'month-year' || !(input instanceof view.HTMLInputElement) || !monthYearInputTypes.has(input.type)) {
    return { status: 'skipped', reason: 'unsupported' }
  }
  const { value } = proposal
  const parsed = typeof value === 'string' && /^(0[1-9]|1[0-2])([/-])([1-9]\d{3})$/.exec(value)
  if (!parsed || typeof value !== 'string' || !fitsConstraints(value, live)) return { status: 'skipped', reason: 'invalid' }
  const previous = live.currentValue
  if (previous === value) return { status: 'unchanged', actual: previous }
  if (previous !== '') return { status: 'skipped', reason: 'stale' }

  const split = splitDateFor(input)
  if (split) {
    if (parsed[2] !== '/') return { status: 'skipped', reason: 'invalid' }
    if (!typeMask(view, split.month, parsed[1]!) || !typeMask(view, split.year, parsed[3]!)) {
      if (split.month.isConnected && split.month.value === parsed[1]
          && writeNative(view.HTMLInputElement.prototype, split.month, 'value', '')) notifyEdit(view, split.month)
      return { status: 'rejected', previous, actual: splitDateValue(split) }
    }
    const actual = splitDateValue(split)
    return { status: actual === value ? 'applied' : 'rejected', previous, actual }
  }
  const accepted = typeMask(view, input, value)
  return { status: accepted ? 'applied' : 'rejected', previous, actual: input.value }
}
