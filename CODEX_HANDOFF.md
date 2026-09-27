# Codex handoff: Career Studio

## Database update (latest)

Career data now lives in Supabase, not `localStorage`. Read the Database section
of README.md first. Key files:

| File | Responsibility |
| --- | --- |
| `supabase/migrations/20260927210000_career_data.sql` | Tables, RLS policies, `save_career_records`, `clear_career_data` |
| `lib/career/types.ts` | Domain types (`CareerData`, records, `CareerChanges`) |
| `lib/career/rows.ts` | Row → app mapping, zod validation of changes, RPC payload |
| `lib/career/changes.ts` | Builds change batches (records, experience skills, deletions) |
| `lib/career/applications.ts` | Application model, row mapping, validation |
| `lib/career/server.ts` | Server-side loading for `app/page.tsx` |
| `app/actions/career.ts`, `app/actions/applications.ts` | Server Actions for all writes |
| `hooks/use-career-sync.ts` | Ordered save queue, debounce, retry, unsaved-changes warning |
| `components/career-workspace.tsx` | UI; still large, still worth splitting |

Record IDs are UUIDs generated in the browser (`lib/career/ids.ts`). Every
record has `notes` (CV text about that item) and `source_import_id`. Draft
freshness uses fingerprints stored on the application. The JSON download is an
export only; restore is postponed. Item 3 and 5 below are resolved; item 1 (PDF
lines), 2 (print selection), and 6 (AI generation) were addressed earlier.

## Current development status

The source now includes Kiro's structured AI extraction, tailored CV editor,
document instructions, semantic job-match reports, Google account display and
profile prefilling, PDF line reconstruction, mobile navigation improvements,
and colour-swatch interface theme controls. Preserve those implementations.
Tests cover AI responses, text extraction, and account identity normalization.

French is the default UI language; English is selectable. Preferences are in
browser cookies, read by the root layout before rendering. The shared dictionary
is lib/i18n.ts; components/preferences.tsx owns the controls and client state.
App colours use separate theme variables from printed CV/letter colours.
Dynamic counts, dialog close labels, and page metadata are also localized.
Earlier migration notes below describe the original prototype, not all current
features. See README.md and the implementation for the current AI workflows.

## Authentication update

AI update: lib/ai/controller.ts is the server-only provider-routing entry point.
See AI_SETUP.md for environment configuration, adapter tests, supported text
tasks, and current limits. The first UI integration is reviewed letter suggestions.
The Google sign-in button now uses Google's official icon asset.

Google-only Supabase authentication has been added. See GOOGLE_AUTH_SETUP.md
for required external configuration. app/page.tsx now verifies the session;
the original client workspace is in components/career-workspace.tsx. Login,
OAuth callback, and sign-out live under app/login and app/auth; proxy.ts refreshes
session cookies. Browser career data is scoped by authenticated user ID.
The migration notes below describe the original handoff; accounts now use
Supabase Auth, but career data, roles, and cloud storage remain unimplemented.

## Goal and scope

Build a website where a user can enter their career history or import a CV,
review extracted facts, and generate a general CV, a job-specific CV, a
motivation letter, or both. Support different document themes and structures.
Experience, education, skills, certificates, and diplomas belong to a reusable
career profile. A Flutter client is a possible later extension and is outside
the current scope.

The user's framework choice is **standard Next.js**. This project now uses the
official Next.js runtime and App Router. Continue developing this project with
Next.js and React.

## What this migration changed

- Replaced framework-wrapper scripts with `next dev`, `next build`, and
  `next start`.
- Removed Vinext, Vite, Cloudflare/Wrangler runtime dependencies, hosting
  identity, and unused D1/auth scaffolding from this export.
- Removed Cloudflare-specific TypeScript types and preview metadata.
- Regenerated the pnpm lockfile for the portable dependency graph.
- Added an install hook that copies the PDF.js worker matching the installed
  browser library.
- Changed the sidebar label to "Local workspace" to describe its storage.
- Preserved the existing application interface and generation behavior.

This archive is a standalone source handoff. It has no deployment credentials,
user-uploaded CVs, or browser-stored career data.

## Source map

