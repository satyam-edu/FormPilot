import { fieldPolicy, normalize } from '../matching/concepts'
import { matchOption } from '../matching/format'
import { ariaLabel, disabled, readAttribute, references, rootOf, textOf, visible } from '../scanner/dom'
import type { Field, FieldOption } from '../scanner/field'
import { optionOf } from '../scanner/scan'
import { revalidateField, writeNative } from './approval'
import type { BrowserWindow, FieldApproval, FieldResult, Proposal } from './approval'
import { waitFor } from './wait'
import { isWorkdayChipWidget, workdayChipsFor, workdayWidgetFor } from './workday-dom'

const panelSelector = '[role=listbox],[data-automation-id="activeListContainer"]'
const optionSelector = '[role=option],[data-automation-id="promptOption"]'
const searchSelector = 'input[role=combobox],input[type=search],input[data-automation-id="multiSelectInput"]'
const triggerSelector = 'button[aria-haspopup=listbox],button[aria-expanded],input[role=combobox]'
const actionText = /^(?:submit|apply|next|save)(?:\s|$)/i
const wait = 1000

function safeToClick(el: Element, view: BrowserWindow): el is HTMLElement {
  if (!(el instanceof view.HTMLElement) || !el.isConnected || !visible(el) || disabled(el)) return false
  if (el.closest('a[href]') || el.querySelector('button:not([type=button]),input,select,textarea,a[href]')) return false
  if (el instanceof view.HTMLButtonElement && el.type !== 'button') return false
  if (el instanceof view.HTMLInputElement && !['text', 'search'].includes(el.type)) return false
  return !actionText.test(ariaLabel(el)?.label ?? '') && !actionText.test(textOf(el))
}

function searchInput(widget: Element, panels: Element[], view: BrowserWindow): HTMLInputElement | undefined {
  const inputs = new Set([widget, ...widget.querySelectorAll(searchSelector + ',input[type=text],input:not([type])'),
    ...panels.flatMap(panel => [...panel.querySelectorAll(searchSelector)])])
  const active = [...inputs].filter((el): el is HTMLInputElement =>
    el instanceof view.HTMLInputElement && ['text', 'search'].includes(el.type)
    && el.isConnected && !el.readOnly && !disabled(el) && visible(el)
    && !/(?:^|\s)(?:cc-|current-password\b|new-password\b|one-time-code\b)/i.test(el.autocomplete)
    && !/\b(?:ssn|social security|password|passport|government id|national id|card number|cvv)\b/u
      .test(normalize([ariaLabel(el)?.label, el.id, el.name, readAttribute(el, 'placeholder')].join(' '))))
  return active.length === 1 ? active[0] : undefined
}

function relatedPanels(el: Element, widget: Element): Element[] {
  const anchors = new Set([el, widget, ...widget.querySelectorAll(triggerSelector + ',' + searchSelector)])
  const linked = [...anchors].flatMap(anchor => [...references(anchor, 'aria-controls'), ...references(anchor, 'aria-owns')])
  const panels = [...new Set([el, ...linked, ...widget.querySelectorAll(panelSelector)])]
    .filter(candidate => candidate.matches(panelSelector))
  return panels.filter(panel => !panels.some(parent => parent !== panel && parent.contains(panel)))
}

function visibleOptions(panels: Element[], view: BrowserWindow): FieldOption[] {
  const raw = [...new Set(panels.flatMap(panel =>
    visible(panel) && !panel.matches('[aria-busy=true i]') ? [...panel.querySelectorAll(optionSelector)] : []))]
  return raw.filter(el => !el.parentElement?.closest(optionSelector) && safeToClick(el, view)).map(optionOf)
}

