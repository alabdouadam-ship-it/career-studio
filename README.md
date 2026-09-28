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

- Searchable French/English suggestions for skills and hobbies, with custom
  wording always available. Experience skills use removable tags and reuse
  saved profile skills. The starter catalog spans multiple fields and can be
  extended in `lib/suggestions.ts`; no AI call is needed for suggestions.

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
- Save everything to Supabase, per account: profile, experiences (with their
  skills), education, skills, certificates, hobbies/interests/habits, the text
  of each imported CV, and every job application (offer, vision, tailored CV,
  letter, match report). Download the profile as JSON from Settings.

## Current limits

This prototype includes Supabase Google authentication and database storage.
It does not yet have cloud file storage (original CV files are not kept), OCR,
backup restore, or full account deletion. A shared AI
controller supports configurable providers and models; real-provider validation
requires credentials. Without AI, CV extraction falls back to rules for
headings and dates, and letters to an editable template. The job match report
requires AI. Imported results, generated wording, and match reports need review. AI configuration currently
uses server environment variables; an admin configuration screen and usage quotas
are not implemented yet.

## Database

Career data lives in the Supabase project's Postgres database. The schema is
in `supabase/migrations/`; every table has Row Level Security so a user can
only read and change their own rows, and anonymous access is revoked. The app
uses only the publishable key and the signed-in user's session; no service-role
key is needed. Browser `localStorage` is no longer used.

Apply the schema with the pinned Supabase CLI (no Docker needed):

```sh
pnpm db:login      # opens the browser to authorize the CLI
pnpm db:link       # links project qkdefxsbthsqqoqkwoln; asks for the database password
pnpm db:push:dry   # shows the migrations that would run
pnpm db:push       # applies them
```

| Table | Content |
| --- | --- |
| `career_profiles` | One row per user: contact details and summary |
| `experiences`, `education`, `skills`, `credentials`, `hobbies` | Granular records; each has `notes` (CV text about that item) and `source_import_id` (the CV it came from) |
| `experience_skills` | Skills used in each experience |
| `cv_imports` | Date, file name, raw text of each imported CV, and any text not attached to a record |
| `applications` | Job target, vision fields, tailored CV, letter, match report |

Multi-record changes (CV import, experience with new skills, deletions) go
through `save_career_records(jsonb)` in one transaction; `clear_career_data()`
empties an account, and `delete_cv_import(uuid, boolean)` removes one import
(optionally with the items it created that were never edited).

Importing a CV into a profile that already has data opens a review
(`lib/career/import-merge.ts`): each CV item is matched to the profile and
marked new, same, updated, possibly the same, or only in the profile. Three
modes set the default choices: **merge** (default; nothing removed),
**replace** (also removes unedited items from earlier CVs), and **start from
scratch** (keeps only this CV). Every choice can be changed per item; contact
details and the summary are only filled where empty. Records carry
`edited_at` (set when saved from a form), which protects them from replacement.
Settings lists every import with its date and file name; the file itself is
never stored, only its extracted text. Both run with the caller's rights, so RLS still applies.
Server Actions in `app/actions/` validate every change with zod first.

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
| Persistence | Supabase Postgres with Row Level Security; JSON export |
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

### Application tracker

Applications (formerly History) now has status filters and a tracker available from each application and the document studio. Statuses: Preparing, Applied, Interview, Offer, Rejected, Withdrawn. Notes and dated status events are saved explicitly; dates and event notes can be corrected. The latest added event determines the current status, even if an older event's date is later corrected. Existing applications start as Preparing without an invented status date.

Apply `supabase/migrations/20260929090000_application_tracker.sql` with `npm run db:push` using an authorized Supabase account, or run that migration in the project's SQL editor. It requires the existing application-history migration's composite ownership key. Tracking is stored separately from document autosaves, protected by ownership RLS, with revision checks to reject stale saves. Failed saves keep the draft visible. Deleting an application also deletes its tracking data.

If the database migration is missing, the rest of the site remains available and the tracker displays a migration message.

### Profile cleanup

The Profile cleanup / Nettoyage du profil screen groups missing details, possible duplicates, and date checks. Review opens the existing record editor; skill merges use the existing confirmation workflow. Nothing is automatically merged or deleted. Overlapping roles and future dates are review suggestions, since parallel or planned work can be valid. Year-only dates are compared conservatively; future certificate expiry is accepted.

Migration `20260929100000_profile_cleanup.sql` stores each user's ignored findings under RLS. A dismissal stores only a SHA-256 digest of a canonical snapshot of the affected records, so editing those records makes the finding visible again; unrelated edits and record reordering do not. Show ignored suggestions allows restoring a dismissal. Failed preference saves leave the finding visible and display an error. Certificates and hobbies are not required for completeness.