| File | Responsibility |
| --- | --- |
| `app/page.tsx` | Client-side workspace, data types, forms, import, matching, letter generation, document rendering, backup/restore |
| `app/layout.tsx` | Root App Router layout and metadata |
| `app/globals.css` | Application layout, responsive styles, document themes and print rules |
| `components/ui/` | Reusable shadcn/Radix component catalog |
| `lib/utils.ts` | Shared CSS class utility |
| `hooks/use-mobile.ts` | Responsive hook used by the component catalog |
| `scripts/copy-pdf-worker.mjs` | Copies the installed PDF.js worker to `public/` |
| `next.config.ts` | Standard Next.js configuration |
| `pnpm-lock.yaml` | Exact dependency resolution |

The main page is intentionally carried over from the prototype and is large.
Separate the domain types, parsing/generation functions, views, forms, and
document templates before adding substantial backend features.

## Data and behavior

`CareerData` contains `profile`, `experiences`, `education`, `skills`,
`credentials`, `importedText`, and `importedFileName`. Records have string IDs.
The local storage key is `career-studio-workspace-v1`. Backups use the envelope
`{ "format": "career-studio-backup-v1", "workspace": ... }`.

`handleImport` loads PDF.js or Mammoth in the browser and passes the text to
`parseResumeText`. Parsing recognizes a limited set of English and French
section headings, years/date ranges, contact details, and separated skill
names. The import dialog lets users choose sections before adding suggestions.
The original uploaded file is not retained; its extracted text is retained.

`getExperienceScore` counts words shared with the job offer. The preview sorts
experience by this score, preserving entry order when scores tie. Without an
offer all scores are zero. It does not perform semantic matching or rewrite
the CV. `makeLetter` assembles a template from profile fields and matching
terms. No external model or API is called.

`ResumeDocument` and `LetterDocument` render the printable documents.
`printDocuments` selects the output mode and opens the browser print dialog.
There is no server PDF generator or DOCX export.

## Known issues and next work

1. **Import accuracy:** PDF text currently joins text items with spaces per
   page, losing line breaks needed by the section parser. Preserve text-item
   line boundaries/positions, handle columns, and validate extraction against
   representative CVs. Scanned documents need a separate OCR path. The regex
   parser can misidentify names, phone numbers, and entry boundaries.
2. **Print selection:** The dedicated "CV PDF" button can be used when the CV
   output toggle is off, while the print tree only includes selected outputs.
   Align the button state or rendered print tree with the explicit print mode.
   Test CV only, letter only, both, and long documents in print preview.
3. **Import duplication:** Appending the entire imported text is enabled by
   default. This may repeat structured items. Decide a better default and
   separate unparsed content from accepted profile facts.
4. **Validation:** `normalizeWorkspace` validates only top-level shapes.
   Validate nested fields and backup format/version before restoring. Add
   import size limits for JSON backups and a migration strategy for saved data.
5. **Persistence:** Only the career profile persists. Save document options,
   target offers, edited letters, and generated versions if those must survive
   a reload. Add user accounts and database-backed ownership for a multi-user
   service; browser localStorage is not an account system.
6. **AI generation:** Add server-side model calls for structured extraction
   and offer-specific wording when ready. Validate structured results, retain
   provenance to confirmed profile facts, and let the user review changes.
   Never invent experience, qualifications, or achievements. Keep provider
   credentials on the server.
7. **Backend and mobile:** Define career-profile and document services behind
   Next.js Route Handlers if a future Flutter client needs the same API. A
   database, authentication provider, model provider, file storage, and hosting
   service have not yet been selected or implemented in this export.
8. **Quality checks:** Add focused tests for parsers, backup validation, matching,
   and generation as those modules are extracted. Add browser coverage for
   editing, import review, persistence, and print selection. Check keyboard
   navigation, mobile layouts, and document page breaks with real examples.

## Run and validate

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Before handing back changes:

```sh
pnpm lint
pnpm typecheck
pnpm build
```

The handoff passed those checks under Node.js 24.19.0 and pnpm 11.25.0. A
production HTTP smoke check also passed for the page and its assets. There is
currently no automated browser or domain test suite. The build check does not
establish CV extraction accuracy or print layout quality.

## Suggested first Codex task

Read README.md and CODEX_HANDOFF.md, run the project, and keep standard Next.js.
First extract domain types and pure parsing/generation functions from
app/page.tsx. Fix PDF line preservation, backup validation, and print selection
with focused tests, preserving the current interface. Then propose the backend
and AI implementation needed for saved user profiles, reviewed CV extraction,
and job-specific CV/letter generation.
