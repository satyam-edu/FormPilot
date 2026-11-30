import type { Proposal } from '../drivers/approval'
import { findWorkdayRepeatSections } from '../drivers/repeat-section'
import { fieldPolicy, matchConcept, normalize } from '../matching/concepts'
import type { Concept } from '../matching/concepts'
import type { Field, FieldMetadata } from '../scanner/field'
import { describeFields } from '../scanner/metadata'
import { scanFields } from '../scanner/scan'
import { addApprovedEntries, applyJobs, decodeAttachment, undoReceipts } from './apply'
import type { FillJob, Receipt } from './apply'
import { mountOverlay } from './overlay'
import { request } from './protocol'
import type { Attachment, Preview, RepeatPlan, ScanSnapshot } from './protocol'

function pageStep(document: Document): string {
  const focusedStep = document.querySelector('[aria-current=step]')
  const heading = document.querySelector('main h1,main h2,h1')
  return normalize(focusedStep?.textContent || heading?.textContent || '')
}

function applicationDetected(document: Document, fields: Field[]): boolean {
  const url = new URL(document.URL)
  const applicationPath = /(?:^|\/)(?:apply|application|applications|job-application)(?:\/|$)/i.test(url.pathname)
  if (applicationPath && /(?:^|\.)myworkdayjobs\.com$/i.test(url.hostname)) return true
  const labeledApplication = Array.from(document.querySelectorAll('form[aria-label],[role=form][aria-label],h1,h2,h3')).some(el => {
    const label = normalize(el.getAttribute('aria-label') || el.textContent || '')
    return /\b(?:job application|employment application|application for employment)\b/.test(label)
  })
  return labeledApplication || applicationPath && fields.some(field => {
    const concept = matchConcept(field)?.concept
    return concept === 'documents.resume' || concept?.startsWith('exp.') || concept?.startsWith('edu.')
  })
}

const skipText = {
  blocked: 'Requires manual entry', 'no-match': 'No safe match', 'missing-value': 'No usable saved value', 'existing-value': 'Already filled',
  'ambiguous-entry': 'Could not identify the correct entry', 'wrong-format': 'Saved value does not fit', 'no-option': 'No safe option',
  'already-set': 'Already matches your profile',
}

