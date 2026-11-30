import { fieldPolicy, matchConcept } from '../matching/concepts'
import { confidenceThreshold } from '../matching/plan'
import type { PlanRow } from '../matching/plan'
import type { Field } from '../scanner/field'
import { scanFields } from '../scanner/scan'

export type Proposal = Extract<PlanRow, { status: 'proposed' }>
export type Value = Field['currentValue']
export type BrowserWindow = Window & typeof globalThis

export type FieldApproval = { approved: false } | { approved: true; proposal: Proposal }

export type Skip = {
  status: 'skipped'
  reason: 'approval-required' | 'blocked' | 'stale' | 'invalid' | 'unsupported' | 'missing-resume' | 'no-option'
}
export type FieldResult =
  | { status: 'applied' | 'rejected'; previous: Value; actual: Value }
  | { status: 'unchanged'; actual: Value }
  | Skip

function sameValue(left: Value, right: Value): boolean {
  if (Array.isArray(left)) {
    return Array.isArray(right) && left.length === right.length && left.every((value, index) => value === right[index])
  }
  return left === right
}

export function revalidateField(document: Document, preview: Field, approval: FieldApproval):
  { status: 'ready'; live: Field; proposal: Proposal; view: BrowserWindow } | Skip {
  if (!approval.approved) return { status: 'skipped', reason: 'approval-required' }
  const { proposal } = approval
  if (!Number.isFinite(proposal.confidence) || proposal.confidence < confidenceThreshold) {
    return { status: 'skipped', reason: 'invalid' }
  }
  if (proposal.id !== preview.id || proposal.label !== preview.label || !sameValue(proposal.sectionPath, preview.sectionPath)) {
    return { status: 'skipped', reason: 'stale' }
  }
  // Previous control events may have changed the field, its section, or its value.
  const live = scanFields(document).find(field => field.el === preview.el)
  if (!live || live.kind !== preview.kind || live.label !== preview.label
    || live.repeatIndex !== preview.repeatIndex || !sameValue(live.sectionPath, preview.sectionPath)
    || !sameValue(live.currentValue, preview.currentValue) || live.hints.inputType !== preview.hints.inputType) {
    return { status: 'skipped', reason: 'stale' }
  }
  const policy = fieldPolicy(live)
  if (policy === 'blocked' || (policy === 'sensitive' && matchConcept(live)?.concept !== proposal.concept)) {
    return { status: 'skipped', reason: 'blocked' }
  }
  const view = live.el.ownerDocument.defaultView as BrowserWindow | null
  if (!view || view.document !== live.el.ownerDocument || !live.el.isConnected) return { status: 'skipped', reason: 'stale' }
  return { status: 'ready', live, proposal, view }
}

export function writeNative(prototype: object, element: Element, property: string, value: string | number | boolean | FileList): boolean {
  const setter = Object.getOwnPropertyDescriptor(prototype, property)?.set
  if (!setter) return false
  setter.call(element, value)
  return true
}

export function notifyEdit(view: BrowserWindow, element: Element, blur = false) {
  element.dispatchEvent(new view.Event('input', { bubbles: true, composed: true }))
  if (!element.isConnected) return
  element.dispatchEvent(new view.Event('change', { bubbles: true }))
  if (blur && element.isConnected) {
    element.dispatchEvent(new view.FocusEvent('blur', { composed: true }))
    element.dispatchEvent(new view.FocusEvent('focusout', { bubbles: true, composed: true }))
  }
}
