import type { Proposal } from '../drivers/approval'
import { applyWorkdayChoice } from '../drivers/combobox'
import { applyWorkdayDate } from '../drivers/date-mask'
import { applyNativeField } from '../drivers/native'
import type { NativeResult, ResumeAttachment } from '../drivers/native'
import { applyWorkdayRepeats } from '../drivers/repeat-section'
import type { RepeatSection } from '../drivers/repeat-section'
import { buildPlan } from '../matching/plan'
import { emptyProfile } from '../profile'
import { parentOf } from '../scanner/dom'
import type { Field } from '../scanner/field'
import { describeFields } from '../scanner/metadata'
import { scanFields } from '../scanner/scan'
import type { Attachment, RepeatPlan, ReportItem } from './protocol'
import { captureState, currentField, sameState } from './state'
import type { ControlState } from './state'

export interface FillJob { field: Field; proposal: Proposal }
export interface Journal { field: Field; state: ControlState; after: ReturnType<ControlState['read']> }
export interface Receipt { item: ReportItem; field?: Field; journal?: Journal }
const skipDetails = {
  'approval-required': 'Skipped in the preview', blocked: 'Requires manual entry', stale: 'This field changed after preview',
  invalid: 'The value does not fit this field', unsupported: 'This control requires manual entry',
  'missing-resume': 'The saved resume is unavailable', 'no-option': 'No safe option was available',
}

function inside(node: Element, container: Element): boolean {
  for (let next: Element | null = node; next; next = parentOf(next)) if (next === container) return true
  return false
}

export function decodeAttachment(attachment: Attachment | null): ResumeAttachment | undefined {
  if (!attachment) return
  const { reference, encoded, lastModified } = attachment
  const bytes = typeof Uint8Array.fromBase64 === 'function' ? Uint8Array.fromBase64(encoded)
    : Uint8Array.from(atob(encoded), char => char.charCodeAt(0))
  return { reference, file: new File([bytes], reference.name, { type: reference.type, lastModified }) }
}

function runJob(document: Document, { field, proposal }: FillJob, attachment: ResumeAttachment | undefined,
  isCurrent: () => boolean, retry = false) {
  const approval = { approved: true as const, proposal }
  if (field.kind === 'month-year') return applyWorkdayDate(document, field, approval)
  if (field.kind === 'combobox' || field.kind === 'listbox') return applyWorkdayChoice(document, field, approval, isCurrent)
  return applyNativeField(document, field, { ...approval, attachment }, retry)
}

function reportFor(job: FillJob, outcome: ReportItem['outcome'], detail: string): ReportItem {
  const { label, concept, value, confidence } = job.proposal
  return { label, concept, value, confidence, outcome, detail }
}

const settle = (document: Document) => new Promise<void>(resolve => document.defaultView?.setTimeout(resolve, 35))

export async function applyJobs(
  document: Document, jobs: FillJob[], attachment: ResumeAttachment | undefined, isCurrent: () => boolean,
): Promise<Receipt[]> {
  const attempted: { job: FillJob; result: NativeResult; state?: ControlState; observed?: ReturnType<ControlState['read']> }[] = []
  for (const job of jobs) {
    const live = isCurrent() && currentField(document, job.field)
    if (!live) {
      attempted.push({ job, result: { status: 'skipped', reason: 'stale' } })
      continue
    }
    const state = captureState(document, live)
    try {
      const operation = runJob(document, job, attachment, isCurrent)
      const result = operation instanceof Promise ? await operation : operation
      attempted.push({ job, result, state, observed: state.read() })
    } catch {
      attempted.push({ job, result: { status: 'rejected', previous: job.field.currentValue, actual: job.field.currentValue }, state, observed: state.read() })
    }
  }
  await settle(document)
  const receipts: Receipt[] = []
  for (const { job, result, state, observed } of attempted) {
    const field = job.field
    if (result.status === 'skipped' || result.status === 'unchanged' || !state || !observed) {
      receipts.push({ field, item: reportFor(job, 'skipped', result.status === 'skipped' ? skipDetails[result.reason] : 'Already set') })
      continue
    }
    const live = isCurrent() && currentField(document, field)
    let after = state.read()
    let verified = live && result.status === 'applied' && !sameState(observed, state.before) && sameState(after, observed)
    if (!verified && live && field.kind !== 'file' && sameState(after, state.before)) {
      try {
        const retried = await runJob(document, job, attachment, isCurrent, true)
        const retryValue = state.read()
        await settle(document)
        after = state.read()
        verified = isCurrent() && retried.status === 'applied' && !!currentField(document, field) && sameState(after, retryValue)
      } catch {
        verified = false
      }
    }
    const changed = live && !sameState(state.before, after)
    const journal = changed && (verified || sameState(observed, after)) ? { field, state, after } : undefined
    receipts.push({
      field, journal,
      item: reportFor(job, verified ? 'filled' : 'failed', verified ? 'Verified on the page' : 'The page did not keep this value'),
    })
  }
  return receipts
}

