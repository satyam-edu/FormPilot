import type { LabelSource } from './field'

export const controlSelector = [
  'input:not([type=hidden i])', 'select', 'textarea',
  '[role=combobox]', '[role=listbox]', '[role=radio]', '[role=checkbox]',
  'button[aria-haspopup=listbox]',
  '[contenteditable=""]', '[contenteditable=true i]', '[contenteditable=plaintext-only i]',
].join(',')

const headingSelector = 'h1,h2,h3,h4,h5,h6,[role=heading]'
const hiddenSelector = '[hidden],[inert],[aria-hidden=true i]'
const ignoredTextSelector = controlSelector + ',[aria-hidden=true i],script,style,svg'

export const readAttribute = (el: Element, name: string) => el.getAttribute(name)?.trim() ?? ''

export function parentOf(el: Element): Element | null {
  if (el.assignedSlot) return el.assignedSlot
  if (el.parentElement) return el.parentElement
  const root = el.getRootNode()
  return 'host' in root ? (root as ShadowRoot).host : null
}

export function rootOf(el: Element): Document | ShadowRoot {
  return el.getRootNode() as Document | ShadowRoot
}

export function references(el: Element, attribute: string): Element[] {
  const root = rootOf(el)
  return readAttribute(el, attribute).split(/\s+/).flatMap(id => {
    const referenced = id && root.getElementById(id)
    return referenced ? [referenced] : []
  })
}

function clean(text: string): string {
  return text.replace(/\s+/g, ' ').trim().replace(/^\*+\s*|\s*\*+$/g, '').trim()
}

export function textOf(el: Element): string {
  function read(node: Node): string {
    if (node.nodeType === 3) return node.textContent ?? ''
    if (node.nodeType !== 1 || (node as Element).matches(ignoredTextSelector)) return ''
    if ((node as Element).localName === 'br') return ' '
    return Array.from(node.childNodes, read).join('')
  }
  return clean(Array.from(el.childNodes, read).join(''))
}

type ResolvedLabel = { label: string; source: LabelSource }

export function ariaLabel(el: Element): ResolvedLabel | undefined {
  const labelled = references(el, 'aria-labelledby').map(textOf).filter(Boolean).join(' ')
  if (labelled) return { label: labelled, source: 'labelledby' }
  const label = clean(readAttribute(el, 'aria-label'))
  if (label) return { label, source: 'aria-label' }
}

export function createLabelReader() {
  const explicitByRoot = new WeakMap<Document | ShadowRoot, Map<string, Element[]>>()

  function explicitLabel(el: Element): ResolvedLabel | undefined {
    if (el.id) {
      const root = rootOf(el)
      let labels = explicitByRoot.get(root)
      if (!labels) {
        labels = new Map()
        for (const label of root.querySelectorAll('label[for]')) {
          const id = label.getAttribute('for')!
          const sameTarget = labels.get(id) ?? []
          sameTarget.push(label)
          labels.set(id, sameTarget)
        }
        explicitByRoot.set(root, labels)
      }
      const label = labels.get(el.id)?.map(textOf).filter(Boolean).join(' ')
      if (label) return { label, source: 'explicit' }
    }
    for (let parent = parentOf(el); parent; parent = parentOf(parent)) {
      if (!parent.matches('label:not([for])')) continue
      const label = textOf(parent)
      if (label) return { label, source: 'wrapping' }
    }
    return ariaLabel(el)
  }

  function labelOf(el: Element): ResolvedLabel {
    const explicit = explicitLabel(el)
    if (explicit) return explicit
    const nearby = precedingText(el)
    if (nearby) return { label: nearby, source: 'nearby' }
    for (const attribute of ['placeholder', 'name', 'id'] as const) {
      const value = clean(readAttribute(el, attribute))
      if (value) return { label: value, source: attribute }
    }
    return { label: '', source: 'none' }
  }

  return { explicitLabel, labelOf }
}

export function precedingText(el: Element): string {
  for (let node: Element | null = el; node && !node.matches('form,fieldset,section,article,main,body,[role=group],[role=radiogroup]'); node = parentOf(node)) {
    for (let sibling = node.previousSibling; sibling; sibling = sibling.previousSibling) {
      if (sibling.nodeType === 3) {
        const label = clean(sibling.textContent ?? '')
        if (label) return label
      }
      if (sibling.nodeType !== 1) continue
      const element = sibling as Element
      if (element.matches(hiddenSelector)) continue
      if (element.matches(controlSelector + ',button,label[for]') || element.querySelector(controlSelector)) return ''
      if (!element.matches(headingSelector + ',label,span,p,div,header,legend,strong,b')) continue
      const label = textOf(element)
      if (label) return label
    }
    const parent = parentOf(node)
    if (parent?.matches('label')) break
  }
  return ''
}

export function legendOf(el: Element): string {
  if (el.localName !== 'fieldset') return ''
  const legend = Array.from(el.children).find(child => child.localName === 'legend')
  return legend ? textOf(legend) : ''
}

