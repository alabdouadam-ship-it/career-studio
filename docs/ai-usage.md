# AI usage limits

Apply migration `20261009120000_ai_user_budget.sql` before using AI generation.
If usage protection is unavailable, the server refuses to call the provider.

Each account has a rolling 24-hour allowance of 50 provider attempts and
100,000 reserved output tokens. Every retry and fallback model counts. Failed
or cancelled calls keep their reservation: providers may already have performed
billable work. This is a conservative usage allowance, not a billing report or
a euro spending limit. Transcription keeps its separate existing voice quota.

An administrator can change the defaults in Supabase's SQL editor:

```sql
update public.ai_budget_policy
set daily_attempts = 50, daily_output_tokens = 100000
where id = true;
```

Browser users cannot read or edit the policy or usage counters. Usage belongs to
the authenticated account, with database locking for concurrent attempts.
Counters are independent of document deletion; deleting a document does not
restore an allowance. Account deletion removes its counters.

Output defaults by task: application naming 512; letter, job analysis and
experience review 4096; voice experience structuring 8192; contextualization
and CV rewriting 16384; CV extraction 32768. `AI_MAX_OUTPUT_TOKENS` scales these
defaults from a base of 4096. Exact per-task values can be configured with
`AI_MAX_OUTPUT_TOKENS_<TASK>`, for example
`AI_MAX_OUTPUT_TOKENS_EXTRACT_PROFILE=16384`. Allowed values: 256–32768.
Choose values supported by the configured provider/model.

The combined AI context remains limited to 60,000 characters; the offer input
accepts up to 30,000. Oversized contexts are rejected with an explicit message.
Failed document generation keeps the previous documents, without inserting a
template. Cancellation is propagated to the provider connection and prevents
further retries; it cannot undo work already processed by the provider.
