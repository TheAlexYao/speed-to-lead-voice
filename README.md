# Speed to Lead Voice

A starter service that turns inbound lead SMS into an immediate outbound voice conversation. Built around Twilio, ConversationRelay, Cerebras, ElevenLabs Flash, and Convex.

## Architecture

1. Twilio posts inbound SMS events to `POST /api/sms-inbound`.
2. The handler records the lead/call in Convex and uses the Twilio REST API to place an outbound call to the sender.
3. The outbound call connects to the ConversationRelay WebSocket at `/ws/conversation-relay`. ConversationRelay manages the call audio and streams caller speech as text.
4. The WebSocket handler streams Cerebras-generated response text back to the relay and synthesizes speech with ElevenLabs Flash for applications that consume generated audio.

> Integration note: ConversationRelay's supported WebSocket message schema and audio/TTS routing depend on the Twilio account configuration. The sample returns streamed text tokens through ConversationRelay (the relay performs playback); ElevenLabs synthesis is exposed as a separate audio-generation function and is not sent as an unsupported raw-audio WebSocket frame. Configure a Twilio-supported voice/provider for relay playback or adapt the playback transport if your account supports custom audio.

## Requirements

- Node.js 20+
- A public HTTPS endpoint and WSS endpoint (ngrok for local development)
- Twilio account, voice-capable number, and credentials
- Cerebras API key
- ElevenLabs API key and voice ID
- Convex deployment

## Setup

```sh
npm install
cp .env.example .env
# Fill in all values in .env
npx convex dev
npm run dev
```

Expose local port 3000 with a tunnel. Configure the Twilio number's incoming-message webhook to `https://YOUR_HOST/api/sms-inbound` (POST). Set `PUBLIC_BASE_URL` to that HTTPS origin. Calls are initiated using the Twilio REST API and their TwiML points to `wss://YOUR_HOST/conversation-relay`.

## Environment variables

| Variable | Purpose |
| --- | --- |
| `PORT` | HTTP server port (default 3000) |
| `PUBLIC_BASE_URL` | Public HTTPS origin used by Twilio callbacks and call URLs |
| `TWILIO_ACCOUNT_SID` | Twilio account SID |
| `TWILIO_AUTH_TOKEN` | Twilio auth token; protect as a secret |
| `TWILIO_PHONE_NUMBER` | E.164 Twilio caller ID |
| `CEREBRAS_API_KEY` | Cerebras API key |
| `CEREBRAS_MODEL` | Cerebras model (default `llama-3.3-70b`) |
| `ELEVENLABS_API_KEY` | ElevenLabs API key |
| `ELEVENLABS_VOICE_ID` | Voice ID used by Flash TTS |
| `CONVEX_URL` | Convex deployment URL |
| `STLV_TRIGGER_SECRET` | Shared secret for `POST /api/trigger-call`, sent as the `X-Trigger-Secret` header. If unset, the route refuses every request |
| `TWILIO_VALIDATE_SIGNATURE` | Twilio signature check, on by default; set to `false` only for local experiments |

Set secrets in your deployment environment; never commit `.env`.

### Loading secrets from Bitwarden Secrets Manager (BWS)

`npm run dev:bws` and `npm run start:bws` wrap the normal scripts with `scripts/with-bws-env.sh`, which fills any unset variable from BWS. Variables already in your shell or `.env` win. Without `bws`, `jq` or an access token, the wrapper runs the command unchanged.

| App variable | BWS secret key |
| --- | --- |
| `TWILIO_ACCOUNT_SID` | `STLV_TWILIO_ACCOUNT_SID` |
| `TWILIO_AUTH_TOKEN` | `STLV_TWILIO_AUTH_TOKEN` |
| `TWILIO_PHONE_NUMBER` | `STLV_TWILIO_PHONE_NUMBER` |
| `CEREBRAS_API_KEY` | `STLV_CEREBRAS_API_KEY` |
| `ELEVENLABS_VOICE_ID` | `STLV_ELEVENLABS_VOICE_ID` |
| `CONVEX_URL` | `STLV_CONVEX_URL` |
| `CONVEX_DEPLOY_KEY` | `STLV_CONVEX_DEPLOY_KEY` |
| `PUBLIC_BASE_URL` | `STLV_PUBLIC_BASE_URL` |
| `STLV_TRIGGER_SECRET` | `STLV_TRIGGER_SECRET` |

The access token comes from `BWS_ACCESS_TOKEN`, then `~/.config/bws/access-token`, then the macOS Keychain item `bws-access-token`. Set `BWS_PROJECT_ID` to read from one project only. The wrapper prints variable names, never values. Secret JSON reaches `jq` through a pipe, and `BWS_ACCESS_TOKEN` is removed from the environment before the wrapped command starts.

## Convex schema

`businesses` stores business profile/configuration and is indexed by name. `calls` stores caller number, business reference, status, and timestamps and is indexed by caller. See `convex/schema.ts`. The Convex functions in `convex/` are type-checked and deployed by the Convex CLI (`npx convex dev`, which also writes `convex/_generated/`), so `npm run build` compiles only `src/` and `scripts/`.

## Endpoints

- `POST /api/sms-inbound`: Twilio incoming-message webhook; starts the outbound call for an inbound SMS.
- `POST /api/call-status`: Twilio call status callback; records the result in Convex when configured.
- `POST /api/trigger-call`: starts a call from a form or script. Requires `X-Trigger-Secret` equal to `STLV_TRIGGER_SECRET` (constant-time compare). Missing header: `401`. Wrong secret: `403`. Secret not configured: `503`. No call is placed in any of these cases.
- `POST /twiml/conversation-relay`: TwiML that connects a call to ConversationRelay.
- `GET /health`: health check.
- `WS /ws/conversation-relay`: receives ConversationRelay events and streams assistant text.

### Twilio signature validation

Every Twilio-facing HTTP route (`/api/sms-inbound`, `/api/call-status`, `/twiml/conversation-relay`) checks the `X-Twilio-Signature` header with `twilio.validateRequest` (see `validateTwilioSignature` in `src/twilio-signature.ts`). It is on by default. The signed URL is `PUBLIC_BASE_URL` plus the request path and query, so `PUBLIC_BASE_URL` must be exactly the origin Twilio calls (scheme and host, no trailing path).

- Missing or invalid signature: `403`, and nothing else runs.
- Missing `TWILIO_AUTH_TOKEN` or `PUBLIC_BASE_URL`: `500`, and nothing else runs.
- `TWILIO_VALIDATE_SIGNATURE=false` turns the check off, for local experiments only. The server logs a warning at startup when it is off.

The WebSocket handshake on `/ws/conversation-relay` is not signature-checked yet.

## Safety and production checklist

Use TLS, keep Twilio signature validation on, apply rate limits and idempotency, obtain applicable consent for calls and recording, respect opt-outs, handle retries and call status callbacks, and avoid logging credentials or sensitive conversation data. Review local telemarketing and privacy requirements before deployment.

## Scripts

- `npm run dev` — development server
- `npm run build` — TypeScript build
- `npm start` — run compiled server