interface Heading {
  label: string
  level: number
}

function headingOf(el: Element): Heading | undefined {
  if (el.matches(hiddenSelector)) return
  let heading = el
  if (!heading.matches(headingSelector)) {
    // A wrapper around a heading is common. A preceding field block belongs to its own section.
    const next = el.querySelector(':scope > :is(' + headingSelector + ')')
    if (!next || next.matches(hiddenSelector) || el.querySelector(controlSelector)) return
    heading = next
  }
  const label = textOf(heading)
  const rawLevel = Number(heading.getAttribute('aria-level') || /^h([1-6])$/.exec(heading.localName)?.[1] || 2)
  const level = rawLevel >= 1 && rawLevel <= 6 ? rawLevel : 2
  if (label) return { label, level }
}

export function createSectionReader() {
  const headingsByParent = new WeakMap<ParentNode, Map<Element, Heading[]>>()

  function precedingHeadings(node: Element): Heading[] {
    const parent = node.parentNode
    if (!parent) return []
    let bySibling = headingsByParent.get(parent)
    if (!bySibling) {
      bySibling = new Map()
      let path: Heading[] = []
      for (const child of parent.children) {
        bySibling.set(child, path)
        const heading = headingOf(child)
        if (heading) path = [...path.filter(item => item.level < heading.level), heading]
      }
      headingsByParent.set(parent, bySibling)
    }
    return bySibling.get(node) ?? []
  }

  return function sectionOf(el: Element): { sectionPath: string[]; repeatIndex?: number } {
    const innerToOuter: string[] = []
    let headingLevel = Infinity
    for (let node: Element | null = el; node; node = parentOf(node)) {
      if (node.matches('body,html,main')) break
      const named = legendOf(node) || (node.matches('section,article,[role=group]') ? ariaLabel(node)?.label : '')
      if (named) {
        innerToOuter.push(named)
        headingLevel = Infinity
      }
      const headings = precedingHeadings(node)
      for (let index = headings.length - 1; index >= 0; index--) {
        const heading = headings[index]!
        if (heading.level >= headingLevel) continue
        innerToOuter.push(heading.label)
        headingLevel = heading.level
      }
    }
    const sectionPath = innerToOuter.reverse().filter((label, index, all) => !index || label !== all[index - 1])
    const numbered = sectionPath.findLast(name => /\s+#?\d+$/.test(name))?.match(/\s+#?(\d+)$/)
    const number = Number(numbered?.[1])
    return { sectionPath, repeatIndex: number > 0 && Number.isSafeInteger(number) ? number - 1 : undefined }
  }
}

export function visible(el: Element): boolean {
  if (el.matches(hiddenSelector)) return false
  if (typeof el.checkVisibility === 'function' &&
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false
  for (let node: Element | null = el; node; node = parentOf(node)) {
    if (node.matches(hiddenSelector)) return false
    if (node.matches('details:not([open])') && node !== el) {
      const summary = Array.from(node.children).find(child => child.localName === 'summary')
      if (!summary?.contains(el)) return false
    }
    if (typeof el.checkVisibility === 'function') continue
    // The fallback also permits DOM-only fixture tests where layout APIs are absent.
    const style = node.ownerDocument.defaultView?.getComputedStyle(node)
    if (style?.display === 'none' || style?.opacity === '0' || style?.contentVisibility === 'hidden') return false
    if (node === el && (style?.visibility === 'hidden' || style?.visibility === 'collapse')) return false
  }
  return true
}

export function disabled(el: Element): boolean {
  if (el.matches(':disabled,[disabled]')) return true
  for (let node: Element | null = el; node; node = parentOf(node)) {
    if (node.matches('[aria-disabled=true i]')) return true
    if (node.matches('fieldset[disabled]')) {
      const legend = Array.from(node.children).find(child => child.localName === 'legend')
      if (!legend?.contains(el)) return true
    }
  }
  return false
}

function childrenOf(el: Element): Element[] {
  if (el.localName === 'slot') {
    const assigned = (el as HTMLSlotElement).assignedElements()
    if (assigned.length || (el as HTMLSlotElement).assignedNodes().length) return assigned
  }
  return Array.from((el.shadowRoot ?? el).children)
}

export function* controls(document: Document): Generator<Element> {
  const pending: Element[] = document.body ? [document.body] : []
  while (pending.length) {
    const el = pending.pop()!
    if (el.matches(hiddenSelector)) continue
    if (el.localName === 'iframe') {
      if (visible(el)) {
        const frame = (el as HTMLIFrameElement).contentDocument
        if (frame?.body) pending.push(frame.body)
      }
      continue
    }
    if (el.matches(controlSelector) && visible(el) && !disabled(el) &&
        !el.matches('[readonly],[aria-readonly=true i]')) yield el
    const children = childrenOf(el)
    for (let i = children.length - 1; i >= 0; i--) pending.push(children[i]!)
  }
}
