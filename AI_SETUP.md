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

## Voice entry (speech-to-text)

Voice entry has two separate steps:

1. Transcription. The browser records audio with MediaRecorder and posts it to
   `/api/transcribe`. The route checks the origin and the session, the audio type,
   the size (`TRANSCRIPTION_MAX_BYTES`) and the declared length
   (`TRANSCRIPTION_MAX_SECONDS`), reserves the seconds against the user's rolling
   24-hour allowance (`TRANSCRIPTION_DAILY_SECONDS`, database function
   `claim_voice_seconds`), and sends the audio to the provider configured with
   `TRANSCRIPTION_PROVIDER` (lib/voice/transcription.ts). Failed transcriptions give
   the seconds back. This does not go through the AI controller.
2. Structuring. The transcript (which the user can edit) is sent with
   `requestAI({ task: "structure_experience" })`, through `/api/ai` and
   `generateAI`, like every other AI feature. The result is validated with
   `voiceExperienceSchema`, reviewed by the user, then opened in the usual
   experience form. Nothing is saved until the user saves that form.

Providers:

| `TRANSCRIPTION_PROVIDER` | Key | Endpoint | Shown to users as |
|---|---|---|---|
| `openai` | `OPENAI_API_KEY` | `POST /v1/audio/transcriptions` (multipart) | OpenAI |
| `gemini` | `GEMINI_API_KEY` | `generateContent` with inline audio | Google (Gemini API) |
| `compatible` | `TRANSCRIPTION_COMPATIBLE_API_KEY` | `{TRANSCRIPTION_COMPATIBLE_BASE_URL}/audio/transcriptions` | `TRANSCRIPTION_COMPATIBLE_LABEL` |

`TRANSCRIPTION_MODEL` is required (for example an OpenAI transcription model, or a
Gemini model that accepts audio). Leave `TRANSCRIPTION_PROVIDER` empty to switch
recording off; users can still type a description, which is structured the same way.
A missing key or an invalid value also switches recording off rather than breaking the page.

Failures and retries. When the provider answers HTTP 5xx (overloaded) or cannot be
reached, the server tries the same model once more after 2.5 s, then
`TRANSCRIPTION_FALLBACK_MODEL` if set (HTTP 429 goes to the fallback directly). The
server log line `Transcription failed: <provider> <model>: HTTP <status> <reason> - <provider message>`
gives the exact cause; the browser only shows the status (for example
`HTTP 503 UNAVAILABLE`). On 28 September 2026, `gemini-3.8-flash` on a free key
answered `503 UNAVAILABLE` ("high demand"), then worked on retry; `gemini-3.5-flash-lite`
and `gemini-3.1-flash-lite` transcribed the same test audio.

In the browser, the recording (or chosen file) stays in the dialog until it is
closed: "Réessayer la transcription" sends it again, "Télécharger l’enregistrement"
saves it as a file, and "Utiliser un enregistrement sauvegardé" accepts such a file
(or any WebM, Ogg, M4A, MP3, or WAV file within the limits) as the source instead of
the microphone. Closing, replacing, or deleting an untranscribed recording asks first.

Retention. Career Studio keeps the audio in memory for one request only: it is not
written to disk, logged, or stored in the database, and Gemini receives it inline,
not through its Files API (which stores uploads). What the provider keeps is governed
by its own terms: OpenAI documents abuse-monitoring logs kept for up to 30 days by
default; Google's Gemini API terms differ between the unpaid tier (content may be
reviewed and used to improve products) and paid use. Check the terms of the account
you configure. Only the number of seconds and a time are stored (`voice_usage`).

Checked limits (September 2026; re-check for the model you choose):

- OpenAI transcription uploads: 25 MB; accepted types include webm, ogg, mp4, m4a,
  mp3, and wav. The server caps uploads at 24 MB at most (8 MB by default).
- Gemini audio input accepts `audio/webm`, `audio/ogg`, `audio/m4a`, `audio/aac`,
  and others; inline requests were raised to 100 MB.
- Recording formats differ by browser: Chrome, Edge, and Firefox usually produce
  WebM/Ogg Opus; Safari produces MP4/AAC (newer versions also WebM). The server
  maps MP4 to `audio/m4a` for Gemini; this mapping was not tested on Safari.
- Browsers only allow microphone recording on HTTPS pages (and localhost).
- The recording length is reported by the browser; the byte limit is enforced by
  the server regardless. Your host may also limit request bodies: keep
  `TRANSCRIPTION_MAX_BYTES` below it.

### Text-generation fallback diagnostics

`AI_MODEL` and `AI_FALLBACK_MODEL` control the text-generation step that proposes an experience from the transcript. They are separate from `TRANSCRIPTION_MODEL`, which transcribes the audio. Fallbacks use the same provider and key. Rate limits, timeouts, and HTTP 404 responses skip directly to the next configured model; transient network/server failures keep bounded retries. HTTP 401/403 stops with an access error rather than trying the same key against more models.

If transcription succeeds but proposing the experience fails, inspect the text-generation configuration first. Model availability in the provider catalog does not guarantee the model is callable for your account; test a short synthetic experience using that key. Changing to a paid account is not a substitute for checking the actual HTTP error.

### Contextual transcript correction

After successful audio transcription, `contextualize_transcript` uses the same configurable text AI controller to fill Your description directly with contextual corrections and clearer wording. The editable description is the text used to propose the experience. Original transcription stays collapsed, with Use this text instead inside it to restore the raw text. There is no separate correction editor or accept/reject step. The prompt keeps ambiguous words unchanged rather than guessing. Failure or cancellation preserves the current transcript. Profile skill names are spelling hints, never evidence of skills used. This is an additional text-generation request, separate from transcription and experience extraction.

### Per-experience review

Each experience has a Review with AI action using the shared `review_experience` task. The response assesses the wording (well detailed, needs clarification, or too general), explains strengths and improvements, asks at most three optional questions, and proposes a full description. The user can edit the proposal and add clarifications for another review. Apply changes only the description and uses the existing save queue and rejected-save warnings; role, employer, dates, notes, and skill links are retained. A record changed locally during the review must be reopened before applying. No database migration is needed. AI suggestions still require human review: prompts prohibit inferred achievements or responsibilities but cannot guarantee factual fidelity.
