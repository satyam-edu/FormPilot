import './options/theme.css'
import { request } from './fill/protocol'

const scanButton = document.querySelector<HTMLButtonElement>('#scan-page')!
const forceButton = document.querySelector<HTMLButtonElement>('#force-preview')!
const profileButton = document.querySelector<HTMLButtonElement>('#open-profile')!
const reloadButton = document.querySelector<HTMLButtonElement>('#reload-extension')!
const status = document.querySelector<HTMLParagraphElement>('#scan-status')!
const error = document.querySelector<HTMLParagraphElement>('#popup-error')!

async function preview(force: boolean) {
  const manifest = chrome.runtime.getManifest()
  if (!manifest.permissions?.includes('activeTab') || !manifest.background || !('service_worker' in manifest.background)) {
    status.hidden = true
    error.textContent = 'Reload FormPilot to enable previews, then reopen it on this tab.'
    error.hidden = false
    reloadButton.hidden = false
    return
  }
  scanButton.disabled = true
  forceButton.hidden = true
  status.hidden = true
  error.hidden = true
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
    if (tab?.id === undefined) throw new Error('Open the application tab and try again.')
    const reply = await request<{ state: 'empty' | 'unrecognized' | 'opened' }>({ type: 'formpilot:preview', tabId: tab.id, force })
    if (!reply?.ok) throw new Error(reply?.error ?? 'Reload FormPilot and try again.')
    if (reply.value.state === 'opened') {
      status.textContent = 'Preview opened on this tab.'
      status.hidden = false
      window.close()
      return
    }
    status.textContent = reply.value.state === 'empty' ? 'No scannable fields found.'
      : 'FormPilot could not recognize a job application on this tab.'
    status.hidden = false
    forceButton.hidden = reply.value.state !== 'unrecognized'
  } catch (reason) {
    error.textContent = reason instanceof Error ? reason.message : 'Could not open the preview.'
    error.hidden = false
  } finally {
    scanButton.disabled = false
  }
}

scanButton.addEventListener('click', () => { void preview(false) })
forceButton.addEventListener('click', () => { void preview(true) })
reloadButton.addEventListener('click', () => chrome.runtime.reload())
profileButton.addEventListener('click', async () => {
  profileButton.disabled = true
  error.hidden = true
  try {
    await chrome.runtime.openOptionsPage()
    window.close()
  } catch {
    error.textContent = 'Could not open your profile. Try again from the extension settings.'
    error.hidden = false
    profileButton.disabled = false
  }
})
