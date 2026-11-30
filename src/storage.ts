import { emptyProfile, migratePrototype } from './profile'
import type { Answer, Profile, ResumeReference } from './profile'
import type { FillReport } from './fill/protocol'

const profileKey = 'profile'
const resumeStore = 'resumes'
const reportStore = 'fillReports'

interface ProfileSnapshot {
  profile: Profile
  answerBank: Answer[]
  resume: ResumeReference | null
  revision: string | null
}

interface SavedProfile extends ProfileSnapshot {
  schemaVersion: 1
  revision: string
}

export type ResumeChange = { kind: 'keep' } | { kind: 'remove' } | { kind: 'replace'; file: File }

export async function loadProfile(): Promise<ProfileSnapshot> {
  const { [profileKey]: value } = await chrome.storage.local.get(profileKey)
  if (value === undefined) {
    return { profile: emptyProfile(), answerBank: [], resume: null, revision: null }
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('The saved profile could not be read.')
  }
  const record = value as Partial<SavedProfile> & Record<string, unknown>
  if (!('schemaVersion' in record)) {
    return { profile: migratePrototype(record), answerBank: [], resume: null, revision: null }
  }
  if (record.schemaVersion !== 1 || typeof record.revision !== 'string') {
    throw new Error('This version of FormPilot cannot open the saved profile.')
  }
  if (!record.profile || !Array.isArray(record.answerBank) || record.resume === undefined) {
    throw new Error('The saved profile could not be read.')
  }
  return { profile: record.profile, answerBank: record.answerBank, resume: record.resume, revision: record.revision }
}

function openDocuments(): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('formpilot', 2)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(resumeStore)) db.createObjectStore(resumeStore)
      if (!db.objectStoreNames.contains(reportStore)) db.createObjectStore(reportStore, { autoIncrement: true })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

export async function loadResumeFile(reference: ResumeReference): Promise<File | null> {
  return navigator.locks.request('formpilot-profile', { mode: 'shared' }, async () => {
    const { resume } = await loadProfile()
    if (!resume || resume.id !== reference.id || resume.name !== reference.name
      || resume.size !== reference.size || resume.type !== reference.type) return null
    const db = await openDocuments()
    try {
      const file = await new Promise<unknown>((resolve, reject) => {
        const request = db.transaction(resumeStore).objectStore(resumeStore).get(reference.id)
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      return file instanceof File && file.name === reference.name && file.size === reference.size
        && file.type === reference.type ? file : null
    } finally {
      db.close()
    }
  })
}

async function writeDocuments(write: (store: IDBObjectStore) => void, storeName = resumeStore): Promise<void> {
  const db = await openDocuments()
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(storeName, 'readwrite')
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error)
      write(transaction.objectStore(storeName))
    })
  } finally {
    db.close()
  }
}

export function saveFillReport(report: FillReport): Promise<void> {
  return writeDocuments(store => {
    store.add(report)
    const keys = store.getAllKeys()
    keys.onsuccess = () => {
      for (const key of keys.result.slice(0, -20)) store.delete(key)
    }
  }, reportStore)
}

export async function loadFillReports(): Promise<FillReport[]> {
  const db = await openDocuments()
  try {
    return await new Promise<FillReport[]>((resolve, reject) => {
      const request = db.transaction(reportStore).objectStore(reportStore).getAll()
      request.onsuccess = () => resolve((request.result as FillReport[]).reverse())
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}

function pruneResumes(keepId: string | undefined): Promise<void> {
  return writeDocuments(store => {
    if (!keepId) {
      store.clear()
      return
    }
    const request = store.openCursor()
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return
      if (cursor.primaryKey !== keepId) cursor.delete()
      cursor.continue()
    }
  })
}

export async function saveProfile(draft: ProfileSnapshot, change: ResumeChange) {
  return navigator.locks.request('formpilot-profile', async () => {
    const current = await loadProfile()
    if (draft.revision !== current.revision) {
      throw new Error('Your profile was saved in another tab. Copy any edits you want to keep, then reload.')
    }

    let resume = current.resume
    if (change.kind === 'remove') resume = null
    if (change.kind === 'replace') {
      const { file } = change
      const id = crypto.randomUUID()
      await writeDocuments(store => { store.put(file, id) })
      resume = { id, name: file.name, size: file.size, type: file.type }
    }

    const snapshot: SavedProfile = {
      schemaVersion: 1,
      revision: crypto.randomUUID(),
      profile: draft.profile,
      answerBank: draft.answerBank,
      resume,
    }
    try {
      // Keep the previous attachment available until the new reference is committed.
      await chrome.storage.local.set({ [profileKey]: snapshot })
    } catch (error) {
      if (change.kind === 'replace') {
        await pruneResumes(current.resume?.id).catch(() => undefined)
      }
      throw error
    }

    const cleanupPending = await pruneResumes(resume?.id).then(() => false, () => true)
    return { snapshot, cleanupPending }
  })
}
