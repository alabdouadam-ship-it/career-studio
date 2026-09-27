# Shared AI controller

Browser features call requestAI({ task, context }) in lib/ai/client.ts.
The authenticated POST /api/ai endpoint validates requests, then calls
generateAI(request, { userId }). The controller selects server configuration
and delegates to a provider adapter. Browser responses are always
{ data: { text } } or { error: { code, message } }; provider identity, keys,
and raw upstream errors are not exposed by the endpoint.

## Configuration

Set AI_PROVIDER and AI_MODEL in .env.local (or your hosting environment).
Use an exact text-generation model ID supported by the selected provider.
Set the corresponding key:

| AI_PROVIDER | Key |
| --- | --- |
| openai | OPENAI_API_KEY |
| anthropic | ANTHROPIC_API_KEY |
| openrouter | OPENROUTER_API_KEY |
| gemini | GEMINI_API_KEY |
| compatible | AI_COMPATIBLE_API_KEY |

For compatible, also supply an HTTPS AI_COMPATIBLE_BASE_URL including the
API version prefix (for example https://provider.example/v1). This adapter
requires the chat-completions request/response protocol. It does not make an
arbitrary API compatible. Only an operator may configure trusted endpoints.
Anthropic multi-workspace keys can also set ANTHROPIC_WORKSPACE_ID.

AI_MAX_OUTPUT_TOKENS defaults to 4096; AI_TIMEOUT_MS defaults to 60000.
Restart the development server after changing configuration. Never prefix AI
keys with NEXT_PUBLIC_. Your existing .env.local has not been modified.

No model is selected automatically and no cross-provider fallback occurs.
Missing configuration returns not_configured. Unavailable/unsupported models,
refusals, truncation, malformed output, timeouts, and provider errors produce
safe errors; existing user drafts remain unchanged. Model quality and context
limits still differ: validate the specific model before enabling it for users.

## Connected features

CV import (extract_profile). The browser reads selectable text with PDF.js,
Mammoth, or the TXT reader (lib/document-text.ts). Images are never analyzed:
a file with too little selectable text (scanned or photographed CV) is
rejected as not suited, and image-only PDF pages are counted and ignored.
Only the extracted text (first 55,000 characters) is sent; the AI returns JSON
that sorts facts into profile, experiences, education, skills (with
categories such as Technologies or Languages), and credentials. The user
reviews and selects sections before anything is added; every record stays
editable. If AI is unavailable or its output is unusable, the rule-based
heading/date parser is used and the dialog says so.

Job-specific CV (rewrite_cv). With a job title or offer, the AI returns JSON:
a title, summary, experience ids in relevance order with reworded
descriptions, and profile skill names. The browser keeps only ids and skills
that exist in the profile; roles, employers, and dates are always rendered from
the profile. The tailored CV can be edited (wording, order, hidden entries,
skills) or reverted to the general CV. Without a job target, the general CV is
used without AI.

Motivation letter (generate_letter). Generated straight into the editable
letter draft. If AI fails, the previous template letter is produced and a
notice explains why.

Owner instructions. Each document has an optional "vision" field sent as
instructions (max 3,000 characters). The prompt lets them steer tone,
emphasis, length, structure, and omissions, never facts. They are ignored for
extraction, and data cannot impersonate the instruction block.

Job match (analyze_job). Create documents → Analyze my match. The AI compares
profile facts with the offer by meaning, not shared words, and returns JSON: a
0–100 assessed-fit score (never a hiring probability), a verdict (apply,
prepare_then_apply, not_recommended), a summary, strengths with evidence from
the profile, gaps marked required or preferred with advice, and a
recommendation. The prompt treats details missing from the profile as unknown
rather than lacking, and ignores protected characteristics. The report opens in
the Match report tab and is marked outdated when the profile or offer changes.
Word-overlap ranking is no longer used for the CV or the experience list; it
only remains inside the offline template letter fallback.

Structured tasks are validated on the server (lib/ai/schemas.ts) before the
endpoint answers; malformed JSON becomes invalid_response. Long CVs may need a
larger AI_MAX_OUTPUT_TOKENS (8192 or more) for complete extraction JSON.

## Future routing and controls

generateAI is the single place to introduce task/user-based routing. Load roles
and preferences from a trusted database there; never accept a browser role or
model override. An admin configuration page can later replace environment-based
selection without changing frontend callers. No admin configuration UI yet.

The endpoint requires a valid Supabase user and matching Origin, limits incoming
body size, and does not cache requests. Before public paid usage, add durable
per-user quotas, concurrency limits, and usage accounting. There are currently
no distributed usage limits or AI history tables. Anonymous here means hidden
provider selection, not unauthenticated access or anonymized personal data.

## Validation

npm run test covers the AI engine and document text extraction. npm run test:ai exercises all adapters with synthetic responses (no API charges),
configuration, input validation, refusals, truncation, and sanitized errors.
Real-provider smoke tests require a configured model and key.

References:
- https://developers.openai.com/api/docs/guides/text
- https://platform.claude.com/docs/en/api/overview
- https://openrouter.ai/docs/api/reference/overview
- https://ai.google.dev/api/generate-content

Google icon source: https://developers.google.com/static/identity/images/g-logo.png
Brand guidance: https://developers.google.com/identity/branding-guidelines
