# Engineering Handoff: Career Studio

## Current Architecture

Career Studio is a production Next.js 16.3.4 (App Router) + React 19 + TypeScript
application deployed on Google Cloud Run (`europe-west1`, `https://careerstudio.botsify.app`)
backed by Supabase Auth & Postgres, Gemini / multi-provider AI routing, Stripe
Checkout, Resend transactional email, and a companion browser extension
(`extension/`, live on Microsoft Edge; Chrome & Firefox in review).

Browser `localStorage` is **not** used as the data store (only ephemeral UI
preferences and interrupted-save recovery live locally). All career,
application, recruiter, calendar, points, and support data persists in Supabase
Postgres across 75 SQL migrations in `supabase/migrations/`.

## Source Map

| Path | Responsibility |
| --- | --- |
| `app/` | App Router pages (`/`, `/login`, `/points`, `/support`, `/privacy/*`, `/terms`, `/recruiter/*`, `/admin/*`, `/ai-routing`, `/cv/[token]`, `/p/[token]`, `/book/[token]`, `/jobs/[token]`), Server Actions (`app/actions/`), and 48 Route Handlers (`app/api/`) |
| `components/` | Client & shared UI components (candidate workspace, document studio, library, calendar, recruiter portal, admin consoles, Help Center + AI assistant, Stripe wallet) |
| `hooks/` | Workspace navigation (`use-workspace-navigation.ts`), ordered save queue (`use-career-sync.ts`), calendar feeds |
| `lib/career/` | Domain types, row mapping, zod validation, pre-export checks, tracker, sharing, ATS/Word export |
| `lib/ai/` | Provider controller (`controller.ts`), engine (`engine.ts`), schemas, routing & load balancing, budget controls, Gemini key failover |
| `lib/points/` | Points catalog, packs & promos, server RPC helpers (`server.ts` / `pointsDb()`) |
| `lib/voice/` | Audio duration/billing, transcription adapters, local recovery |
| `lib/stripe.ts`, `lib/email.ts`, `lib/email-notifications.ts`, `lib/extensions.ts`, `lib/support-faq.ts` | Payments, Resend emails, unified extension store metadata, bilingual Help Center KB |
| `supabase/migrations/` | 75 Postgres migrations (RLS, transactional RPCs, points, Stripe, recruiter, privacy/deletion, communications) |
| `extension/` | Manifest V3 browser extension (Edge/Chrome & Firefox) + store assets |
| `scripts/` | Cross-platform test runner (`run-tests.mjs`), public build validator, Cloud Run deploy scripts |
| `tests/` | 356 unit tests (`*.test.ts`, `*.test.mjs`) + 33 SQL integration tests (`*.integration.sql`) |

## Security Boundaries

- **User data:** Authenticated Supabase session + Postgres RLS + Zod validation in Server Actions and Route Handlers.
- **Server-only `SUPABASE_SERVICE_ROLE_KEY`:** Used only on the server via `pointsDb()` (`lib/points/server.ts`) and `lib/email-notifications.ts` for points/Stripe fulfillment, admin consoles (all enforcing `pointsSession().admin`), AI routing/budgeting, showcase analytics (HMAC-signed tickets), account enrollment (`/auth/callback`), and scheduled archive expiration (`timingSafeEqual`).
- **Mutations:** Protected by `checkOrigin(request)` and `accountAccess()` suspension checks.

## Verification & CI

```sh
pnpm install --frozen-lockfile
pnpm lint       # ESLint (0 errors)
pnpm typecheck  # next typegen && tsc --noEmit
pnpm test       # runs all 356 unit tests via scripts/run-tests.mjs
pnpm build
```

`cloudbuild.yaml` runs `npm run lint`, `npm run typecheck`, and `npm test` in
the `verify` step before building and pushing the standalone Docker image.

## Remaining Engineering Backlog (P2 / P3)

1. **Split `components/career-workspace.tsx`** (~5,500 lines) by domain view (Profile, Studio, History, Settings) with shared context/reducer.
2. **Split `lib/i18n.ts`** (~128 KB) per locale so the browser only downloads the active language.
3. **Production migration audit:** Verify applied migrations in Supabase (`select version, name from supabase_migrations.schema_migrations order by version desc;`) or via `pnpm db:push:dry` with an authorized owner CLI session.
4. **End-to-end Playwright suite** for critical flows (Google OAuth, CV import, AI fit/CV/letter, sharing, booking, Stripe checkout).
5. **Close remaining GDPR items** tracked in [RGPD-A-COMPLETER.md](./RGPD-A-COMPLETER.md) before broad commercial launch.
