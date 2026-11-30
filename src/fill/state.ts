import { notifyEdit, writeNative } from '../drivers/approval'
import type { BrowserWindow } from '../drivers/approval'
import { undoWorkdayChip } from '../drivers/combobox'
import { isWorkdayChipWidget, splitDateFor, workdayChipsFor, workdayWidgetFor } from '../drivers/workday-dom'
import { fieldPolicy } from '../matching/concepts'
import { disabled, visible } from '../scanner/dom'
import type { Field } from '../scanner/field'
import { scanFields } from '../scanner/scan'

type Key = readonly (Element | File | string | boolean)[]
export type ControlState = { before: Key; read: () => Key; restore: (isCurrent: () => boolean) => boolean | Promise<boolean> }

export function sameState(a: Key, b: Key): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index])
}

export function currentField(document: Document, field: Field): Field | undefined {
  const live = scanFields(document).find(candidate => candidate.el === field.el)
  if (live?.kind === field.kind && live.label === field.label
    && live.hints.inputType === field.hints.inputType && sameState(live.sectionPath, field.sectionPath)
    && fieldPolicy(live) !== 'blocked' && fieldPolicy(live) === fieldPolicy(field)) return live
}

export function captureState(document: Document, field: Field): ControlState {
  const el = field.el
  const view = el.ownerDocument.defaultView as BrowserWindow
  const set = (target: Element, prototype: object, property: string, value: string | number | boolean | FileList) => {
    if (!target.isConnected || !writeNative(prototype, target, property, value)) return false
    notifyEdit(view, target)
    return true
  }
  const split = field.kind === 'month-year' && splitDateFor(el)
  if (split) {
    const inputs = [split.month, split.year]
    const read = () => inputs.map(input => input.value)
    const before = read()
    return {
      before, read,
      restore: () => inputs.every(input => input.isConnected && visible(input) && !disabled(input) && !input.readOnly)
        && inputs.map((input, index) => set(input, view.HTMLInputElement.prototype, 'value', before[index]!)).every(Boolean),
    }
  }
  if (el instanceof view.HTMLSelectElement && field.kind === 'select') {
    const read = () => Array.from(el.options).filter(option => option.selected)
    const before = read()
    return {
      before, read,
      restore: () => {
        if (!before.every(option => option.isConnected && el.options[option.index] === option)) return false
        if (!el.multiple) return set(el, view.HTMLSelectElement.prototype, 'selectedIndex', before[0]?.index ?? -1)
        for (const option of el.options) {
          if (!writeNative(view.HTMLOptionElement.prototype, option, 'selected', before.includes(option))) return false
        }
        notifyEdit(view, el)
        return true
      },
    }
  }
  if (el instanceof view.HTMLInputElement) {
    if (field.kind === 'checkbox') {
      const read = () => [el.checked, el.indeterminate]
      const before = read()
      return { before, read, restore: () => {
        if (before[1]) return false
        if (el.checked !== before[0]) view.HTMLElement.prototype.click.call(el)
        return true
      } }
    }
    if (field.kind === 'radio-group') {
      const members = field.options.map(option => option.el).filter((input): input is HTMLInputElement =>
        input instanceof view.HTMLInputElement && input.type === 'radio')
      const read = () => members.filter(input => input.checked)
      const before = read()
      return { before, read, restore: () => {
        const previous = before[0]
        if (previous) {
          if (!previous.isConnected || !visible(previous) || disabled(previous)) return false
          view.HTMLElement.prototype.click.call(previous)
          return true
        }
        const selected = read()[0]
        return !selected || set(selected, view.HTMLInputElement.prototype, 'checked', false)
      } }
    }
    if (field.kind === 'file') {
      const read = () => Array.from(el.files ?? [])
      const before = read()
      return { before, read, restore: () =>
        !before.length && typeof view.DataTransfer === 'function'
        && set(el, view.HTMLInputElement.prototype, 'files', new view.DataTransfer().files),
      }
    }
  }
  if (field.kind === 'combobox' || field.kind === 'listbox' || field.kind === 'contenteditable') {
    const read = () => {
      const current = currentField(document, field)?.currentValue
      return Array.isArray(current) ? current : current === undefined ? [] : [current]
    }
    const widget = workdayWidgetFor(el)
    if (field.kind === 'combobox' && field.constraints.multiple && isWorkdayChipWidget(widget)) {
      const chipState = () => workdayChipsFor(widget)
      const before = chipState()
      return { before, read: chipState, restore: isCurrent => undoWorkdayChip(field, before, isCurrent) }
    }
    return { before: read(), read, restore: () => false }
  }
  if (el instanceof view.HTMLInputElement || el instanceof view.HTMLTextAreaElement) {
    const read = () => [el.value]
    const before = read()
    const prototype = el instanceof view.HTMLInputElement ? view.HTMLInputElement.prototype : view.HTMLTextAreaElement.prototype
    return { before, read, restore: () => set(el, prototype, 'value', before[0]!) }
  }
  return { before: [], read: () => [], restore: () => false }
}
