# Career Studio

A portable Next.js application for building a career profile, importing CVs,
and preparing CVs and motivation letters. This is the source handoff for
continued development in Codex.

The application runs on the official **Next.js 16.3.4 App Router**, with React
19.2.6 and TypeScript. Its development and production commands invoke `next`
directly. No Vinext, Vite, Cloudflare adapter, or hosted editor is required.

## Run locally

Use Node.js **22.13 or newer** and **pnpm 11.25.0**. This handoff was verified
using Node.js 24.19.0.

If pnpm is not installed:

```sh
npm install --global pnpm@11.25.0
```

After extracting the archive:

```sh
cd career-studio-nextjs
pnpm install --frozen-lockfile
pnpm dev
```

Configure Google sign-in through Supabase using [GOOGLE_AUTH_SETUP.md](./GOOGLE_AUTH_SETUP.md).
Copy `.env.example` to `.env.local`, fill the Supabase publishable key, then
open [http://localhost:3000](http://localhost:3000). Google is the only login
option; the same button handles sign-up and returning users. Without configuration,
the login page displays a setup-pending message.

The install step refreshes `public/pdf.worker.min.mjs` from the installed
PDF.js package. If lifecycle scripts were disabled during installation, run
`pnpm run postinstall` before using PDF import.

## Check and build

```sh
pnpm lint
pnpm typecheck
pnpm build
pnpm start
```

`pnpm start` serves the production build. Standard Next.js deployment is
possible on a compatible Node.js host; hosting configuration and deployment
credentials are intentionally not included in the source archive.

## Current functionality

- French (default) and English interface, with France/UK flag controls.
- Five interface themes: Classic, Light, Blue, Green, and Dark, selected using
  colour swatches. Language and appearance persist in browser cookies and apply
  to login and the workspace. CV colours remain independent of interface themes.
  Existing user text is preserved; newly generated documents use the selected
  language. Imported career facts stay in their original language.

- Edit personal details, work experience, education, skills, certificates,
  and diplomas.
- Import a text-based PDF, DOCX, or TXT CV. Text is read in the browser; AI
  sorts it into profile, experience, education, skills, and certificates for
  review. Image-based (scanned) CVs are rejected and images are never analyzed.
- Analyze how the profile fits a job offer with AI: a fit score, what matches,
  what is missing, and a recommendation on whether to apply.
- Preview a general CV, or generate an AI-tailored CV for a job offer and edit it.
- Generate an editable AI motivation letter for a job title and company.
- Add an optional "vision" for the CV and the letter to guide the AI. Configure
  a server-side provider and model using [AI_SETUP.md](./AI_SETUP.md); without
  AI, rule-based import and template letters are used.
- Choose document colors and a single-column or profile-sidebar structure.
- Print a CV, a letter, or both, using the browser's **Save as PDF** option.
- Save the career profile in browser storage and export/restore a JSON backup.

## Current limits

This prototype now includes Supabase Google authentication. It does not yet have
career-data database persistence, cloud file storage, or OCR. A shared AI
controller supports configurable providers and models; real-provider validation
requires credentials. Without AI, CV extraction falls back to rules for
headings and dates, and letters to an editable template. The job match report
requires AI. Imported results, generated wording, and match reports need review. AI configuration currently
uses server environment variables; an admin configuration screen and usage quotas
are not implemented yet.

Career data is stored in `localStorage` on the current browser and origin,
separated by authenticated user ID. Existing unscoped prototype data is preserved
but is not automatically assigned to an account; restore a JSON backup to import it.
Clearing site data removes it. A different browser or URL has a different
workspace. To move your existing profile into this local copy, export its JSON
backup in **Settings & privacy**, then restore that backup in the local app.
Letter drafts and document settings are currently held in memory and are not
included in the career-profile backup.

Read [CODEX_HANDOFF.md](./CODEX_HANDOFF.md) for the source map, known edge cases,
and suggested next development steps.

## Main technology

| Area | Implementation |
| --- | --- |
| Application framework | Next.js App Router |
| Interface | React, TypeScript, shadcn/Radix components, Lucide icons |
| Styling | Tailwind CSS 4 and application CSS |
| PDF text extraction | PDF.js (`pdfjs-dist`) |
| DOCX text extraction | Mammoth |
| Persistence | Browser `localStorage` and JSON backups |
| Document export | Print styles and the browser print dialog |

The lockfile records the exact dependency versions used for this handoff.
The broader reusable UI component catalog is included for further development.

## Verification

The official Next.js production build, TypeScript check, and ESLint check pass.
A production-server HTTP check verified the home page, its JavaScript and CSS
assets, the PDF worker, and the favicon. Browser interaction and printed-page
layout were not re-tested during this framework migration.

## Third-party notices

The vendored shadcn styles and component sources retain the MIT notice in
`vendor/shadcn-tailwind-4.13.0.LICENSE.md`. The bundled PDF.js worker retains its
header and Apache 2.0 license in `vendor/pdfjs.LICENSE`. Other dependencies
retain their respective licenses in the installed packages.

Framework reference: [Next.js installation documentation](https://nextjs.org/docs/app/getting-started/installation).
