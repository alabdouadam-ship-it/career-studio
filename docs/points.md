# Points wallet

## Deployment

1. Apply `20261011090000_points_wallet.sql` using `npm run db:push:dry`, then `npm run db:push`.
2. Configure `SUPABASE_SERVICE_ROLE_KEY` **on the server only**. Never use a `NEXT_PUBLIC_` prefix. The public Supabase key is not enough to credit/debit points.
3. Give the owner `app_metadata.role = "admin"` using the Supabase admin API/dashboard. User-editable metadata does not grant administration rights.
4. Inspect `/points`, including pricing and packs. `POINTS_ENABLED` is absent/false by default; AI continues without point charges while preparing deployment.
5. Set `POINTS_ENABLED=true` and restart/redeploy to require points. If the database or privileged client is unavailable, billable requests fail closed.

No payment provider or fake purchase is implemented. Packs are USD 5/10/20 for 200/500/1100 points, with disabled Coming soon buttons. Administrators can grant points with an audited reason and unique reference.

## Rules

Each user's first wallet visit grants the welcome lot once (including existing accounts). Initial defaults: 100 points, 90 days. Set up the service shortly before launching: welcome expiry starts at the actual grant, not later activation. Existing lots retain their expiration and new grants use current policy. Account deletion cascades; deleting career documents does not clear this ledger. Clearing all career data erases saved AI result payloads and releases in-flight reservations, while preserving point balances and history.

The trusted server chooses the action. It verifies the accepted integer price and hashes the validated request. An operation UUID is scoped to the owner, action and request hash. Failed requests may retry at the accepted price; completed requests return their saved result without another debit. Technical model retries share one reservation. Intentional new generation receives a new operation UUID. Browser retry identifiers persist in sessionStorage, namespaced by user; the wallet offers durable result recovery after closing the tab.

Lots are consumed earliest expiry first under an account advisory lock. Reserving removes spendable points. A successful result is stored atomically with its consumption entry. Failed calls release the reservation; expired lots are never revived. A 30-minute abandoned lease is reconciled on the next wallet/request access. Expiry is enforced by database time on every access, so no cron is required for correctness. Historical timestamps for expiration entries are the reconciliation time; the lot's exact expiry remains recorded separately.

Audio: each recording (maximum five minutes) costs the transcription price, including contextualization. Structuring costs the text-experience price, so defaults are 5 + 5 = 10. Extra recordings cost another transcription charge and are announced in the dialog. A transcription result survives later structuring failure. Text-only experience entry costs 5. Regenerating the same successful experience request costs 3; a changed source is a new 5-point preparation. AI review costs 3 and starts only after explicit user action. Opening the mic and manual edits are free.

Daily AI attempt and voice quotas remain separate abuse protections. Provider calls that fail can still cost the owner; no points are charged for failed user operations. Results are recoverable via `/points`; raw audio is never stored by this feature.

## Validation

Run `tests/points.integration.sql` against an isolated PostgreSQL/Supabase database with this migration installed. Tests run in a rollback transaction and exercise welcome idempotency, earliest expiry, double calls, result recovery, failed calls, expiration, stale reservations, insufficient funds and direct-client denial. Never run scratch bootstrap SQL against production.

Before enabling: smoke test the live deployment with an admin grant, a successful text call, insufficient balance and one short audio. Real paid-provider calls are not part of automated tests.
