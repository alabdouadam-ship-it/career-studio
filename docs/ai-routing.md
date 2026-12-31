# Multiple credentials and AI load balancing

## Enable safely

1. Apply `20261012090000_ai_load_balancing.sql` (`npm run db:push:dry`, then `npm run db:push`).
2. Configure the server-only `SUPABASE_SERVICE_ROLE_KEY`, as for points, and give the administrator trusted `app_metadata.role = "admin"`.
3. Add secrets in server environment variables, e.g. `AI_KEY_GEMINI_A`, `AI_KEY_GEMINI_B`, `AI_KEY_GEMINI_C`, `AI_KEY_OPENAI_A`. Never prefix them with `NEXT_PUBLIC_`. Existing legacy keys can keep their current variables; for pool routing copy their value into the referenced `AI_KEY_*` variable. Do not put secret values in the JSON editor.
4. Open `/ai-routing` (also linked in `/points` administration). Load the example, replace the models and quotas with the actual values from your provider dashboards, and save. Example quotas are illustrations, not a promise of capacity or current paid-tier limits.
5. Check that each intended credential shows Ready. The JSON editor configures groups, credentials, targets, weights, priorities, timeouts and task eligibility. `enabled:false` disables a credential or target.
6. Set `AI_ROUTING_ENABLED=true`, restart/redeploy and test a short text request and a short recording. Until enabled, existing single-key configuration and fallback behavior remain in effect. Enabling routing with missing database configuration fails closed; it never silently calls the old key outside the global limiter.

Points activation remains independent. The point reservation wraps the entire action; changing a key/model/provider does not add a point charge. The owner can still incur provider costs on failed attempts.

## Launch configuration review (2026-10-03)

The administration page now shows saved configuration coverage for every text task and transcription, without calling providers. This is a configuration diagnostic, not a live credential, quota, quality or billing check. It ignores temporary cooldowns, which have their own section. An alternative requires more than one configured provider and an attempt ceiling above one; availability still depends on shared quotas, cooldowns and the deadline. Unsaved JSON changes are not included.

An optional `maxOutputTokens` (256–32768) on each text target caps its response length. The effective ceiling is the smaller of the task allowance and target ceiling. Both the shared capacity reservation and outgoing request use that value. Omitting it preserves existing behavior. Lower ceilings can truncate large CVs/imports; validate quality before lowering them. Audio does not use this field. This is not a dollar budget.

### Adding a less expensive compatible provider

No provider is automatically activated. For an API that supports the existing OpenAI-compatible chat-completions adapter:

1. Obtain its documented HTTPS API base URL, exact model identifier, key, output limits, quotas and prices. A compatible text API does not imply audio support.
2. Set a server-only secret such as `AI_KEY_ECONOMY_A`.
3. Add a quota group with the actual provider/project limits.
4. Add a key with `provider: "compatible"`, `secretEnv: "AI_KEY_ECONOMY_A"` and that group.
5. Add a text target referencing that key, `provider: "compatible"`, the documented `baseUrl`, a truthful public `label`, the model, selected `tasks`, and optionally `maxOutputTokens`. Start with `enabled: false`.
6. Review provider data processing/transfer conditions and user information, then validate French/English outputs and structured responses with fictitious data before enabling. Do not assume price or quality from the word “compatible”.

This also permits a future DeepSeek setup without changing the user-facing features, subject to checking its actual API/model compatibility. The owner has not selected the provider yet. Existing credentials are not modified by this work.

### Remaining financial setup

- Owner: choose providers, activate billing, supply server secrets, specify monthly dollar budget and overflow policy.
- Financial controls now live at `/admin/budget`: manual by default, estimated offered/purchased costs, targeted pauses and opt-in automatic admission. See `docs/ai-budget.md`. Actual billed usage and invoice reconciliation remain future work; no absolute provider-invoice ceiling is guaranteed by these estimates.
- Deployment: configure secrets on the host; local environment values do not automatically transfer.

## Quota groups

A credential must reference at least one group (normally its project). A target can add model-specific or organization-wide groups. Every group is checked before allocating capacity. Two keys of the same Gemini project must share its project group. For OpenAI, model families or projects sharing an organization quota must additionally share that group. Separate keys do not automatically represent independent capacity.

`rpm`, `tpm`, `rpd` and `concurrency` are positive integer ceilings. Add an additional group when a key has its own limit. Day limits use a conservative rolling 24-hour window, not each provider's timezone reset. Text token reservations use UTF-8 input bytes plus the output ceiling; audio estimates use 32 tokens/second plus 16,000 tokens of headroom. These are admission estimates, not tokenizer measurements or invoices. Configure margins and inspect provider dashboards: different tokenization or provider reservation policies can still produce 429s.

Selection: lower `priority` first, then fewer active calls divided by `weight`, then recent requests divided by weight and oldest last use. All allocations run under a short PostgreSQL advisory lock shared by every application server. Provider execution occurs after that lock is released. Leases expire after the configured target timeout plus 15 seconds; crashed servers do not hold capacity indefinitely. Successful and failed attempts both remain in rate counters.

## Failover

The balanced path makes a single attempt per selected candidate, avoiding the legacy engine's nested retry loops. `attempts` (maximum five) and `deadlineMs` bound the dispatch loop. No long-lived user queue and no parallel duplicate provider calls are used.

- 401/403: suspend the credential for 24 hours; a healthy sibling key can be used.
- 429: suspend the candidate's quota groups, so sibling keys cannot evade the same quota. Honor `Retry-After` (seconds or HTTP date), default 60 seconds. Recognized daily/billing quota exhaustion pauses for 24 hours. Reactivate from administration after fixing the cause if earlier recovery is known.
- 5xx/network/timeout: pause the provider for 10 seconds, or its `Retry-After`; try a different provider if available.
- Missing model: pause that target for five minutes.
- Invalid structured output: pause the target for 15 seconds and try another candidate.
- Input errors/user allowance/cancellation: stop rather than cycling through paid providers.

When nothing is eligible, return a translated, short busy message and preserve input. Point reservations are released by the existing points wrapper. Partial voice success retains its existing 5+5 point rules.

## Privacy and monitoring

The audio consent description lists all configured, eligible audio providers before recording. Each route uses the existing validated provider adapter. Anthropic and OpenRouter targets are text-only; audio supports Gemini, OpenAI and configured compatible endpoints.

Administration shows credential readiness, cooldown scopes, the latest 200 attempts, durations and outcomes. Records contain IDs and capacity estimates, not profiles, recordings, keys or generated text. Retention is seven days, cleaned when admitting a request. This is operational telemetry, not a cost report. Real token usage and actual provider costs are not collected by these existing adapters.

Configuration writes use an optimistic version to reject a stale edit. Resetting a cooldown never resets usage counters. Configuring a new provider also changes which service can receive user content: review the user-facing provider description before activation.

## Verification

`tests/ai-routing.test.ts` covers configuration validation, candidate eligibility, cooldown scope, Retry-After, bounded failover, insufficient capacity and cancellation. `tests/ai-routing.integration.sql` exercises real PostgreSQL allocation, shared quotas, key distribution, a burst of 100 admissions, lease recovery and direct-client denial (transaction rolls back).

Before public launch, run real provider smoke tests and an HTTP load test on the chosen hosting plan. The synthetic burst validates capacity controls, not end-to-end latency for 100 real simultaneous generations. Streaming output and provider cost accounting are not introduced by this change.