export function createController(document: Document) {
  let overlay: ReturnType<typeof mountOverlay> | undefined
  let pending: { snapshot: ScanSnapshot; fields: Field[]; repeats: ReturnType<typeof findWorkdayRepeatSections>; step: string } | undefined
  let last: { url: string; step: string; receipts: Receipt[] } | undefined
  let busy = false
  let decorations: (() => void)[] = []

  function clearOutlines() {
    for (const cleanup of decorations) cleanup()
    decorations = []
  }

  function close() {
    if (busy) return
    overlay?.remove()
    overlay = undefined
    clearOutlines()
  }

  const getOverlay = () => overlay ??= mountOverlay(document, close)
  const stillHere = (url: string, step: string) => document.URL === url && pageStep(document) === step
  const canUndo = () => !!last && stillHere(last.url, last.step)
    && last.receipts.some(receipt => receipt.journal || receipt.item.detail === 'Section added')

  function scan(): ScanSnapshot {
    if (busy) throw new Error('FormPilot is filling this step.')
    close()
    const fields = scanFields(document)
    const repeats = findWorkdayRepeatSections(document)
    const snapshot: ScanSnapshot = {
      id: Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join(''),
      url: document.URL, application: applicationDetected(document, fields), fields: describeFields(fields),
      repeats: repeats.map(section => ({ kind: section.kind, count: section.blocks.length })),
    }
    pending = { snapshot, fields, repeats, step: pageStep(document) }
    if (last && !stillHere(last.url, last.step)) last = undefined
    return snapshot
  }

  function outline(receipts: Receipt[]) {
    clearOutlines()
    for (const { field, item } of receipts) {
      const el = field?.el as HTMLElement | undefined
      if (!field || fieldPolicy(field) === 'blocked' || !el?.style || !el.isConnected) continue
      const original = el.style.getPropertyValue('outline')
      const priority = el.style.getPropertyPriority('outline')
      const color = item.outcome === 'filled' ? (item.confidence ?? 1) >= 0.9 ? '#198154' : '#a65d00'
        : item.outcome === 'failed' ? '#b23c4c' : '#846750'
      el.style.setProperty('outline', '2px solid ' + color, 'important')
      const applied = el.style.getPropertyValue('outline')
      decorations.push(() => {
        if (el.style.getPropertyValue('outline') !== applied || el.style.getPropertyPriority('outline') !== 'important') return
        if (original) el.style.setProperty('outline', original, priority)
        else el.style.removeProperty('outline')
      })
    }
  }

  async function record(action: 'apply' | 'undo', receipts: Receipt[]) {
    try {
      const result = await request<null>({ type: 'formpilot:report', report: { action, items: receipts.map(row => row.item) } })
      return result?.ok ? '' : 'This result could not be saved to local history.'
    } catch {
      return 'This result could not be saved to local history.'
    }
  }

  async function remember(field: FieldMetadata, concept: Concept) {
    try {
      const result = await request<null>({ type: 'formpilot:learn', field, concept })
      return result?.ok === true
    } catch {
      return false
    }
  }

  async function undo() {
    if (busy || !last || !canUndo()) return
    busy = true
    const { url, step, receipts } = last
    last = undefined
    getOverlay().progress('Restoring previous values…')
    clearOutlines()
    try {
      const restored = await undoReceipts(document, receipts, () => stillHere(url, step))
      const note = await record('undo', restored)
      getOverlay().report(restored, undefined, remember, note)
    } finally {
      busy = false
    }
  }

  function present(data: Preview): boolean {
    const context = pending
    if (busy || !context || data.id !== context.snapshot.id || !stillHere(context.snapshot.url, context.step)) return false
    const { snapshot, fields, repeats, step } = context
    const isCurrent = () => stillHere(snapshot.url, step)
    getOverlay().preview(data, snapshot.fields, (choices, approvedRepeats) => {
      if (busy) return
      busy = true
      void apply(choices, approvedRepeats)
    }, canUndo() ? () => { void undo() } : undefined)
    return true

    async function apply(choices: Proposal[], approvedRepeats: RepeatPlan[]) {
      const panel = getOverlay()
      panel.progress('Applying approved suggestions…')
      try {
        if (!isCurrent()) {
          panel.message('The application changed. Open FormPilot and scan this step again.')
          return
        }
        const wantsAttachment = choices.some(choice => choice.concept === 'documents.resume')
        const prepared = await request<Attachment | null>({
          type: 'formpilot:prepare', revision: data.revision, resume: wantsAttachment ? data.resume : null,
        })
        if (!prepared?.ok || !isCurrent()) {
          panel.message(prepared?.ok === false ? prepared.error : 'The application changed. Scan this step again.')
          return
        }
        const attachment = decodeAttachment(prepared.value)
        const fieldsById = new Map(fields.map(field => [field.id, field]))
        const jobs: FillJob[] = choices.flatMap(proposal => {
          const field = fieldsById.get(proposal.id)
          return field ? [{ field, proposal }] : []
        })
        // Existing fields are applied before Add Another can change their DOM or section paths.
        const original = await applyJobs(document, jobs, attachment, isCurrent)
        const added = await addApprovedEntries(document, repeats, approvedRepeats, isCurrent)
        const newFields = added.jobs.length ? await applyJobs(document, added.jobs, attachment, isCurrent) : []
        const included = new Set(choices.map(row => row.id))
        const skipped: Receipt[] = data.rows.flatMap(row => included.has(row.id) ? [] : [{
          field: fieldsById.get(row.id), item: { label: row.label, outcome: 'skipped',
            detail: row.status === 'skipped' ? skipText[row.reason] : 'Skipped in the preview' },
        }])
        const receipts = [...original, ...added.receipts, ...newFields, ...skipped]
        if (receipts.some(receipt => receipt.journal || receipt.item.detail === 'Section added')) {
          last = { url: snapshot.url, step, receipts }
        }
        if (isCurrent()) outline(receipts)
        const note = await record('apply', receipts)
        panel.report(receipts, canUndo() ? () => { void undo() } : undefined, remember, note)
      } catch {
        panel.message('FormPilot could not finish. Check the application before scanning again.')
      } finally {
        busy = false
      }
    }
  }

  chrome.runtime.onMessage.addListener((message: { type?: string; preview?: Preview }, sender, reply) => {
    if (sender.id !== chrome.runtime.id || sender.tab || message?.type !== 'formpilot:present' || !message.preview) return
    reply(present(message.preview))
  })
  return { scan }
}
