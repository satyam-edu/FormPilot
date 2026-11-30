export type FieldKind =
  | 'text' | 'textarea' | 'email' | 'tel' | 'number' | 'date' | 'month-year'
  | 'select' | 'combobox' | 'listbox' | 'radio-group' | 'checkbox' | 'contenteditable' | 'file'

export interface FieldOption {
  el: Element
  label: string
  value: string
  disabled: boolean
  selected: boolean
  placeholder: boolean
}

export interface FieldConstraints {
  min?: string
  max?: string
  step?: string
  minLength?: number
  maxLength?: number
  pattern?: string
  accept?: string
  multiple: boolean
}

export type LabelSource = 'explicit' | 'wrapping' | 'labelledby' | 'aria-label' | 'nearby' | 'placeholder' | 'name' | 'id' | 'none'

export interface Field {
  id: string
  el: Element
  kind: FieldKind
  label: string
  sectionPath: string[]
  repeatIndex?: number
  options: FieldOption[]
  required: boolean
  constraints: FieldConstraints
  currentValue: string | boolean | string[]
  hints: {
    labelSource: LabelSource
    name: string
    domId: string
    autocomplete: string
    placeholder: string
    inputType: string
  }
}

export type FieldOptionMetadata = Omit<FieldOption, 'el'>
export type FieldMetadata = Omit<Field, 'el' | 'options'> & {
  scopeId: number
  options: FieldOptionMetadata[]
}
