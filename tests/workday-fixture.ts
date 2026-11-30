export function installWorkdayFixture(document: Document) {
  const calls = { degree: 0, source: 0, decoy: 0, consent: 0, addExperience: 0, addEducation: 0, actions: 0, keys: [] as string[] }
  const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
  const afterRender = (run: () => void) => document.defaultView!.setTimeout(run, 5)

  function option(panel: HTMLElement, label: string, value: string, select: () => void) {
    const option = document.createElement('div')
    option.role = 'option'
    option.dataset.value = value
    option.textContent = label
    option.addEventListener('click', select)
    panel.append(option)
  }

  byId('degree').addEventListener('click', () => {
    calls.degree++
    const trigger = byId('degree')
    const panel = byId('degree-menu')
    trigger.setAttribute('aria-expanded', 'true')
    panel.hidden = false
    afterRender(() => {
      panel.replaceChildren()
      for (const [label, value] of [['Bachelor of Science', 'bs'], ['Bachelor of Technology', 'btech']] as const) {
        option(panel, label, value, () => {
          trigger.textContent = label
          trigger.setAttribute('aria-expanded', 'false')
          panel.hidden = true
        })
      }
    })
  })

  byId('source').addEventListener('click', () => {
    calls.source++
    byId('source').setAttribute('aria-expanded', 'true')
    byId('source-menu').hidden = false
  })
  const sourceInput = byId<HTMLInputElement>('source-search')
  sourceInput.addEventListener('keydown', event => {
    if (event.key === 'Backspace' && !sourceInput.value) byId('chips').lastElementChild?.remove()
  })
  sourceInput.addEventListener('input', () => {
    const query = sourceInput.value
    const menu = byId('source-menu')
    menu.setAttribute('aria-busy', 'true')
    afterRender(() => {
      const panel = byId('source-options')
      panel.replaceChildren()
      for (const [label, value] of [['Referral', 'referral'], ['Hiring event', 'event']] as const) {
        if (query.toLowerCase() !== label.toLowerCase()) continue
        option(panel, label, value, () => {
          const chip = document.createElement('span')
          chip.dataset.automationId = 'selectedItem'
          chip.dataset.value = value
          const name = document.createElement('span')
          name.dataset.automationId = 'selectedItemLabel'
          name.textContent = label
          chip.append(name)
          byId('chips').append(chip)
          menu.hidden = true
          byId('source').setAttribute('aria-expanded', 'false')
          sourceInput.value = ''
        })
      }
      menu.removeAttribute('aria-busy')
    })
  })
  byId('decoy').addEventListener('click', () => { calls.decoy++ })
  byId('consent').addEventListener('click', () => { calls.consent++ })

  const masked = byId<HTMLInputElement>('masked')
  masked.addEventListener('keydown', event => { calls.keys.push((event as KeyboardEvent).key) })
  masked.addEventListener('input', () => {
    const digits = masked.value.replace(/\D/g, '').slice(0, 6)
    masked.value = digits.length > 2 ? digits.slice(0, 2) + '/' + digits.slice(2) : digits
  })

  function repeat(selector: string, label: string, counter: 'addExperience' | 'addEducation') {
    const button = document.querySelector<HTMLButtonElement>(selector)!
    button.addEventListener('click', () => {
      calls[counter]++
      afterRender(() => {
        const group = document.createElement('fieldset')
        const legend = document.createElement('legend')
        legend.textContent = label + ' ' + (button.parentElement!.querySelectorAll('fieldset').length + 1)
        group.append(legend)
        const question = document.createElement('label')
        question.textContent = counter === 'addExperience' ? 'Job title ' : 'School '
        question.append(document.createElement('input'))
        group.append(question)
        button.before(group)
      })
    })
  }
  repeat('.add-experience', 'Work Experience', 'addExperience')
  repeat('.add-education', 'Education', 'addEducation')
  for (const id of ['apply', 'save']) byId(id).addEventListener('click', event => { event.preventDefault(); calls.actions++ })
  document.querySelector('form')!.addEventListener('submit', event => { event.preventDefault(); calls.actions++ })
  return calls
}
