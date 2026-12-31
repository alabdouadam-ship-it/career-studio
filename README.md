# Career Studio

A Next.js App Router platform for candidates, recruiters, and administrators:
structured career profiles, honest AI job-fit analysis, tailored ATS CVs and
motivation letters (PDF & Word `.docx`), interview preparation, application
tracking, booking calendars, revocable public showcases, points & Stripe
checkout, an admin console, and a companion browser extension (Edge, Chrome,
Firefox).

The application runs on **Next.js 16.3.4 App Router**, React 19.2.6, and
TypeScript, deployed as a standalone container on **Google Cloud Run
(`europe-west1`)** with **Supabase Auth & Postgres**.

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
pnpm test
pnpm build
pnpm start
```

`pnpm test` runs `scripts/run-tests.mjs`, which discovers and executes all
`*.test.ts` and `*.test.mjs` unit test suites under `tests/` (356 unit tests).
`cloudbuild.yaml` runs `npm run lint`, `npm run typecheck`, and `npm test` in a
pre-build verification step before building and pushing the production Docker
image to Artifact Registry.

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

## Current limits & compliance

- Original uploaded CV files are never stored; only extracted text is saved.
  Image-only (scanned) PDFs are not processed by OCR yet.
- JSON profile export and self-service account deletion (`/privacy/rights`) are
  implemented; automated purge execution is gated behind
  `ACCOUNT_PURGE_ENABLED=true`.
- Admin management consoles (`/admin/*` and `/ai-routing`) manage AI budgets,
  quotas, Gemini key failover, point packs, launch promos, site announcements,
  support tickets, registration gating, and account access.
- Remaining pre-launch GDPR checklist items (AI provider DPAs, retention
  schedule sign-off) are tracked in [RGPD-A-COMPLETER.md](./RGPD-A-COMPLETER.md).

## Database & security boundaries

Career data lives in Supabase Postgres (`supabase/migrations/`, 75 SQL
migrations). Every user table enforces Row Level Security (RLS), and anonymous
access is revoked. Multi-record changes and financial operations run inside
transactional Postgres RPCs with optimistic concurrency checks.

- **User-scoped requests** (profile, experiences, applications, history,
  tracker, shared CV management) use the publishable key and the signed-in
  user's Supabase session so RLS applies directly.
- **Server-only `SUPABASE_SERVICE_ROLE_KEY` paths** are strictly confined to
  server code and never exposed to the browser. They are used via
  `lib/points/server.ts` (`pointsDb()`), `lib/email-notifications.ts`,
  `app/api/showcase-audience/route.ts`, `app/auth/callback/route.ts`, and
  `app/api/internal/purge-archives/route.ts` for points/Stripe fulfillment,
  admin consoles, AI routing/budgeting, transactional emails, public showcase
  analytics, account enrollment, and scheduled archive expiration. Every route
  enforces explicit guards (`pointsSession()` + `.admin` for admin routes,
  `accountAccess()` suspension checks, `checkOrigin()` on mutations, HMAC-SHA256
  signatures for Stripe webhooks and audience tickets, or `timingSafeEqual`
  bearer tokens for internal cron jobs).

Apply schema changes with the pinned Supabase CLI (using an authorized project
owner account):

```sh
pnpm db:login      # opens the browser to authorize the CLI
pnpm db:link       # links project qkdefxsbthsqqoqkwoln; asks for the database password
pnpm db:push:dry   # shows pending migrations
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

- `pnpm lint`: passes with 0 errors.
- `pnpm typecheck`: `next typegen && tsc --noEmit` passes with 0 errors.
- `pnpm test`: all 356 unit tests across `tests/*.test.{ts,mjs}` pass.
- `tests/*.integration.sql`: 33 SQL integration test files cover RLS, RPCs,
  points, deletion, recruiter, and support flows.
- Cloud Build (`cloudbuild.yaml`) runs `lint`, `typecheck`, and `test` before
  building the standalone Docker image for Cloud Run.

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

### Voice-assisted experience entry

On Experience, "Décrire à voix haute" lets users describe one job out loud (or type
it). Before recording, the dialog names the service that receives the audio. While
recording it shows a pulsing indicator, the elapsed time against the limit, and
Stop / Cancel buttons. The transcript is editable; AI then proposes the experience
and its skills (marked as already in the profile or new), which the user reviews and
can deselect before continuing in the normal experience form. Nothing is saved until
that form is saved. Configuration and retention details: see `AI_SETUP.md`.

Migration `supabase/migrations/20260930090000_voice_usage.sql` adds the `voice_usage`
table (seconds and time only, no audio or text) and the `claim_voice_seconds` /
`release_voice_seconds` functions used for the daily limit. It only creates new
objects: existing profiles, applications, history, and tracking data are unchanged.
Apply it with:

```sh
npx --yes supabase@2.118.0 db push
```

using a Supabase account with access to the project, or paste the file into the
project's SQL Editor and run it once. `npx --yes supabase@2.118.0 migration list`
then shows `20260930090000` on both sides. Until it is applied, recording returns
"La saisie vocale nécessite la dernière migration de la base de données" and typing
a description still works.


### Shared CV links

The studio's **Share my CV / Partager mon CV** button and the sidebar's **My sharing
links / Mes liens de partage** open the sharing dialog. Choose general or tailored
CV, contact fields and sections, inspect the preview, then create a link. Sharing
stores a snapshot: subsequent profile edits do not change it. Replace a selected
version explicitly to keep its URL, or deactivate its link. Deactivation prevents
new reads; already opened pages or downloaded PDFs cannot be recalled.

Apply `supabase/migrations/20261001090000_shared_cvs.sql` with `npm run db:push`
after checking `npm run db:push:dry` for other pending migrations. Alternatively,
run that SQL file once in the project's Supabase SQL Editor with an authorized
account. No additional environment key is required. The CLI returned a project
permissions error (403) during implementation, so this migration was not applied.

The public `/cv/[token]` route requires no account. A 256-bit random token grants
access to the selected snapshot through a narrowly scoped RPC; owner management
uses authentication and RLS. The public page omits private notes, raw imports,
internal record IDs, and application history. It requests no search indexing and
no caching. Anyone receiving or forwarding the link can view it. Review free-text
descriptions for contact details that section toggles cannot redact.

The PDF button opens the browser print dialog: choose **Save as PDF**. It renders
the same snapshot using the studio's existing CV print layout. Localhost links are
only usable on the local machine; deploy on a public HTTPS domain for recruiters.
Links are generated from the site's current origin.


Sharing also supports **CV only**, **Motivation letter only**, and **CV and
motivation letter**, selected through **Share documents / Partager les documents**.
The letter is copied from the current application's edited letter text, with an
outdated-content warning where appropriate. Its recipient and free-text contact
details must be reviewed in the preview. Letter-only snapshots discard all CV
sections and retain only name and selected header contact details. Combined PDF
output starts the letter on a new page. Existing CV links default to CV-only;
the existing JSON snapshot table needs no additional migration for this extension.


### Version history and restoration

Apply `supabase/migrations/20261002090000_document_versions.sql`. The sidebar's
**Version history / Historique des versions** lists successful saved states with
category filters, pagination and selected/current text comparison. Restoration
requires all local save queues to be settled, asks for confirmation, then reloads
the saved workspace. A row fingerprint checked under a database row lock rejects
restoration when the preview is stale. Other tabs should refresh after restoration
before continuing to edit; normal autosave retains its existing concurrency rules.

Scope: personal profile fields, experience **description only**, and an
application's tailored CV, letter, generation fingerprints, CV layout/theme and
LinkedIn QR setting. Experience skills and dates, job details, application tracking,
source profile records and published snapshots are not restored with documents.
A restored tailored CV uses the current source profile and can be marked outdated.
This is saved-content versioning, not an exact historical PDF archive or a recycle
bin. It starts at activation; the first change also captures the previous stored
state. There is no reconstruction of edits made before activation or never saved.

Database triggers capture changes in the same transaction as successful saves,
ignore unrelated/identical changes, keep the latest 50 states per item and preserve
the state replaced by restoration. Deleting a record removes its versions;
clear-all and account deletion erase history too. RLS isolates owners, anonymous
access is denied, and clients cannot insert or alter saved snapshots.

Database integration test: on a **disposable empty local PostgreSQL database**,
run `tests/version-db-bootstrap.sql`, apply all migrations in filename order,
then run `tests/version-history.integration.sql` with psql `ON_ERROR_STOP=1`.
The test transaction rolls back and exercises ownership, stale previews, rejected
writes, restoration, retention, deletion and clear-all. Never run the bootstrap
against Supabase or an existing database.

### AI information to confirm

Provider-independent prompts distinguish supported reformulations from uncertain
facts, preserving negations and attribution and forbidding invented skills,
responsibilities, achievements and metrics. Optional confirmation questions are
stored with tailored CVs and shown separately from CV content; experience review
uses its questions, and voice structuring/contextualization expose their questions.
Letter drafts use explicit `[À confirmer : question]` / `[To confirm: question]`
markers. These remain in editable draft text until the owner resolves them.
Pre-export checks and sharing preview warn about outstanding questions. These
checks do not prove that all generated claims are true; human review remains
necessary. Existing saved documents are accepted without new question fields.


### Application reminders

An application's tracker now holds one optional next action (up to 500 characters),
a calendar date and a completion checkbox. Save it with **Save notes and reminder**;
recording a status also saves these fields. Clearing both action/date and saving
removes it. Completion does not change the application's status. Changing the date
postpones the reminder; uncheck completion when scheduling a new action.

The overview and Applications page show pending reminders in date order, with
Overdue / Today / Upcoming / Completed filters and links back to the tracker.
Dates use the viewer's local calendar day; classification refreshes every minute
and when the window regains focus. Completed reminders remain available under
Completed. No email, browser push, or operating-system notification is dispatched.

Migration `20261003090000_application_reminders.sql` adds a nullable JSON reminder
to the owner-protected tracking row and extends its transactional, revision-checked
save RPC. Older payloads that omit reminder preserve the existing value. Invalid
reminders roll back the whole save, including revision/status changes. Deleting
an application deletes its reminder through the existing cascading foreign key.
`tests/reminders.integration.sql` validates this on the disposable local database
setup documented above. Run it with psql `ON_ERROR_STOP=1` after all migrations.


### Calendar and recruiter invitations

Apply `supabase/migrations/20261004090000_calendar.sql`. The sidebar **Calendar /
Calendrier** offers a monthly calendar and monthly list, category/state filters,
interview availability, learning and other activities. Times are entered and shown
in the viewer's browser time zone and stored as timestamptz instants; invalid local
clock times are rejected. An activity spans at most 24 hours. Availability can be
an exact start with a duration, or a range with starts every 15 minutes; durations
are 15–240 minutes. Private activities block interview booking. The owner can also
record manual interviews, with person and company required and other details optional.

Invitations keep a stable random link through editing, expiry extensions,
deactivation and reactivation. Configuration includes all or selected availability,
total interview quota, simultaneous active quota, optional owner approval and
notice (default four hours, 0–720 allowed). Cancellation/decline frees quota;
rescheduling retains the same booking and its history. Pending requests count
against quotas but don't hold time. Acceptance rechecks availability atomically.
Past confirmed/completed appointments consume total but not active quota. Existing
appointments survive quota reductions or invitation deactivation. Inactive/expired
invitations allow viewing and timely cancellation, but no new booking or move.
The owner can bypass notice periods when managing appointments, but not conflicts.
Editing/deleting availability with pending/confirmed linked interviews is refused;
move/cancel those interviews first. Owner moves can be outside offered availability.

An invitation detail shows all linked interviews and move/cancel history. **Replace
link** is a separate confirmed action: it revokes the old token but preserves all
appointments. This is a capability link: anyone possessing it can see and manage
that invitation's appointments. There is no email verification, sign-in requirement,
email dispatch or push notification for recruiters. Owner confirmation is opt-in.
Recipients must keep the link and refresh it to see changes. Personal activities,
private notes and other invitations' bookings are never returned to the recruiter.

Server RPCs serialize mutations per calendar owner, enforce timing and quotas,
reject stale booking edits and limit recruiter mutations (including rejected ones)
to 20 per invitation per ten minutes. This is not an internet-wide IP-based abuse
service. Browser booking request IDs are stable across retries. Direct writes to
calendar tables and internal helpers are not granted to public API roles. RLS
protects owner reads. Clear-all/account deletion removes the calendar too. The
public `/book/[token]` route disables indexing, caching and referrer forwarding.
No private calendar data is included in shared CV snapshots.

The public page exposes available starts for the next 365 days, capped at 1500 per
read. Localhost links require public HTTPS deployment before external recruiters
can use them. The migration could not be applied from this session: Supabase CLI
returned a permissions error (403). Run it through an authorized Supabase account
or the SQL Editor, after checking other pending migrations with `npm run db:push:dry`.

Validation: `tests/calendar.test.ts` is part of npm test. On the disposable local
PostgreSQL setup described above, `tests/calendar.integration.sql` covers privacy,
quotas, fixed/range times, notice, approval conflicts, stable/rotated links, ownership,
rate limits and clear-all. `python tests/calendar-concurrency.py` uses two real
connections on localhost:55439 to assert that simultaneous booking and quota
requests cannot both succeed. These database tests use synthetic data only.