function approvedChoice(proposal: Proposal & { value: string }, options: FieldOption[], sensitive: boolean) {
  if (proposal.optionValue !== undefined) {
    const exact = options.filter(option => option.value === proposal.optionValue && option.label === proposal.value
      && !option.disabled && !option.placeholder)
    return exact.length === 1 ? { option: exact[0]!, score: 1 } : undefined
  }
  return matchOption(proposal.value, options, proposal.concept, sensitive)
}

function search(view: BrowserWindow, input: HTMLInputElement, value: string) {
  if (!writeNative(view.HTMLInputElement.prototype, input, 'value', value)) return false
  input.dispatchEvent(new view.InputEvent('input', { data: value, inputType: 'insertReplacementText', bubbles: true, composed: true }))
  return true
}

export async function applyWorkdayChoice(document: Document, preview: Field, approval: FieldApproval, isCurrent = () => true): Promise<FieldResult> {
  const target = revalidateField(document, preview, approval)
  if (target.status !== 'ready') return target
  const { live, view, proposal } = target
  if (!['combobox', 'listbox'].includes(live.kind)) return { status: 'skipped', reason: 'unsupported' }
  if (typeof proposal.value !== 'string' || !proposal.value.trim()) return { status: 'skipped', reason: 'invalid' }
  const approved = { ...proposal, value: proposal.value }
  const previous = live.currentValue
  const widget = workdayWidgetFor(live.el)
  const verifyChips = live.constraints.multiple && isWorkdayChipWidget(widget)
  const initialChips = workdayChipsFor(widget)
  const initialButton = live.el instanceof view.HTMLButtonElement ? textOf(live.el) : undefined
  const root = rootOf(widget)
  const panels = () => relatedPanels(live.el, widget)
  const choices = () => visibleOptions(panels(), view)
  const policy = fieldPolicy(live)
  const matches = (actual: string) =>
    [approved.value, approved.optionValue].some(value => value !== undefined && normalize(actual) === normalize(value))
  if ((Array.isArray(previous) ? previous.some(matches) : typeof previous === 'string' && previous && matches(previous))) {
    return { status: 'unchanged', actual: previous }
  }
  if (!Array.isArray(previous) && previous !== '') return { status: 'skipped', reason: 'stale' }

  const trigger = live.el.matches(triggerSelector) ? live.el : widget.querySelector(triggerSelector)
  if (live.kind !== 'listbox' && !panels().some(visible) && !trigger?.matches('[aria-expanded=true i]')) {
    if (!trigger || !safeToClick(trigger, view)) return { status: 'skipped', reason: 'unsupported' }
    view.HTMLElement.prototype.click.call(trigger)
  }

  const currentChoice = (options = choices()) => approvedChoice(approved, options, policy === 'sensitive')
  const inputOrChoice = await waitFor(view, root, () => {
    const open = panels().filter(visible)
    const input = searchInput(widget, open, view)
    const option = currentChoice()
    return input || option ? { input, option } : undefined
  }, wait)
  if (!isCurrent()) return { status: 'skipped', reason: 'stale' }
  if (!inputOrChoice || !live.el.isConnected) return { status: 'skipped', reason: 'no-option' }
  const { input } = inputOrChoice
  let requested = false
  const originalQuery = input?.value ?? ''
  const clearQuery = () => {
    if (requested && input?.isConnected && input.value === approved.value && !input.readOnly && !disabled(input)) {
      search(view, input, originalQuery)
    }
  }

  const direct = inputOrChoice.option
  let option = direct?.option
  if ((!direct || direct.score < 0.95) && policy === 'normal' && input && !input.value
    && search(view, input, approved.value)) {
    requested = true
    option = await waitFor(view, root, () => currentChoice()?.option, wait)
  } else if (!option) {
    option = await waitFor(view, root, () => currentChoice()?.option, wait)
  }
  if ((requested && input?.value !== approved.value)
    || JSON.stringify(workdayChipsFor(widget)) !== JSON.stringify(initialChips)
    || (initialButton !== undefined && textOf(live.el) !== initialButton)) {
    clearQuery()
    return { status: 'skipped', reason: 'stale' }
  }
  if (!isCurrent()) return { status: 'skipped', reason: 'stale' }
  if (!option || !live.el.isConnected || !safeToClick(option.el, view)
    || !choices().some(current => current.el === option?.el && current.label === option?.label && current.value === option?.value)) {
    clearQuery()
    return { status: 'skipped', reason: 'no-option' }
  }
  const selected = option
  const clickedLabel = normalize(selected.label)
  const clickedValue = normalize(selected.value)
  const chipsBefore = workdayChipsFor(widget)
  if (chipsBefore.some(value => normalize(value) === clickedLabel || normalize(value) === clickedValue)) {
    clearQuery()
    return { status: 'unchanged', actual: chipsBefore }
  }
  if (selected.selected) {
    clearQuery()
    return verifyChips ? { status: 'skipped', reason: 'stale' } : { status: 'unchanged', actual: selected.value }
  }
  view.HTMLElement.prototype.click.call(selected.el)
  const actual = await waitFor(view, root, () => {
    if (!live.el.isConnected) return
    const chips = workdayChipsFor(widget)
    if (chips.some(value => normalize(value) === clickedLabel || normalize(value) === clickedValue)
      && chipsBefore.every(old => chips.includes(old))) return chips
    if (verifyChips || (live.constraints.multiple && chipsBefore.length)) return
    const currentOptions = panels().flatMap(panel => [...panel.querySelectorAll(optionSelector)])
    if (currentOptions.some(element => {
      const current = optionOf(element)
      return current.selected && normalize(current.label) === clickedLabel && normalize(current.value) === clickedValue
    })) return live.constraints.multiple ? [selected.value] : selected.value
    if (!requested && input?.value && input.value !== originalQuery && normalize(input.value) === clickedLabel) return input.value
    if (live.el instanceof view.HTMLButtonElement && normalize(textOf(live.el)) === clickedLabel) return selected.value
    if (requested && input?.value && normalize(input.value) === clickedLabel && input.value !== approved.value) return input.value
  }, wait)
  if (actual === undefined) {
    clearQuery()
    return { status: 'rejected', previous, actual: workdayChipsFor(widget).length ? workdayChipsFor(widget) : previous }
  }
  return { status: 'applied', previous, actual }
}

