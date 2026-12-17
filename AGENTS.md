# AGENTS.md — Operating Manual

This document is the repository's operating guide for autonomous coding agents, including Claude Code, Devin, Cursor, and similar tools. Treat checked-in code as the source of truth: this manual describes intended architecture and extension points, and must not be used to claim a capability is implemented when it is not. Inspect relevant source and tests before changing behavior, then update this guide when architecture or operational contracts change.

## 1. System architecture and current implementation

### Inbound SMS to outbound call

`src/routes/trigger.ts` exposes `POST /api/sms-inbound` (mounted under `/api` by `src/server.ts`). Twilio posts form-encoded SMS fields; the handler validates that `From` looks like an E.164 number, reads Twilio credentials, and uses the Twilio REST client to start an outbound call to that sender. The call's TwiML URL is `/twiml/conversation-relay`, and a status callback is configured. The webhook returns an empty TwiML response to acknowledge the inbound message.

Twilio-facing HTTP routes check `X-Twilio-Signature` through `src/twilio-signature.ts`; it is on unless `TWILIO_VALIDATE_SIGNATURE=false`. DEMO texts are deduplicated by `MessageSid` (`src/recent-ids.ts`) and rate limited, both in memory. Before exposing call initiation publicly, also add robust error reporting and opt-out/consent handling. A successful outbound call does not mean the lead was qualified or reached.

### ConversationRelay WebSocket

The TwiML endpoint connects a call to `wss://<PUBLIC_BASE_URL host>/ws/conversation-relay`. The HTTP server validates `X-Twilio-Signature` on the handshake (403 otherwise), then upgrades that route to a WebSocket, and the handler accepts ConversationRelay `setup`, `prompt` and `interrupt` events. It answers a prompt with a text-token message and, on an interrupt, cuts the last reply in the call's memory to what the caller heard. Verify current Twilio ConversationRelay protocol documentation and account configuration before changing event shapes, lifecycle handling, or audio playback. Do not send arbitrary audio frames unless the selected Twilio transport explicitly supports them.

### LLM and voice generation

The current `src/server.ts` uses an HTTP request to the Cerebras chat-completions API and extracts a complete response. It sets `stream: false`, defaults the model to `gpt-oss-120b` with low reasoning effort, logs the latency of every turn, and does not use the Cerebras SDK. Prompts and greetings are in `src/prompts.ts`; per-call history is in `src/conversation.ts`. To meet a sub-100ms streaming target, use the supported SDK/API streaming mode, forward incremental text safely to ConversationRelay, and measure first-token and end-to-end latency. Provider/network conditions mean no universal sub-100ms guarantee should be made.

