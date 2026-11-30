import { render } from 'preact'
import type { TargetedEvent } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { emptyEducation, emptyExperience } from '../profile'
import type { Answer, Profile } from '../profile'
import { loadFillReports, loadProfile, saveProfile } from '../storage'
import type { FillReport } from '../fill/protocol'
import type { ResumeChange } from '../storage'
import { mergeResume } from '../resume/parse'
import { ListField, RepeatEditor, Section, TextFields } from './fields'
import './theme.css'

type SavedDraft = Awaited<ReturnType<typeof loadProfile>>
type Authorization = { country: string; status: string }

const sections = [
  ['resume', 'Resume'], ['personal', 'Personal details'], ['address', 'Address'], ['links', 'Links'],
  ['experience', 'Work experience'], ['education', 'Education'], ['skills', 'Skills & languages'],
  ['preferences', 'Application preferences'], ['eeo', 'Equal opportunity'], ['answers', 'Answer bank'], ['history', 'Recent fills'],
] as const

function FillHistory() {
  const [reports, setReports] = useState<FillReport[]>()
  const [message, setMessage] = useState('')
  async function load() {
    setMessage('Loading fill history…')
    try {
      setReports(await loadFillReports())
      setMessage('')
    } catch {
      setMessage('Could not open local fill history.')
    }
  }

  return <Section id="history" title="Recent fills">
    <button type="button" class="secondary history-button" onClick={load}>
      {reports ? 'Refresh history' : 'Show local fill history'}
    </button>
    {message && <p role="status">{message}</p>}
    {reports?.length === 0 && <p>No fill activity yet.</p>}
    {reports?.map((report, index) => <details class="history-report" key={index}>
      <summary>{report.action === 'undo' ? 'Undo' : 'Fill'} · {report.host} · {new Date(report.time).toLocaleString()}</summary>
      <ul>{report.items.map((item, itemIndex) => <li key={itemIndex}>
        <strong>{item.label || 'Unlabeled field'}</strong> · {item.detail}
        {item.value !== undefined && <span> · {typeof item.value === 'boolean' ? item.value ? 'Checked' : 'Unchecked' : item.value}</span>}
      </li>)}</ul>
    </details>)}
  </Section>
}