export async function addApprovedEntries(
  document: Document, sections: RepeatSection[], plans: RepeatPlan[], isCurrent: () => boolean,
): Promise<{ jobs: FillJob[]; receipts: Receipt[] }> {
  const jobs: FillJob[] = []
  const receipts: Receipt[] = []
  for (const plan of plans) {
    const section = sections[plan.sectionIndex]
    if (!isCurrent() || section?.kind !== plan.kind) {
      for (const entry of plan.entries) receipts.push({ item: { label: entry.label, outcome: 'skipped', detail: 'This section changed after preview' } })
      continue
    }
    const result = await applyWorkdayRepeats(section, { approved: true, entries: plan.entries }, isCurrent)
    for (const entry of plan.entries) {
      const added = result.added.find(block => block.profileIndex === entry.profileIndex)
      if (!added) {
        receipts.push({ item: { label: entry.label, outcome: 'failed', detail: 'The page did not add this section' } })
        continue
      }
      receipts.push({ item: { label: entry.label, outcome: 'filled', detail: 'Section added' } })
      const profile = emptyProfile()
      if (entry.work) profile.experience = [entry.work]
      if (entry.education) profile.education = [entry.education]
      const fields = scanFields(document).filter(field => inside(field.el, added.element))
      const metadata = describeFields(fields).map(field => ({ ...field, repeatIndex: 0 }))
      const prefix = plan.kind === 'experience' ? 'exp.' : 'edu.'
      for (const proposal of buildPlan(metadata, { profile, answerBank: [], resume: null })) {
        const field = fields.find(item => item.id === proposal.id)
        if (proposal.status === 'proposed' && proposal.concept.startsWith(prefix) && field) jobs.push({ field, proposal })
      }
    }
  }
  return { jobs, receipts }
}

export async function undoReceipts(document: Document, receipts: Receipt[], isCurrent: () => boolean): Promise<Receipt[]> {
  const restored: Receipt[] = []
  for (const receipt of receipts.toReversed()) {
    const { item, journal, field } = receipt
    if (!journal) {
      if (!field && item.detail === 'Section added') restored.push({
        item: { ...item, outcome: 'manual', detail: 'Remove this added section on the application page' },
      })
      continue
    }
    const { state, after } = journal
    if (!isCurrent() || !currentField(document, journal.field) || !sameState(state.read(), after)) {
      restored.push({ field, item: { ...item, outcome: 'skipped', detail: 'Kept the value you changed after filling' } })
      continue
    }
    try {
      if (await state.restore(isCurrent) && sameState(state.read(), state.before)) {
        restored.push({ field, item: { ...item, outcome: 'restored', detail: 'Previous value restored' } })
        continue
      }
    } catch {
      // A site may remove or replace a field during undo.
    }
    restored.push({ field, item: { ...item, outcome: 'manual', detail: 'Restore this value on the application page' } })
  }
  await settle(document)
  for (const receipt of restored) {
    if (receipt.item.outcome !== 'restored' || !receipt.field) continue
    const journal = receipts.find(original => original.field === receipt.field)?.journal
    if (journal && (!isCurrent() || !currentField(document, journal.field) || !sameState(journal.state.read(), journal.state.before))) {
      receipt.item = { ...receipt.item, outcome: 'manual', detail: 'The page did not restore this value' }
    }
  }
  return restored
}
