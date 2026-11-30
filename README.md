# FormPilot

FormPilot is a Chrome and Brave extension that fills job applications from a profile saved on your device. It shows a preview so you can edit or skip suggestions before applying them.

## Install from source

With Node.js 24 and npm installed, run these commands from the repository root:

```bash
npm ci
npm run build
```

1. Open `chrome://extensions` in Chrome or `brave://extensions` in Brave.
2. Enable **Developer mode**, click **Load unpacked**, and select the generated `dist/` folder.
3. Open **FormPilot** from your browser’s Extensions menu.

After rebuilding, use **Reload** on the FormPilot extension card to pick up your changes.

## Fill an application

1. Click **Open profile**. Enter your details manually or import a PDF or DOCX resume. Review the imported details and click **Save profile**.
2. Open a job application and click **FormPilot → Scan & Preview**.
3. Review the proposed values, edit where available, and uncheck fields you want to skip.
4. Click **Apply** in the FormPilot panel and review the results. Use **Undo** to restore supported fields. The report identifies values and added sections that need a manual reset.
5. Advance or submit the application yourself. For a multi-step form, scan each new step.

FormPilot handles standard form controls and selected Workday-style widgets, including searchable dropdowns, chips, month/year fields, and repeated work and education sections. Coverage was verified on synthetic fixtures. Live Workday pages may require manual entry.

Resume imports accept files up to 20 MB and PDFs up to 50 pages. PDFs with no extractable text require manual profile entry.

## Privacy and control

Profile data, resumes, saved mappings, and fill history stay in local browser storage. FormPilot uses temporary access to the current tab when you invoke it. It fills only approved suggestions, skips consent and marketing opt-ins, and uses only saved profile answers for supported EEO, work authorization, and sponsorship questions.

## Development

FormPilot uses TypeScript, Vite, Manifest V3, and Vitest.

```bash
npm run typecheck
npm test
npm run build
```

HTML fixtures in `tests/fixtures/` use synthetic data.
