import { normalize } from '../matching/concepts'
import type { Profile } from '../profile'
import { ariaLabel, disabled, legendOf, rootOf, textOf, visible } from '../scanner/dom'
import type { BrowserWindow } from './approval'
import { waitFor } from './wait'

type RepeatKind = 'experience' | 'education'
const sectionSelector = 'section,[role=region],[data-automation-id="workExperienceSection"],[data-automation-id="educationSection"]'
const blockSelector = 'fieldset,[role=group],[data-automation-id^="workExperience-"],[data-automation-id^="education-"]'
const heading = 'h1,h2,h3,h4,h5,h6,[role=heading]'

export interface RepeatSection {
  element: Element
  kind: RepeatKind
  blocks: Element[]
  addButton: HTMLButtonElement
}

export interface RepeatEntry {
  profileIndex: number
  label: string
}

export interface AddedEntry {
  element: Element
  profileIndex: number
}

function title(el: Element): string {
  const header = el.querySelector(':scope > :is(' + heading + '),:scope > header > :is(' + heading + ')')
  return normalize(ariaLabel(el)?.label || legendOf(el) || (header ? textOf(header) : ''))
}

function inspectSection(element: Element): RepeatSection | undefined {
  const name = title(element)
  const kind: RepeatKind | undefined = /^(?:work experience|employment history)$/.test(name) ? 'experience'
    : name === 'education' ? 'education' : undefined
  if (!kind || !element.isConnected || !visible(element)) return
  const pattern = kind === 'experience' ? /^(?:work experience|employment history) (\d+)$/ : /^education (\d+)$/
  const indexed = Array.from(element.querySelectorAll(blockSelector)).flatMap(block => {
    const explicit = pattern.exec(title(block))
    const marker = block.getAttribute('data-automation-id') ?? ''
    const markerIndex = (kind === 'experience' ? /^workExperience-(\d+)$/ : /^education-(\d+)$/).exec(marker)
    const index = explicit?.[1] ?? markerIndex?.[1]
    return index ? [{ element: block, index: Number(index) }] : []
  })
  if (indexed.some((entry, position) => entry.index !== position + 1 || !visible(entry.element))) return
  if (!indexed.length && element.querySelector('input:not([type=hidden]),select,textarea,[role=combobox]')) return
  const blocks = indexed.map(entry => entry.element)
  const buttons = Array.from(element.querySelectorAll('button[type=button]')).filter(button => {
    const names = [ariaLabel(button)?.label ?? '', textOf(button)].map(normalize).filter(Boolean)
    return names.length && names.every(name => name === 'add another' || name === (kind === 'experience' ? 'add experience' : 'add education'))
      && !blocks.some(block => block.contains(button)) && visible(button) && !disabled(button)
  })
  if (buttons.length !== 1) return
  return { element, kind, blocks, addButton: buttons[0] as HTMLButtonElement }
}

export function findWorkdayRepeatSections(root: ParentNode): RepeatSection[] {
  return Array.from(root.querySelectorAll(sectionSelector), inspectSection)
    .filter((section): section is RepeatSection => section !== undefined)
    .filter((section, index, all) => all.findIndex(other => other.addButton === section.addButton) === index)
}

export function planRepeatEntries(section: Pick<RepeatSection, 'kind' | 'blocks'>, profile: Profile): RepeatEntry[] {
  const offset = section.blocks.length
  if (section.kind === 'experience') {
    return profile.experience.slice(offset).map((entry, index) => ({
      profileIndex: offset + index, label: [entry.title.trim(), entry.company.trim()].filter(Boolean).join(' · ')
        || 'Work experience ' + (offset + index + 1),
    }))
  }
  return profile.education.slice(offset).map((entry, index) => ({
    profileIndex: offset + index, label: [entry.school.trim(), entry.degree.trim()].filter(Boolean).join(' · ')
      || 'Education ' + (offset + index + 1),
  }))
}

export type RepeatApproval = { approved: false } | { approved: true; entries: readonly RepeatEntry[] }
export type RepeatResult =
  | { status: 'applied'; added: AddedEntry[] }
  | { status: 'skipped' | 'rejected'; reason: 'approval-required' | 'stale' | 'invalid' | 'section-not-added'; added: AddedEntry[] }

function samePrefix(before: Element[], after: Element[]): boolean {
  return before.every((block, index) => after[index] === block)
}

export async function applyWorkdayRepeats(preview: RepeatSection, approval: RepeatApproval, isCurrent = () => true): Promise<RepeatResult> {
  if (!approval.approved) return { status: 'skipped', reason: 'approval-required', added: [] }
  const { entries } = approval
  if (entries.some((entry, index) => !entry.label.trim() || !Number.isSafeInteger(entry.profileIndex)
    || entry.profileIndex < preview.blocks.length || (index > 0 && entry.profileIndex <= entries[index - 1]!.profileIndex))) {
    return { status: 'skipped', reason: 'invalid', added: [] }
  }
  const view = preview.element.ownerDocument.defaultView as BrowserWindow | null
  if (!view || !preview.element.isConnected) return { status: 'skipped', reason: 'stale', added: [] }
  const added: AddedEntry[] = []
  let expected = [...preview.blocks]
  let button = preview.addButton
  for (const entry of entries) {
    const current = inspectSection(preview.element)
    if (!isCurrent() || !current || current.kind !== preview.kind || current.addButton !== button
      || current.blocks.length !== expected.length || !samePrefix(expected, current.blocks)
      || !(button instanceof view.HTMLButtonElement) || button.type !== 'button') {
      return { status: 'skipped', reason: 'stale', added }
    }
    view.HTMLElement.prototype.click.call(button)
    const next = await waitFor(view, rootOf(preview.element), () => {
      const live = inspectSection(preview.element)
      return live?.kind === preview.kind && live.blocks.length > expected.length ? live : undefined
    }, 1200)
    if (!next || next.blocks.length !== expected.length + 1 || !samePrefix(expected, next.blocks)) {
      return { status: 'rejected', reason: 'section-not-added', added }
    }
    added.push({ element: next.blocks.at(-1)!, profileIndex: entry.profileIndex })
    expected = next.blocks
    button = next.addButton
  }
  return { status: 'applied', added }
}
