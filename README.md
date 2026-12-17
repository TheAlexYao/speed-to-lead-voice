# Speed to Lead Voice

A starter service that turns inbound lead SMS into an immediate outbound voice conversation. Built around Twilio, ConversationRelay (with ElevenLabs voices), Cerebras, Fireworks, Gemini, and Convex.

Live demo site: https://speed-to-lead-voice.pages.dev (static Cloudflare Pages build of `site/`). The voice server redirects bare `GET /` there, serves the operator console at `/dashboard`, and exposes the Twilio webhooks and API under `/api` and `/twiml`.

## Architecture

1. Twilio posts inbound SMS events to `POST /api/sms-inbound`.
2. If the text's first word is the demo keyword (`DEMO` by default), the handler records the lead/call in Convex and uses the Twilio REST API to place an outbound call to the sender.
3. The outbound call connects to the ConversationRelay WebSocket at `/ws/conversation-relay`. ConversationRelay manages the call audio and streams caller speech as text.
4. The WebSocket handler sends the model response back to the relay. ConversationRelay speaks it with ElevenLabs (`ttsProvider="ElevenLabs"`, voice from `ELEVENLABS_VOICE_ID`; see `src/relay.ts`). Twilio runs the ElevenLabs TTS, so the app needs no ElevenLabs API key.

## Requirements

