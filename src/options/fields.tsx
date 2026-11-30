import type { ComponentChildren } from 'preact'
import { useRef } from 'preact/hooks'

type TextKey<T> = { [K in keyof T]-?: T[K] extends string ? K : never }[keyof T] & string

interface TextField<T> {
  key: TextKey<T>
  label: string
  type?: 'email' | 'tel'
  placeholder?: string
  multiline?: boolean
  wide?: boolean
}

export function TextFields<T extends object>({ fields, value, onChange }: {
  fields: readonly TextField<T>[]
  value: T
  onChange: (value: T) => void
}) {
  return <div class="field-grid">
    {fields.map(({ key, label, type, placeholder, multiline, wide }) =>
      <label key={key} class={multiline || wide ? 'field wide' : 'field'}>
        <span>{label}</span>
        {multiline
          ? <textarea rows={3} value={String(value[key])} placeholder={placeholder}
              onInput={event => onChange({ ...value, [key]: event.currentTarget.value })} />
          : <input type={type ?? 'text'} list={undefined} value={String(value[key])} placeholder={placeholder}
              onInput={event => onChange({ ...value, [key]: event.currentTarget.value })} />}
      </label>
    )}
  </div>
}

export function ListField({ label, value, onChange }: {
  label: string
  value: string[]
  onChange: (value: string[]) => void
}) {
  return <label class="field wide">
    <span>{label} <span class="note">One per line</span></span>
    <textarea rows={3} value={value.join('\n')}
      onInput={event => onChange(event.currentTarget.value.split('\n'))} />
  </label>
}

export function Section({ id, title, description, children }: {
  id: string
  title: string
  description?: string
  children: ComponentChildren
}) {
  return <section id={id} class="section" aria-labelledby={id + '-heading'}>
    <div class="section-heading">
      <h2 id={id + '-heading'}>{title}</h2>
      {description && <p>{description}</p>}
    </div>
    <div class="section-content">{children}</div>
  </section>
}

export function RepeatEditor<T>({ name, items, onChange, create, children, reorder = false }: {
  name: string
  items: T[]
  onChange: (items: T[]) => void
  create: () => T
  children: (item: T, update: (value: T) => void) => ComponentChildren
  reorder?: boolean
}) {
  const dragged = useRef<number | null>(null)

  function move(index: number, to: number) {
    const moved = items.slice()
    const [entry] = moved.splice(index, 1)
    moved.splice(to, 0, entry!)
    onChange(moved)
  }

  return <div class="repeat">
    {items.map((item, index) => {
      const caption = name + ' ' + (index + 1)
      return <fieldset class="entry" key={index}
        onDragOver={event => {
          if (dragged.current === null) return
          event.preventDefault()
          if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
        }}
        onDrop={event => {
          const from = dragged.current
          if (from === null) return
          event.preventDefault()
          dragged.current = null
          if (from !== index) move(from, index)
        }}>
        <legend>{caption}</legend>
        {children(item, value => onChange(items.map((current, i) => i === index ? value : current)))}
        <div class="entry-actions">
          {reorder && items.length > 1 && <>
            <span class="drag-handle" draggable aria-hidden="true" title="Drag to reorder"
              onDragStart={event => {
                if (!event.dataTransfer) return
                dragged.current = index
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('application/x-formpilot-entry', name)
              }}
              onDragEnd={() => { dragged.current = null }}>⠿</span>
            <button type="button" class="text-button" disabled={index === 0}
              aria-label={'Move ' + caption + ' up'} onClick={() => move(index, index - 1)}>Move up</button>
            <button type="button" class="text-button" disabled={index === items.length - 1}
              aria-label={'Move ' + caption + ' down'} onClick={() => move(index, index + 1)}>Move down</button>
          </>}
          <button type="button" class="text-button remove" aria-label={'Remove ' + caption}
            onClick={() => onChange(items.filter((_, i) => i !== index))}>Remove</button>
        </div>
      </fieldset>
    })}
    <button type="button" class="secondary" onClick={() => onChange([...items, create()])}>Add {name}</button>
  </div>
}
