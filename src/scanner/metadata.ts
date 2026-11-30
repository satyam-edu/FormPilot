import { parentOf } from './dom'
import type { Field, FieldMetadata } from './field'
import { scanFields } from './scan'

function formScope(el: Element): Element | Document {
  if (el.matches('input,select,textarea,button')) {
    const form = (el as HTMLInputElement).form
    if (form) return form
  }
  for (let parent = parentOf(el); parent; parent = parentOf(parent)) {
    if (parent.matches('form,[role=form]')) return parent
  }
  return el.ownerDocument
}

export function scanMetadata(document: Document): FieldMetadata[] {
  return describeFields(scanFields(document))
}

export function describeFields(fields: Field[]): FieldMetadata[] {
  const scopes = new Map<Element | Document, number>()
  return fields.map(({ el, options, ...field }) => {
    const scope = formScope(el)
    if (!scopes.has(scope)) scopes.set(scope, scopes.size + 1)
    return {
      ...field,
      scopeId: scopes.get(scope)!,
      options: options.map(({ el: _element, ...option }) => option),
    }
  })
}