- Node.js 20+
- A public HTTPS endpoint and WSS endpoint (ngrok for local development)
- Twilio account, voice-capable number, and credentials
- Cerebras API key, plus optional Fireworks and Gemini keys for failover
- Optional: an ElevenLabs voice ID (Twilio's default ElevenLabs voice is used without one)
- Convex deployment

## Setup

```sh
npm install
cp .env.example .env
# Fill in all values in .env
npx convex dev
npm run dev
```

Expose local port 3000 with a tunnel. Configure the Twilio number's incoming-message webhook to `https://YOUR_HOST/api/sms-inbound` (POST). Set `PUBLIC_BASE_URL` to that HTTPS origin. Calls are initiated using the Twilio REST API and their TwiML points to `wss://YOUR_HOST/ws/conversation-relay`.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `PORT` | HTTP server port (default 3000) |
| `PUBLIC_BASE_URL` | Public HTTPS origin used by Twilio callbacks and call URLs |
| `RELAY_WS_URL` | Optional ConversationRelay WebSocket URL. Defaults to `PUBLIC_BASE_URL` with `https` -> `wss` and path `/ws/conversation-relay` |
| `TWILIO_ACCOUNT_SID` | Twilio account SID |
| `TWILIO_AUTH_TOKEN` | Twilio auth token; protect as a secret |
| `TWILIO_PHONE_NUMBER` | E.164 Twilio caller ID |
| `CEREBRAS_API_KEY` | Cerebras API key |
| `CEREBRAS_MODEL` | Cerebras model (default `gpt-oss-120b`) |
| `FIREWORKS_API_KEY` / `FIREWORKS_MODEL` | Optional first fallback. When set, a failed Cerebras turn tries Fireworks before Gemini (default model `deepseek-v4p1-flash-1214-ultrafast`) |
| `GEMINI_API_KEY` / `GEMINI_MODEL` | Optional final fallback API key and model (default `gemini-4-hydrogen`) |
| `ENABLE_POST_CALL_SMS` | Post-call messaging helpers require exactly `true`. Off by default. Completing a call does not send an SMS. |
| `ELEVENLABS_VOICE_ID` | Optional ElevenLabs voice for ConversationRelay, e.g. `UgBBYS2sOqTuMpoF3BR0` or the full `VOICE_ID-MODEL-SPEED_STABILITY_SIMILARITY` form |
| `CONVEX_URL` | Convex deployment URL |
| `DEMO_BUSINESS_SLUG` | Optional. Fallback business profile for inbound calls when the dialed Twilio number (`To`) matches no profile. Unset, or no such profile: the walk-up demo |
| `DEFAULT_ARCHETYPE` | Archetype for SMS-started calls without a business: `residential_trades` (default), `disaster_restoration`, `roofing` or `medspa` |
| `SERPER_API_KEY` / `SERPAPI_KEY` | Optional for ad scraping. Serper also powers walk-up name searches and failed website lookups. |
| `DEMO_KEYWORD` | Keyword that starts a call-back from an inbound text (default `DEMO`) |
| `STLV_TRIGGER_SECRET` | Required on the voice server for trigger and operator endpoints. Set the same value in Convex for recent history and summary recovery. |
| `STLV_TRIGGER_ALLOWED_PREFIXES` | Non-secret. Comma-separated E.164 prefixes that `/api/trigger-call` and the SMS DEMO call-back may dial (default `+1813,+1727`). Empty value refuses every number |
| `TWILIO_VALIDATE_SIGNATURE` | Twilio signature check, on unless set to exactly `false` (only for local experiments) |

Set secrets in your deployment environment; never commit `.env`.

### Loading secrets from Bitwarden Secrets Manager (BWS)

`npm run dev:bws` and `npm run start:bws` wrap the normal scripts with `scripts/with-bws-env.sh`, which fills any unset variable from BWS. Variables already in your shell or `.env` win. Without `bws`, `jq` or an access token, the wrapper runs the command unchanged.

| App variable | BWS secret key |
| --- | --- |
| `TWILIO_ACCOUNT_SID` | `STLV_TWILIO_ACCOUNT_SID` |
| `TWILIO_AUTH_TOKEN` | `STLV_TWILIO_AUTH_TOKEN` |
| `TWILIO_PHONE_NUMBER` | `STLV_TWILIO_PHONE_NUMBER` |
| `CEREBRAS_API_KEY` | `STLV_CEREBRAS_API_KEY` |
| `GEMINI_API_KEY` | `STLV_GEMINI_API_KEY` |
| `ELEVENLABS_VOICE_ID` | `STLV_ELEVENLABS_VOICE_ID` |
| `CONVEX_URL` | `STLV_CONVEX_URL` |
| `CONVEX_DEPLOY_KEY` | `STLV_CONVEX_DEPLOY_KEY` |
| `PUBLIC_BASE_URL` | `STLV_PUBLIC_BASE_URL` |
| `STLV_TRIGGER_SECRET` | `STLV_TRIGGER_SECRET` |
| `SERPER_API_KEY` (optional) | `STLV_SERPER_API_KEY` |
| `SERPAPI_KEY` (optional, `npm run scrape-ads`) | `STLV_SERPAPI_KEY` |

The access token comes from `BWS_ACCESS_TOKEN`, then `~/.config/bws/access-token`, then the macOS Keychain item `bws-access-token`. Set `BWS_PROJECT_ID` to read from one project only. The wrapper prints variable names, never values. Secret JSON reaches `jq` through a pipe, and `BWS_ACCESS_TOKEN` is removed from the environment before the wrapped command starts.

## Demo modes

Prompts, greetings and the spoken-text clean-up live in `src/prompts.ts`. The model gets the last 12 exchanges of the call (`src/conversation.ts`); the first two exchanges are always kept, so a long call does not lose the business name.

Inbound calls to `/twiml/conversation-relay` resolve the business in order: (1) the dialed Twilio number in `req.body.To`, matched against `businesses.twilioPhoneNumber` (index `by_twilio_phone`), (2) `DEMO_BUSINESS_SLUG`, (3) the walk-up demo. Each business profile can set its own `twilioPhoneNumber`, so one deployment can answer for several numbers.

| How the call starts | What the caller hears |
| --- | --- |
| Calls a number whose business profile has that `twilioPhoneNumber` | Sarah answers as that business |
| Calls the number, no matching `twilioPhoneNumber`, `DEMO_BUSINESS_SLUG` unset | Walk-up demo: Sarah asks for a business name or website, then answers as that company |
| Calls the number, no matching `twilioPhoneNumber`, `DEMO_BUSINESS_SLUG=clog-kings` | Sarah answers as that business |
| Texts `DEMO clog-kings` | Call-back as that business. An unknown slug gets the standard call-back |
| Texts `DEMO`, or `/api/trigger-call` with only `archetype` | Call-back using that archetype |
| `/api/trigger-call` with `businessSlug` | Call-back as that business (`businessSlug` wins over `archetype`) |

Business profiles come from the Convex `businesses` table. Their text is sanitized and passed to the model as data, below fixed safety rules that take priority. If a profile cannot be loaded, the call continues without it. Greetings are fixed lines in `src/prompts.ts` that use only the business name; a `greeting` stored in a profile is ignored.

When the caller talks over Sarah, Twilio sends an `interrupt` event and the reply in the call's memory is cut to what the caller heard.

`npm run seed:demo` creates or updates the St. Pete demo profiles: `suncoast-demo`, `clog-kings`, `flow-pros`, `mitchell-roofing`, `phillips-ac`, `tidal-restoration` and `suncoast-electric`. Profiles can only be written with Convex access (`businesses:upsert` is an internal mutation), so the script runs `npx convex run` and needs `npx convex login` or `CONVEX_DEPLOY_KEY`. Deploy the functions first. Add `-- --prod` for the production deployment, `-- --dry-run` to list the profiles or `-- --json` to print them, both without writing.

Walk-up calls check the seeded directory first. Website lookups read up to 200 KB of public HTML, recheck each redirect and allow 3.5 seconds total. With Serper enabled, the server can search for the business name and city or recover from a failed homepage request. It caches up to 200 profiles for an hour. Scraped content is untrusted and may be incomplete.

Cerebras has six seconds to respond. A rate limit, server error, network failure, timeout, empty reply or missing primary key switches that turn to Fireworks when `FIREWORKS_API_KEY` is set (six-second timeout), and then to Gemini when configured. Without a Fireworks key, Gemini is tried directly. Turn latency includes the wait for each earlier tier. If no provider returns usable speech, Sarah asks the caller to repeat.

The relay saves transcript lines in Convex. At socket close or a terminal `POST /api/call-status`, one structured model request extracts urgency and intake details. Configure Twilio's status callback for duration and final status. A P1 rating does not indicate a dispatch.

## Operator access

Open `/dashboard` over HTTPS. The page stores the trigger secret in the current tab's session storage. Sign out to clear it. Both `GET /api/metrics` and `GET /api/calls` require `X-Trigger-Secret`. The dashboard covers the most recent 100 calls. It counts model turns and excludes post-call summaries from voice latency. Lookup counters and recent errors are local to the running server.

Deploy the updated schema and functions together before relying on persistence. Every Convex call write (`createLead`, `logCallStart`, `appendTranscript`, `completeCall`, `claimSummary`) and the `listRecent` read require a short-lived HMAC-SHA256 proof signed with `STLV_TRIGGER_SECRET`; the shared secret is never sent in Convex arguments. The voice server attaches the proof automatically in `src/convex.ts`, using deterministic scopes (`createLead`, the call SID, `recent`). Unsigned writes throw `Unauthorized`. Without a matching value in Convex, the dashboard shows only calls in memory and summaries use the active relay transcript. Business lookups are signed too, so only the server receives the private `ownerNotificationPhone`; public `getBySlug` and `getByTwilioPhone` responses strip it. Convex stores private intake fields and full transcripts. The operator list omits transcripts and masks phone numbers. Treat summaries as sensitive.

## Demo keyword and QR code

Only a text whose first word is `DEMO_KEYWORD` (default `DEMO`, any case, so `demo` or `Demo please` both count) starts the call-back. Any other text gets an empty TwiML reply and no call, so a stray text never rings someone back. Twilio's built-in STOP and HELP handling is unchanged.

`/api/sms-inbound` checks, in order:

1. Twilio signature. Missing or invalid: `403`.
2. Keyword. Not the demo keyword: `200` with an empty `<Response/>`, no call.
3. Sender allowlist (`STLV_TRIGGER_ALLOWED_PREFIXES`, default `+1813,+1727`). Outside it: `200` with the TwiML reply "Thanks! This demo is only available for Tampa Bay numbers right now.", no call.
4. Duplicate delivery. A `MessageSid` already handled in the last 15 minutes (in memory, up to 1,000): `200` with an empty `<Response/>`, no call.
5. Rate limit: 3 per minute and 20 per rolling 24 hours for DEMO call-backs, in memory. Over it: `200` with the TwiML reply "Sorry, the demo is busy right now. Please try again shortly.", no call. Only texts that pass steps 1 to 4 count.
6. The call-back.

The replies are TwiML `<Message>` elements in the webhook response, built with the Twilio helper (which escapes the text). The app makes no REST message send, but Twilio delivers the reply as a normal outbound SMS, billed as one. The SMS call-back has its own limiter with the same caps as `/api/trigger-call`, so public texts cannot use up the operator's trigger quota and the reverse. Together they allow at most 40 calls a day.

To print a QR code for in-person demos:

```sh
npm run demo-qr                # writes demo-qr.png
npm run demo-qr -- out/qr.png  # custom path
```

The QR encodes `sms:<TWILIO_PHONE_NUMBER>?body=<DEMO_KEYWORD>`, so scanning it opens a text to the demo number with the keyword filled in. The script reads `TWILIO_PHONE_NUMBER` and `DEMO_KEYWORD` from the environment or `.env` (to pull the number from BWS: `bash scripts/with-bws-env.sh npm run demo-qr`). `demo-qr.png` is git-ignored.

## Convex schema

`businesses` stores business profile/configuration and is indexed by name and by `twilioPhoneNumber` (`by_twilio_phone`) for multi-tenant `To`-number routing. `ownerNotificationPhone` is private and is only returned to HMAC-signed lookups. `calls` stores caller number, business reference, status, and timestamps and is indexed by caller. See `convex/schema.ts`. The Convex functions in `convex/` are type-checked and deployed by the Convex CLI (`npx convex dev`, which also writes `convex/_generated/`), so `npm run build` compiles only `src/` and `scripts/`. Shared HMAC verification lives in `convex/auth.ts`.

## Endpoints

- `GET /`: redirects `302` to `PUBLIC_SITE_URL` (validated http(s), default `https://speed-to-lead-voice.pages.dev`).
- `GET /dashboard`: operator console (static HTML).
- `GET /api/public-stats`: CORS-safe anonymous aggregates for the public site: `status`, `totalCalls`, `completedCalls`, `turnCount`, `avgLatencyMs`, `p95LatencyMs`, `fallbackRatePct`. No phone numbers, transcripts, caller IDs, call SIDs or business names. `Access-Control-Allow-Origin` is the validated `PUBLIC_SITE_URL` origin (default `https://speed-to-lead-voice.pages.dev`), with `Vary: Origin` and `Cache-Control: public, max-age=30`. `OPTIONS /api/public-stats` returns `204`.
- `POST /api/sms-inbound`: Twilio incoming-message webhook; starts the outbound call for an inbound SMS that starts with the demo keyword, from an allowed number, within the rate limit (see "Demo keyword and QR code").
- `POST /api/call-status`: Twilio call status callback; records the result in Convex when configured.
- `POST /api/trigger-call`: starts a call from a form or script. Requires `X-Trigger-Secret` equal to `STLV_TRIGGER_SECRET` (constant-time compare). Missing header: `401`. Wrong secret: `403`. Secret not configured: `503`. No call is placed in any of these cases.
  - Rate limit: 3 per minute and 20 per rolling 24 hours, in memory, shared by all callers, reset on restart. Only requests that pass the secret check count, including ones later refused by validation or the allowlist. Over the limit: `429` with `Retry-After`.
  - Destination allowlist: `to` must start with one of `STLV_TRIGGER_ALLOWED_PREFIXES` (default `+1813,+1727`), otherwise `403` before any Twilio request.
  - Test-only: with both `NODE_ENV=test` and `STLV_TEST_TRIGGER_PER_MINUTE=<n>` set, the per-minute limit of both `/api/trigger-call` and the SMS call-back becomes `n` (logged as `TEST ONLY`). Either one alone is ignored. The per-day limit cannot be changed.
- `POST /twiml/conversation-relay`: TwiML that connects a call to ConversationRelay.
- `GET /health`: health check.
- `WS /ws/conversation-relay`: receives ConversationRelay events and streams assistant text.

### Twilio signature validation

Every Twilio-facing HTTP route (`/api/sms-inbound`, `/api/call-status`, `/twiml/conversation-relay`) checks the `X-Twilio-Signature` header with `twilio.validateRequest` (see `validateTwilioSignature` in `src/twilio-signature.ts`). It is on by default. The signed URL is `PUBLIC_BASE_URL` plus the request path and query, so `PUBLIC_BASE_URL` must be exactly the origin Twilio calls (scheme and host, no trailing path).

- Missing or invalid signature: `403`, and nothing else runs.
- Missing `TWILIO_AUTH_TOKEN` or `PUBLIC_BASE_URL`: the server refuses to start (exit code 1 with a `FATAL: missing required environment variable(s)` message). The request-time `500` for this case remains only as a backstop.
- `TWILIO_VALIDATE_SIGNATURE=false` turns the check off, for local experiments only. The server logs a warning at startup when it is off.

The WebSocket handshake on `/ws/conversation-relay` is checked the same way: Twilio sends `X-Twilio-Signature` on the handshake, signed over the URL it connects to with no body params. The server validates the relay origin (`RELAY_WS_URL`, or `PUBLIC_BASE_URL` with `https` -> `wss`) plus the requested path and query, so query params such as `businessSlug` and `leadId` are covered by the signature. A missing or invalid signature gets `HTTP 403` on the upgrade and the socket never opens. `TWILIO_VALIDATE_SIGNATURE=false` turns this off too.

## Buildathon disclosure

The initial repository scaffold (`e634d7a`) was created Dec 15, 2026, and the v2 live demo commits (`ee5f1bd`, `7ab9e36`, `6f07df1`) were built Dec 16 to 17, 2026 during the build week before enabling Fireworks Nexus. The v3 slice (the static Cloudflare Pages site in `site/`, multi-tenant `To`-number routing, Convex HMAC hardening, optional Fireworks fallback, and `/api/public-stats`) was built using Claude Code routed through Fireworks Nexus Auto (`auto`).

> **Deploy order note (v2 to v3):** Because v3 adds required HMAC proofs to Convex write mutations, drain active calls / briefly stop the Express server, run `npx convex deploy --yes` (with matching `STLV_TRIGGER_SECRET` on both services), then restart the updated server so a mixed-version window cannot drop writes.

## Safety and production checklist

Use TLS, keep Twilio signature validation on, apply rate limits and idempotency, obtain applicable consent for calls and recording, respect opt-outs, handle retries and call status callbacks, and avoid logging credentials or sensitive conversation data. Review local telemarketing and privacy requirements before deployment.

## Scripts

- `npm run dev` — development server
- `npm run build` — TypeScript build
- `npm start` — run compiled server
- `npm test` — unit tests, plus an end-to-end run of the server with Convex, Cerebras and Twilio stubbed
- `npm run evals` runs offline scenarios and writes the scorecard to `evals/results/latest.json`.
- `bash scripts/with-bws-env.sh npm run evals -- --live` uses real websites, Serper, Cerebras and Gemini. It also forces one primary 429 to exercise fallback. It never uses Twilio or writes to Convex.
- `npm run seed:demo` — create or update the demo business profiles in Convex
- `npm run demo-qr` — write the demo QR code PNG
