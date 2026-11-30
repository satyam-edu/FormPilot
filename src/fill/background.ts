import { buildPlan } from '../matching/plan'
import { loadProfile, loadResumeFile, saveFillReport } from '../storage'
import { mappingsFor, rememberMapping } from './learning'
import type { Attachment, Preview, RepeatPlan, Reply, Request, ScanSnapshot } from './protocol'

function encode(bytes: Uint8Array): string {
  if (typeof bytes.toBase64 === 'function') return bytes.toBase64()
  let raw = ''
  for (let i = 0; i < bytes.length; i += 16384) raw += String.fromCharCode(...bytes.subarray(i, i + 16384))
  return btoa(raw)
}

async function openPreview(tabId: number, force: boolean) {
  const [injection] = await chrome.scripting.executeScript<[], ScanSnapshot>({
    target: { tabId },
    files: ['scanner.js'],
  })
  const scan = injection?.result
  if (!scan || !injection?.documentId) throw new Error('Could not scan this tab. Reopen FormPilot on the application page.')
  if (!scan.fields.length && !scan.repeats.length) return { state: 'empty' }
  if (!scan.application && !force) return { state: 'unrecognized' }
  const source = await loadProfile()
  const host = new URL(scan.url).hostname
  const learned = await mappingsFor(host, scan.fields)
  const repeats: RepeatPlan[] = scan.repeats.flatMap((section, sectionIndex) => {
    const entries = section.kind === 'experience'
      ? source.profile.experience.slice(section.count).map((work, index) => ({
        profileIndex: section.count + index, label: [work.title, work.company].filter(Boolean).join(' · ') || 'Work experience ' + (section.count + index + 1), work,
      }))
      : source.profile.education.slice(section.count).map((education, index) => ({
        profileIndex: section.count + index, label: [education.school, education.degree].filter(Boolean).join(' · ') || 'Education ' + (section.count + index + 1), education,
      }))
    return entries.length ? [{ sectionIndex, kind: section.kind, entries }] : []
  })
  const preview: Preview = {
    id: scan.id, rows: buildPlan(scan.fields, source, new Date(), learned), repeats,
    revision: source.revision, resume: source.resume,
  }
  const presented = await chrome.tabs.sendMessage(tabId, { type: 'formpilot:present', preview }, { documentId: injection.documentId })
  if (presented !== true) throw new Error('The application changed during the scan. Open FormPilot and scan this step again.')
  return { state: 'opened' }
}

async function handle(message: Request, sender: chrome.runtime.MessageSender): Promise<unknown> {
  if (message.type === 'formpilot:preview' && sender.url === chrome.runtime.getURL('popup.html')) {
    try {
      return await openPreview(message.tabId, message.force)
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('The application changed')) throw error
      throw new Error('Could not open the preview. Switch to the application tab, then reopen FormPilot.')
    }
  }
  if (!sender.tab || sender.frameId !== 0 || !sender.url) throw new Error('This extension request is unavailable.')
  const url = new URL(sender.url)
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Open a web application page to use FormPilot.')
  switch (message.type) {
    case 'formpilot:prepare': {
      const saved = await loadProfile()
      if (saved.revision !== message.revision) throw new Error('Your profile changed. Scan the application again.')
      if (!message.resume) return null
      const file = await loadResumeFile(message.resume)
      if (!file) return null
      const attachment: Attachment = {
        reference: message.resume, lastModified: file.lastModified,
        encoded: encode(new Uint8Array(await file.arrayBuffer())),
      }
      return attachment
    }
    case 'formpilot:report':
      await saveFillReport({ ...message.report, host: url.hostname, time: Date.now() })
      return null
    case 'formpilot:learn':
      await rememberMapping(url.hostname, message.field, message.concept)
      return null
    default:
      throw new Error('This extension request is unavailable.')
  }
}

chrome.runtime.onMessage.addListener((message: Request, sender, respond: (reply: Reply<unknown>) => void) => {
  if (sender.id !== chrome.runtime.id || typeof message?.type !== 'string' || !message.type.startsWith('formpilot:')) return
  handle(message, sender).then(value => respond({ ok: true, value }), error => {
    respond({ ok: false, error: error instanceof Error ? error.message : 'FormPilot could not finish this action.' })
  })
  return true
})