function messageFor(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

function profileForSave(profile: Profile, authorizations: Authorization[]): Profile {
  const cleaned = structuredClone(profile)
  const cleanLines = (lines: string[]) => lines.map(line => line.trim()).filter(Boolean)
  const workAuth: [string, string][] = []
  const countries = new Set<string>()
  for (const { country, status } of authorizations) {
    const name = country.trim()
    const value = status.trim()
    if (!name && !value) continue
    if (!name || !value) throw new Error('Enter a country and a status for each work authorization.')
    const key = name.toLowerCase()
    if (countries.has(key)) throw new Error('Enter one work authorization status per country.')
    countries.add(key)
    workAuth.push([name, value])
  }
  cleaned.preferences.workAuth = Object.fromEntries(workAuth)
  cleaned.links.other = cleanLines(cleaned.links.other)
  cleaned.skills = cleanLines(cleaned.skills)
  cleaned.certifications = cleanLines(cleaned.certifications)
  cleaned.languages = cleanLines(cleaned.languages)
  cleaned.education = cleaned.education.filter(entry => Object.values(entry).some(value => value.trim()))
  cleaned.experience = cleaned.experience.map(entry => ({
    ...entry,
    end: entry.current ? '' : entry.end,
    bullets: cleanLines(entry.bullets),
  })).filter(entry => entry.current || entry.bullets.length > 0
    || Object.values(entry).some(value => typeof value === 'string' && value.trim()))
  return cleaned
}

function Editor({ initial }: { initial: SavedDraft }) {
  const [saved, setSaved] = useState(initial)
  const [profile, setProfile] = useState(initial.profile)
  const [answers, setAnswers] = useState(initial.answerBank)
  const [authorizations, setAuthorizations] = useState(() =>
    Object.entries(initial.profile.preferences.workAuth).map(([country, status]) => ({ country, status })))
  const [attachment, setAttachment] = useState<ResumeChange>({ kind: 'keep' })
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState<'import' | 'save' | null>(null)
  const [saveMessage, setSaveMessage] = useState('')
  const [saveError, setSaveError] = useState('')
  const [importMessage, setImportMessage] = useState('')
  const [importError, setImportError] = useState('')
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!dirty) return
    const onLeave = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', onLeave)
    return () => window.removeEventListener('beforeunload', onLeave)
  }, [dirty])

  function markDirty() {
    setDirty(true)
    setSaveMessage('')
    setSaveError('')
  }

  function change<K extends keyof Profile>(key: K, value: Profile[K]) {
    setProfile(previous => ({ ...previous, [key]: value }))
    markDirty()
  }

  async function readResume(event: TargetedEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file || busy) return
    setBusy('import')
    setImportError('')
    setImportMessage('')
    try {
      const { importResume } = await import('../resume/extract')
      const { draft, hasText } = await importResume(file)
      const merged = mergeResume(profile, draft)
      setProfile(merged.profile)
      setAttachment({ kind: 'replace', file })
      markDirty()
      setImportMessage(!hasText
        ? 'This resume has no extractable text. Enter your details manually before saving.'
        : merged.added
          ? 'Review the imported details below. Your existing entries were kept.'
          : 'No details were added. You can complete your profile manually before saving.')
    } catch (error) {
      setImportError(messageFor(error, 'Could not read the resume.'))
    } finally {
      setBusy(null)
    }
  }

  function removeResume() {
    setAttachment({ kind: 'remove' })
    setImportMessage(saved.resume ? 'Save your profile to remove the attached resume.' : '')
    setImportError('')
    markDirty()
  }

  async function save(event: TargetedEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || (!dirty && saved.revision)) return
    setBusy('save')
    setSaveError('')
    setSaveMessage('')
    try {
      const cleaned = profileForSave(profile, authorizations)
      const answerBank = answers.map(answer => ({
        ...answer, questionPattern: answer.questionPattern.trim(), answer: answer.answer.trim(),
      })).filter(answer => answer.questionPattern || answer.answer)
      const result = await saveProfile({ ...saved, profile: cleaned, answerBank }, attachment)
      setSaved(result.snapshot)
      setProfile(result.snapshot.profile)
      setAnswers(result.snapshot.answerBank)
      setAuthorizations(Object.entries(cleaned.preferences.workAuth).map(([country, status]) => ({ country, status })))
      setAttachment({ kind: 'keep' })
      setDirty(result.cleanupPending)
      setImportError('')
      setImportMessage('')
      setSaveMessage(result.cleanupPending
        ? 'Profile saved. Resume cleanup is pending. Save again to retry.'
        : 'Profile saved on this device.')
    } catch (error) {
      setSaveError(messageFor(error, 'Could not save your profile. Your edits are still here.'))
    } finally {
      setBusy(null)
    }
  }

  const attachmentName = attachment.kind === 'replace' ? attachment.file.name
    : attachment.kind === 'keep' ? saved.resume?.name : undefined

  return <>
    <header class="topbar">
      <div class="topbar-inner">
        <a href="#top" class="brand" aria-label="FormPilot, back to top">
          <span class="brand-icon" aria-hidden="true"><i></i><i></i></span>FormPilot
        </a>
        <div class="save-area">
          <span class="save-state">{dirty ? 'Unsaved changes' : saved.revision ? 'Saved locally' : ''}</span>
          <button type="submit" form="profile" class="primary"
            disabled={Boolean(busy) || Boolean(saved.revision && !dirty)}>
            {busy === 'save' ? 'Saving…' : 'Save profile'}
          </button>
        </div>
      </div>
      <div class="save-feedback">
        <span role="status">{saveMessage}</span>
        <span role="alert">{saveError}</span>
      </div>
    </header>
    <div class="layout" id="top">
      <nav class="rail" aria-label="Profile sections">
        <ul>{sections.map(([id, title]) => <li key={id}><a href={'#' + id}>{title}</a></li>)}</ul>
      </nav>
      <main>
        <div class="page-heading">
          <h1>Application profile</h1>
          <p>Your profile and resume stay on this device.</p>
        </div>
        <form id="profile" onSubmit={save} autocomplete="off">
          <fieldset class="editor" disabled={Boolean(busy)}>
            <Section id="resume" title="Resume"
              description="Import to start your profile, or enter your details below.">
              <div class="resume-panel">
                <div>
                  <h3>{attachmentName ?? 'Import a resume'}</h3>
                  <p>{attachment.kind === 'replace' ? 'Ready to attach when you save.'
                    : attachmentName ? 'Saved on this device.' : 'PDF or DOCX · up to 20 MB'}</p>
                </div>
                <div class="resume-actions">
                  <input type="file" ref={fileInput} hidden
                    accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    onChange={readResume} />
                  <button type="button" class="secondary" onClick={() => fileInput.current?.click()}>
                    {busy === 'import' ? 'Reading…' : attachmentName ? 'Replace resume' : 'Choose file'}
                  </button>
                  {attachmentName && <button type="button" class="text-button remove" onClick={removeResume}>Remove</button>}
                </div>
              </div>
              <p class="feedback" role="status">{importMessage}</p>
              <p class="feedback error" role="alert">{importError}</p>
            </Section>

            <Section id="personal" title="Personal details">
              <TextFields value={profile.identity} onChange={value => change('identity', value)} fields={[
                { key: 'givenName', label: 'Given name' }, { key: 'familyName', label: 'Family name' },
                { key: 'middleName', label: 'Middle name' }, { key: 'preferredName', label: 'Preferred name' },
                { key: 'pronouns', label: 'Pronouns' },
              ]} />
              <TextFields value={profile.contact} onChange={value => change('contact', value)}
                fields={[{ key: 'email', label: 'Email', type: 'email', wide: true }]} />
              <TextFields value={profile.contact.phone}
                onChange={value => change('contact', { ...profile.contact, phone: value })} fields={[
                  { key: 'countryCode', label: 'Phone country code', type: 'tel', placeholder: '+1' },
                  { key: 'national', label: 'Phone number', type: 'tel' },
                  { key: 'ext', label: 'Phone extension', type: 'tel' },
                ]} />
            </Section>

            <Section id="address" title="Address">
              <TextFields value={profile.address} onChange={value => change('address', value)} fields={[
                { key: 'line1', label: 'Address line 1', wide: true }, { key: 'line2', label: 'Address line 2' },
                { key: 'line3', label: 'Address line 3' }, { key: 'city', label: 'City' },
                { key: 'state', label: 'State or province' }, { key: 'postal', label: 'Postal code' },
                { key: 'country', label: 'Country' },
              ]} />
            </Section>

            <Section id="links" title="Links">
              <TextFields value={profile.links} onChange={value => change('links', value)} fields={[
                { key: 'linkedin', label: 'LinkedIn' }, { key: 'github', label: 'GitHub' },
                { key: 'portfolio', label: 'Portfolio', wide: true },
              ]} />
              <ListField label="Other links" value={profile.links.other}
                onChange={value => change('links', { ...profile.links, other: value })} />
            </Section>

            <Section id="experience" title="Work experience" description="Keep your most recent role first.">
              <RepeatEditor name="role" items={profile.experience} create={emptyExperience} reorder
                onChange={value => change('experience', value)}>
                {(item, update) => <>
                  <TextFields value={item} onChange={update} fields={[
                    { key: 'title', label: 'Job title' }, { key: 'company', label: 'Company' },
                    { key: 'location', label: 'Location', wide: true },
                    { key: 'start', label: 'Start date', placeholder: 'YYYY-MM' },
                    ...(item.current ? [] : [{ key: 'end', label: 'End date', placeholder: 'YYYY-MM' } as const]),
                  ]} />
                  <label class="check">
                    <input type="checkbox" checked={item.current}
                      onChange={event => update({ ...item, current: event.currentTarget.checked })} />
                    I currently work here
                  </label>
                  <TextFields value={item} onChange={update}
                    fields={[{ key: 'description', label: 'Role description', multiline: true }]} />
                  <ListField label="Highlights" value={item.bullets} onChange={value => update({ ...item, bullets: value })} />
                </>}
              </RepeatEditor>
            </Section>

            <Section id="education" title="Education">
              <RepeatEditor name="education entry" items={profile.education} create={emptyEducation} reorder
                onChange={value => change('education', value)}>
                {(item, update) => <TextFields value={item} onChange={update} fields={[
                  { key: 'school', label: 'School' }, { key: 'degree', label: 'Degree' },
                  { key: 'field', label: 'Field of study' }, { key: 'gpa', label: 'GPA' },
                  { key: 'start', label: 'Start date', placeholder: 'YYYY-MM' },
                  { key: 'end', label: 'End date', placeholder: 'YYYY-MM' }, { key: 'location', label: 'Location' },
                ]} />}
              </RepeatEditor>
            </Section>

            <Section id="skills" title="Skills & languages">
              <ListField label="Skills" value={profile.skills} onChange={value => change('skills', value)} />
              <ListField label="Certifications" value={profile.certifications} onChange={value => change('certifications', value)} />
              <ListField label="Languages" value={profile.languages} onChange={value => change('languages', value)} />
            </Section>

            <Section id="preferences" title="Application preferences">
              <TextFields value={profile.preferences} onChange={value => change('preferences', value)} fields={[
                { key: 'salary', label: 'Expected salary' }, { key: 'noticePeriod', label: 'Notice period' },
                { key: 'relocation', label: 'Willingness to relocate' }, { key: 'remote', label: 'Remote work preference' },
                { key: 'sponsorship', label: 'Sponsorship needs', wide: true },
              ]} />
              <h3>Work authorization</h3>
              <RepeatEditor name="country" items={authorizations} create={() => ({ country: '', status: '' })}
                onChange={value => { setAuthorizations(value); markDirty() }}>
                {(item, update) => <TextFields value={item} onChange={update} fields={[
                  { key: 'country', label: 'Country' }, { key: 'status', label: 'Authorization status' },
                ]} />}
              </RepeatEditor>
              <TextFields value={profile.documents} onChange={value => change('documents', value)}
                fields={[{ key: 'coverLetterTemplate', label: 'Cover letter template', multiline: true }]} />
            </Section>

            <Section id="eeo" title="Equal opportunity" description="Optional. Enter only answers you want to reuse.">
              <TextFields value={profile.eeo} onChange={value => change('eeo', value)} fields={[
                { key: 'gender', label: 'Gender' }, { key: 'race', label: 'Race or ethnicity' },
                { key: 'veteran', label: 'Veteran status' }, { key: 'disability', label: 'Disability status' },
              ]} />
            </Section>

            <Section id="answers" title="Answer bank" description="Save your own answers to recurring application questions.">
              <RepeatEditor<Answer> name="answer" items={answers}
                create={() => ({ questionPattern: '', answer: '', source: 'user' })}
                onChange={value => { setAnswers(value); markDirty() }}>
                {(item, update) => <TextFields value={item} onChange={update} fields={[
                  { key: 'questionPattern', label: 'Question', wide: true },
                  { key: 'answer', label: 'Your answer', multiline: true },
                ]} />}
              </RepeatEditor>
            </Section>
          </fieldset>
        </form>
        <FillHistory />
      </main>
    </div>
  </>
}

function App() {
  const [initial, setInitial] = useState<SavedDraft>()
  const [error, setError] = useState('')
  useEffect(() => {
    loadProfile().then(setInitial, reason => setError(messageFor(reason, 'Could not open your profile.')))
  }, [])

  if (initial) return <Editor initial={initial} />
  return <main class="initial-state">
    <h1>Application profile</h1>
    {error ? <>
      <p role="alert">{error}</p>
      <button class="secondary" type="button" onClick={() => location.reload()}>Retry</button>
    </> : <p role="status">Loading profile…</p>}
  </main>
}

render(<App />, document.querySelector('#app')!)