Caller-facing speech comes from ConversationRelay with `ttsProvider="ElevenLabs"` and the voice from `ELEVENLABS_VOICE_ID` (Twilio's default ElevenLabs voice when unset), built in `src/relay.ts`. Twilio runs the ElevenLabs TTS; the app makes no direct ElevenLabs API call and needs no ElevenLabs key. Measure voice latency on real calls rather than promising sub-100ms universally.

### Convex data layer

`convex/schema.ts` defines `businesses` (with `by_name`) and `calls` (with `by_caller`). `convex/businesses.ts` and `convex/calls.ts` hold the functions; the server calls them through `src/convex.ts` to load business profiles, log leads and calls, append transcripts and complete calls. Call mutations create the `calls` row when it is missing, because they can arrive in any order. `businesses:upsert` is internal: profiles are written only through the Convex CLI (`npm run seed:demo`). Convex failures are logged and never end a call. Lead qualification and urgency ratings are not written yet.

## 2. Environment variables and secret contracts

Intended application configuration:

- `TWILIO_ACCOUNT_SID`: Twilio account identifier; server-side configuration.
- `TWILIO_AUTH_TOKEN`: Twilio signing/API secret; never expose to browser code or logs.
- `TWILIO_PHONE_NUMBER`: outbound Twilio number in E.164 format.
- `CEREBRAS_API_KEY`: server-side Cerebras key; never expose to client bundles.
- `ELEVENLABS_VOICE_ID`: optional ElevenLabs voice for ConversationRelay (`ttsProvider="ElevenLabs"`). Twilio runs the TTS, so no ElevenLabs API key is needed.
- `CONVEX_DEPLOYMENT`: Convex deployment selector used by Convex tooling/deployment.
- `NEXT_PUBLIC_CONVEX_URL`: public Convex deployment URL for a browser client if a frontend is introduced. It is public configuration, not a secret.
- `RELAY_WS_URL`: optional externally reachable secure WebSocket URL for ConversationRelay. When unset it is derived from `PUBLIC_BASE_URL` (https -> wss) with path `/ws/conversation-relay` (`relayUrl` in `src/relay.ts`).

Current code also reads `PORT` (default `3000`), `PUBLIC_BASE_URL` (constructs Twilio webhook/call URLs), `CEREBRAS_MODEL` (default `gpt-oss-120b`), `DEMO_BUSINESS_SLUG` (optional business profile for inbound calls), and `CONVEX_URL` (the deployment used for profiles and call records). Reconcile these legacy variables with the intended contracts when changing configuration; avoid silently maintaining conflicting URL or deployment sources. Keep `.env` out of Git, use `.env.example` only for non-secret placeholders, and set production secrets in the host and Convex environment configuration as appropriate.

## 3. Repository map and conventions

- `src/server.ts`: Express HTTP endpoints, Twilio call initiation, TwiML, WebSocket setup, provider integrations.
- `src/prompts.ts`: greetings, system prompts, profile sanitizing and spoken-text clean-up.
- `src/conversation.ts`, `src/convex.ts`: per-call history and relay events; Convex access.
- `test/`: `npm test` (Node's built-in runner).
- `convex/schema.ts`: Convex tables and indexes.
- `README.md`: setup, environment, deployment overview.
- `.env.example`: placeholder configuration only.
- `package.json`, `tsconfig.json`: Node/TypeScript scripts and compiler configuration.

Use TypeScript, strict typing, small focused functions, and clear names. Keep provider credentials server-side. Validate external payloads at boundaries, handle provider/network failures explicitly, and avoid logging phone numbers, message content, credentials, or sensitive lead data except when necessary and appropriately redacted. Preserve existing route contracts unless intentionally versioning them. Add/update tests for webhook validation, call initiation, relay events, provider failures, and Convex operations. Run the relevant test suite and `npm run build` before proposing changes; if a script is missing, add an appropriate test script and document it.

## 4. Extending Convex tracking and qualification

1. Extend `convex/schema.ts` with validated fields and indexes required by real query patterns. Keep `by_name` and `by_caller` unless a migration intentionally replaces them.
2. Add focused Convex mutations/queries in `convex/` (for example create/update call, record status callback, fetch business by name, look up recent calls by caller, update lead qualification). Validate arguments with Convex validators and use typed document IDs.
3. Make state transitions explicit and timestamped. Handle duplicate Twilio webhook deliveries idempotently; use stable provider IDs such as Twilio Call SID with an index where appropriate.
4. Invoke Convex from server code using the supported Convex client/action pattern and server-only credentials where required. Do not pretend writes succeeded when they fail; define retry and error behavior.
5. Treat phone numbers and conversation data as sensitive. Store only necessary data, define retention/access expectations, and do not expose private records through unauthenticated public queries.
6. Keep status callbacks and qualification updates consistent with a documented state model; test transitions and retries.

## 5. Prompts and emergency dispatch rules

Keep system prompts and qualification prompts in a clearly named module or configuration location rather than burying changing policy in WebSocket plumbing. Make prompts concise, business-specific where configured, and resistant to user attempts to override system instructions. Ask only for information relevant to the lead workflow.

Emergency dispatch is safety-critical. Any dispatch rules must be reviewed and approved by the product owner and qualified operational/legal stakeholders. Define precise escalation criteria, geography, contact routing, false-positive handling, human handoff, and audit logging. The AI must not claim emergency services were contacted unless a verified dispatch integration confirms it. In ambiguous or urgent situations, give a clear instruction to contact local emergency services; do not let a model autonomously make unverified dispatch decisions. Add scenario tests for emergencies, non-emergencies, ambiguity, and provider outages. Never loosen safeguards solely to improve conversion or latency.

## 6. Deployment and operations

The intended deployment separates persistent application hosting from Convex data services. A persistent Node service such as Railway can host the HTTP server and WebSocket endpoint; configure health checks at `/health`, a stable public HTTPS origin, and secure WSS routing. Configure Twilio's inbound SMS webhook to the deployed `/webhooks/twilio/sms` endpoint, ensure TwiML points to the reachable ConversationRelay URL, and configure status callbacks. Convex hosts the reactive database and its functions; deploy schema/functions with the appropriate Convex CLI workflow and set deployment environment values through Convex tooling.

Before production rollout, verify webhook signatures, HTTPS/WSS certificates, provider credentials, Twilio number permissions, Convex connectivity, timeout/retry behavior, concurrency limits, logs/metrics, privacy/consent requirements, and rollback path. Do not commit secrets, deploy from an unreviewed working tree, or assert deployment success without checking the provider result. Update README and this manual whenever deployment variables or operational steps change.
