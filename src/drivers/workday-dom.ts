import { visible } from '../scanner/dom'

const monthSelector = 'input[data-automation-id="dateSectionMonth-input"]'
const yearSelector = 'input[data-automation-id="dateSectionYear-input"]'
const widgetSelector = '[data-automation-id="multiSelectContainer"],[data-automation-id="multiSelect"]'
export const monthYearInputTypes = new Set(['text', 'tel', 'number'])

export function workdayWidgetFor(element: Element): Element {
  return element.closest(widgetSelector) ?? element
}

export function isWorkdayChipWidget(element: Element): boolean {
  return element.matches(widgetSelector)
}

export function workdayChipsFor(widget: Element): string[] {
  return [...widget.querySelectorAll('[data-automation-id="selectedItem"]')].filter(visible).map(chip => {
    const label = chip.querySelector('[data-automation-id="selectedItemLabel"]')
    return (label?.textContent || chip.getAttribute('data-value') || chip.textContent || '').trim()
  }).filter(Boolean)
}

export interface SplitDate {
  root: Element
  month: HTMLInputElement
  year: HTMLInputElement
}

export function splitDateFor(input: Element): SplitDate | undefined {
  if (!input.matches(monthSelector + ',' + yearSelector)) return
  for (let root = input.parentElement; root && !root.matches('form,body,fieldset'); root = root.parentElement) {
    const months = root.querySelectorAll<HTMLInputElement>(monthSelector)
    const years = root.querySelectorAll<HTMLInputElement>(yearSelector)
    if (months.length > 1 || years.length > 1) return
    const month = months[0]
    const year = years[0]
    if (month && year) {
      if (monthYearInputTypes.has(month.type) && monthYearInputTypes.has(year.type)) return { root, month, year }
      return
    }
  }
}

export function splitDateValue({ month, year }: SplitDate): string {
  if (!month.value && !year.value) return ''
  return (month.value && month.value.padStart(2, '0')) + '/' + year.value
}
