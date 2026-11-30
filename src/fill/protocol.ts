import type { RepeatEntry, RepeatSection } from '../drivers/repeat-section'
import type { Concept } from '../matching/concepts'
import type { PlanRow } from '../matching/plan'
import type { Education, Experience, ResumeReference } from '../profile'
import type { FieldMetadata } from '../scanner/field'

export type RepeatMetadata = { kind: RepeatSection['kind']; count: number }
export type RepeatPlan = { sectionIndex: number; kind: RepeatSection['kind']; entries: (RepeatEntry & { work?: Experience; education?: Education })[] }
export type ScanSnapshot = { id: string; url: string; application: boolean; fields: FieldMetadata[]; repeats: RepeatMetadata[] }
export type Preview = {
  id: string; rows: PlanRow[]; repeats: RepeatPlan[]; revision: string | null; resume: ResumeReference | null
}
export type Attachment = { reference: ResumeReference; encoded: string; lastModified: number }

export type Outcome = 'filled' | 'skipped' | 'failed' | 'restored' | 'manual'
export type ReportItem = { label: string; outcome: Outcome; detail: string; concept?: Concept | 'answer-bank'; value?: string | boolean; confidence?: number }
export type FillReport = { host: string; time: number; action: 'apply' | 'undo'; items: ReportItem[] }

export type Reply<T> = { ok: true; value: T } | { ok: false; error: string }
export type Request =
  | { type: 'formpilot:preview'; tabId: number; force: boolean }
  | { type: 'formpilot:prepare'; revision: string | null; resume: ResumeReference | null }
  | { type: 'formpilot:report'; report: Omit<FillReport, 'host' | 'time'> }
  | { type: 'formpilot:learn'; field: FieldMetadata; concept: Concept }

export function request<T>(message: Request): Promise<Reply<T>> {
  return chrome.runtime.sendMessage(message) as Promise<Reply<T>>
}