export async function undoWorkdayChip(field: Field, previous: string[], isCurrent: () => boolean): Promise<boolean> {
  const view = field.el.ownerDocument.defaultView as BrowserWindow | null
  const widget = workdayWidgetFor(field.el)
  const chips = workdayChipsFor(widget)
  if (!view || !isCurrent() || !isWorkdayChipWidget(widget) || chips.length !== previous.length + 1
    || !previous.every((value, index) => chips[index] === value)) return false

  const panels = () => relatedPanels(field.el, widget)
  const input = () => searchInput(widget, panels().filter(visible), view)
  if (!input()) {
    const trigger = field.el.matches(triggerSelector) ? field.el : widget.querySelector(triggerSelector)
    if (!trigger || !safeToClick(trigger, view)) return false
    if (!trigger.matches('[aria-expanded=true i]')) view.HTMLElement.prototype.click.call(trigger)
  }
  const search = await waitFor(view, rootOf(widget), input, wait)
  if (!search || !isCurrent() || search.value || JSON.stringify(workdayChipsFor(widget)) !== JSON.stringify(chips)) return false
  view.HTMLElement.prototype.focus.call(search, { preventScroll: true })
  if (!isCurrent() || search.value) return false
  search.dispatchEvent(new view.KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true, composed: true }))
  search.dispatchEvent(new view.KeyboardEvent('keyup', { key: 'Backspace', bubbles: true, composed: true }))
  const restored = await waitFor(view, rootOf(widget), () =>
    JSON.stringify(workdayChipsFor(widget)) === JSON.stringify(previous) ? true : undefined, 350)
  return restored === true
}
