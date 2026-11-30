import { parseResume } from './parse'

const maxFileBytes = 20 * 1024 * 1024

async function docxText(bytes: Uint8Array): Promise<string> {
  const { unzipSync } = await import('fflate')
  const documentPath = 'word/document.xml'
  const files = unzipSync(bytes, {
    filter: entry => {
      if (entry.name !== documentPath) return false
      if (entry.originalSize > 8 * 1024 * 1024) {
        throw new Error('The Word document is too large to read.')
      }
      return true
    },
  })
  const file = files[documentPath]
  if (!file) throw new Error('This file is missing the main Word document.')
  const encoding = file[0] === 0xff && file[1] === 0xfe ? 'utf-16le'
    : file[0] === 0xfe && file[1] === 0xff ? 'utf-16be' : 'utf-8'
  const xml = new TextDecoder(encoding, { fatal: true }).decode(file)
  if (/<!DOCTYPE/i.test(xml)) throw new Error('The Word document format is unsupported.')
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  const root = doc.documentElement
  const namespace = root.namespaceURI
  if (root.localName !== 'document' || !namespace || ![
    'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
    'http://purl.oclc.org/ooxml/wordprocessingml/main',
  ].includes(namespace)) {
    throw new Error('This Word document could not be read.')
  }
  return Array.from(root.getElementsByTagNameNS(namespace, 'p'), paragraph => {
    const children = Array.from(paragraph.getElementsByTagNameNS(namespace, '*'))
    return children.map(node => {
      if (node.localName === 't') return node.textContent ?? ''
      if (node.localName === 'tab') return ' '
      if (node.localName === 'br' || node.localName === 'cr') return '\n'
      return ''
    }).join('')
  }).join('\n')
}

async function pdfText(data: Uint8Array): Promise<string> {
  const [pdf, { default: workerUrl }] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url&no-inline'),
  ])
  const port = new Worker(workerUrl, { type: 'module' })
  const worker = pdf.PDFWorker.create({ port })
  const task = pdf.getDocument({
    data,
    worker,
    useWasm: false,
    useWorkerFetch: false,
    disableWorkerRendering: true,
    disableFontFace: true,
    stopAtErrors: true,
  })

  try {
    const document = await task.promise
    if (document.numPages > 50) throw new Error('Choose a resume with no more than 50 pages.')
    const pages: string[] = []
    for (let index = 1; index <= document.numPages; index++) {
      const page = await document.getPage(index)
      const content = await page.getTextContent()
      let output = ''
      let previous: { y: number; endX: number } | undefined
      for (const item of content.items) {
        if (!('str' in item)) continue
        const x = item.transform[4] ?? 0
        const y = item.transform[5] ?? 0
        if (previous && Math.abs(previous.y - y) > 2) output += '\n'
        else if (previous && x - previous.endX > 1) output += ' '
        output += item.str
        if (item.hasEOL) output += '\n'
        previous = item.hasEOL ? undefined : { y, endX: x + item.width }
      }
      pages.push(output)
      page.cleanup()
    }
    return pages.join('\n')
  } finally {
    try {
      await task.destroy()
    } finally {
      worker.destroy()
      port.terminate()
    }
  }
}

export async function importResume(file: File) {
  if (!/\.(pdf|docx)$/i.test(file.name)) throw new Error('Choose a PDF or DOCX resume.')
  if (!file.size || file.size > maxFileBytes) throw new Error('Choose a resume between 1 byte and 20 MB.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  let text: string
  try {
    text = /\.(pdf)$/i.test(file.name) ? await pdfText(bytes) : await docxText(bytes)
  } catch (error) {
    if (error instanceof Error && error.name === 'PasswordException') {
      throw new Error('This PDF is password protected. Choose an unlocked copy.')
    }
    const detail = error instanceof Error && error.message.startsWith('Choose a resume') ? error.message : ''
    throw new Error(detail || 'Could not read this resume. Try another file or enter your profile details manually.')
  }
  return { draft: parseResume(text), hasText: Boolean(text.trim()) }
}
