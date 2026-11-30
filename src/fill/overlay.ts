import { correctionOptions, fieldPolicy } from '../matching/concepts'
import type { Concept } from '../matching/concepts'
import type { FieldMetadata } from '../scanner/field'
import { describeFields } from '../scanner/metadata'
import type { Proposal } from '../drivers/approval'
import type { Receipt } from './apply'
import type { Preview, RepeatPlan } from './protocol'
import css from './overlay.css?inline'

const skipReason = {
  blocked: 'Requires manual entry', 'no-match': 'No safe match', 'missing-value': 'No usable saved value',
  'existing-value': 'Already filled', 'ambiguous-entry': 'Could not identify the correct entry',
  'wrong-format': 'Saved value does not fit', 'no-option': 'No safe option', 'already-set': 'Already matches your profile',
}

export function mountOverlay(document: Document, close: () => void) {
  const host = document.createElement('formpilot-panel')
  const root = host.attachShadow({ mode: 'closed' })
  const stylesheet = new CSSStyleSheet()
  stylesheet.replaceSync(css)
  root.adoptedStyleSheets = [stylesheet]
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) => {
    const el = document.createElement(tag)
    if (text) el.textContent = text
    return el
  }
  const dialog = make('dialog')
  dialog.setAttribute('aria-labelledby', 'formpilot-title')
  root.append(dialog)
  document.documentElement.append(host)
  for (const event of ['click', 'input', 'change', 'keydown', 'keyup', 'beforeinput', 'submit']) {
    root.addEventListener(event, e => e.stopPropagation())
  }
  dialog.addEventListener('cancel', event => { event.preventDefault(); close() })
  const button = (text: string, run: () => void, primary = false) => {
    const el = make('button', text)
    el.type = 'button'
    if (primary) el.className = 'primary'
    el.addEventListener('click', event => {
      if (event.isTrusted && host.isConnected && dialog.open) run()
    })
    return el
  }

  function render(title: string, subtitle: string, body: HTMLElement, actions: HTMLElement[], modal = true, closable = true) {
    if (dialog.open) dialog.close()
    const header = make('header')
    const description = make('div')
    const heading = make('h1', title)
    heading.id = 'formpilot-title'
    description.append(heading, make('small', subtitle))
    header.append(description)
    if (closable) header.append(button('Close', close))
    const footer = make('footer')
    footer.append(...actions)
    dialog.replaceChildren(header, body, ...(actions.length ? [footer] : []))
    if (modal) dialog.showModal()
    else dialog.show()
  }

  function preview(
    data: Preview, fields: FieldMetadata[], apply: (choices: Proposal[], repeats: RepeatPlan[]) => void, undo?: () => void,
  ) {
    const body = make('main')
    const proposals: (() => Proposal | undefined)[] = []
    const repeatChoices: { plan: RepeatPlan; choices: HTMLInputElement[] }[] = []
    const list = make('ol')
    const check = (label: string) => {
      const input = make('input')
      input.type = 'checkbox'
      input.checked = true
      input.setAttribute('aria-label', label)
      return input
    }
    for (const row of data.rows) {
      const item = make('li')
      const label = row.label || 'Unlabeled field'
      const name = make('strong', label)
      if (row.status === 'skipped') item.append(name)
      if (row.status === 'proposed') {
        const toggle = check('Include ' + label)
        const caption = make('label')
        caption.append(toggle, name)
        item.append(caption)
        const field = fields.find(field => field.id === row.id)
        const canEdit = field && fieldPolicy(field) === 'normal' && typeof row.value === 'string'
        const options = canEdit && row.optionValue !== undefined ? field.options.filter(option => !option.disabled && !option.placeholder) : []
        const choice = options.length ? make('select') : undefined
        const editable = canEdit
          && field.kind !== 'file' && field.kind !== 'radio-group' && field.kind !== 'select'
          && (row.optionValue === undefined || row.awaitsOption)
        const value = typeof row.value === 'boolean' ? row.value ? 'Checked' : 'Unchecked' : row.value
        const edit = editable ? make(field.kind === 'textarea' ? 'textarea' : 'input') : undefined
        if (choice) {
          choice.setAttribute('aria-label', 'Value for ' + label)
          for (const [index, option] of options.entries()) {
            const item = make('option', option.label)
            item.value = String(index)
            choice.append(item)
            if (option.value === row.optionValue && option.label === row.value) choice.value = item.value
          }
          item.append(choice)
        } else if (edit) {
          edit.value = value
          edit.setAttribute('aria-label', 'Value for ' + label)
          edit.autocomplete = 'off'
          item.append(edit)
        } else {
          const display = make('p', value)
          display.className = 'value'
          item.append(display)
        }
        proposals.push(() => {
          if (!toggle.checked) return
          if (choice) {
            const option = options[choice.selectedIndex]
            return option && { ...row, value: option.label, optionValue: option.value }
          }
          if (!edit) return row
          if (!edit.value.trim()) return
          return { ...row, value: edit.value.trim() }
        })
      }
      item.append(make('small', row.sectionPath.join(' › ')))
      item.append(make('small', row.status === 'skipped' ? skipReason[row.reason]
        : row.awaitsOption ? 'Find option when choices open' : Math.round(row.confidence * 100) + '% match'))
      list.append(item)
    }
    body.append(list)
    for (const plan of data.repeats) {
      body.append(make('h2', plan.kind === 'experience' ? 'Add work experience' : 'Add education'))
      const entries = make('ol')
      const choices = plan.entries.map(entry => {
        const item = make('li')
        const caption = make('label')
        const toggle = check('Add ' + entry.label)
        caption.append(toggle, make('strong', entry.label))
        item.append(caption)
        const record = entry.work ?? entry.education
        if (record) {
          for (const [key, value] of Object.entries(record)) {
            const display = Array.isArray(value) ? value.join('\n') : value === true ? 'Yes' : value
            if (typeof display === 'string' && display.trim()) {
              const name = key.replace(/^./, first => first.toUpperCase())
              item.append(make('small', name + ' · ' + display))
            }
          }
        }
        entries.append(item)
        return toggle
      })
      repeatChoices.push({ plan, choices })
      body.append(entries)
    }
    const selected = () => ({
      rows: proposals.map(choose => choose()).filter((row): row is Proposal => !!row),
      repeats: repeatChoices.map(({ plan, choices }) => ({ ...plan, entries: plan.entries.filter((_, index) => choices[index]?.checked) }))
        .filter(plan => plan.entries.length),
    })
    const submit = button('Apply', () => {
      const choice = selected()
      if (choice.rows.length || choice.repeats.length) apply(choice.rows, choice.repeats)
    }, true)
    const update = () => {
      const choice = selected()
      submit.disabled = !choice.rows.length && !choice.repeats.length
    }
    body.addEventListener('input', update)
    body.addEventListener('change', update)
    update()
    render('Review FormPilot suggestions', 'Review the values and uncheck anything you want to skip.', body,
      [...(undo ? [button('Undo last fill', undo)] : []), button('Cancel', close), submit])
  }

  function report(
    receipts: Receipt[], undo: (() => void) | undefined,
    remember: (field: FieldMetadata, concept: Concept) => Promise<boolean>,
    note = '',
  ) {
    const body = make('main')
    const list = make('ol')
    const counts = new Map<string, number>()
    for (const receipt of receipts) {
      const { item } = receipt
      counts.set(item.outcome, (counts.get(item.outcome) ?? 0) + 1)
      const row = make('li')
      row.append(make('strong', item.label || 'Unlabeled field'))
      const detail = make('small', item.detail)
      detail.className = item.outcome
      row.append(detail)
      const field = receipt.field ? describeFields([receipt.field])[0] : undefined
      const options = field ? correctionOptions(field) : []
      if (field && options.length && item.outcome !== 'restored' && item.outcome !== 'manual') {
        const controls = make('div')
        controls.className = 'fix'
        const select = make('select')
        select.setAttribute('aria-label', 'Correct meaning of ' + (item.label || 'field'))
        const placeholder = make('option', 'Choose field meaning')
        placeholder.value = ''
        select.append(placeholder)
        for (const option of options) {
          const choice = make('option', option.label)
          choice.value = option.concept
          select.append(choice)
        }
        if (options.some(option => option.concept === item.concept)) select.value = item.concept!
        const feedback = make('small')
        feedback.setAttribute('role', 'status')
        const save = button('Remember this', () => {
          if (!select.value) return
          save.disabled = true
          void remember(field, select.value as Concept).then(saved => {
            feedback.textContent = saved ? 'Saved for this site.' : 'Could not save this mapping.'
            save.disabled = saved
          })
        })
        controls.hidden = true
        const fix = button('Fix', () => { controls.hidden = false; select.focus() })
        controls.append(select, save, feedback)
        row.append(controls, fix)
      }
      list.append(row)
    }
    body.append(list)
    if (note) body.append(make('p', note))
    const summary = [...counts].map(([outcome, count]) => count + ' ' + (outcome === 'manual' ? 'need manual review' : outcome)).join(' · ')
    render('FormPilot results', summary || 'No changes recorded.', body, undo ? [button('Undo', undo, true)] : [], false)
  }

  return {
    preview, report,
    progress(text: string) { render('FormPilot', text, make('main'), [], false, false) },
    message(text: string) { render('FormPilot', text, make('main'), [], false) },
    remove() { host.remove() },
  }
}
