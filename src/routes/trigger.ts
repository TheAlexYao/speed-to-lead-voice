import { Router, type RequestHandler, type Response } from "express";
import { createHash, timingSafeEqual } from "node:crypto";
import twilio from "twilio";
import { validateTwilioSignature } from "../twilio-signature.js";
import { conversationRelayTwiml, relayUrl } from "../relay.js";
import { SlidingWindowLimiter } from "../rate-limit.js";
import { RecentIds } from "../recent-ids.js";
import { DEFAULT_ARCHETYPE, knownArchetype, outboundGreeting } from "../prompts.js";
import { convexConfigured, convexMutation, findBusiness, isCallNotFound, normalizeSlug, tryConvexMutation } from "../convex.js";

import { callMetadata, maskCaller, metrics, recentCalls, recentCallsWithStatus, recordError, track } from "../metrics.js";
import { finishSummary } from "../summary.js";
import { validCallSid } from "../conversation.js";
import { publicSiteOrigin } from "../site-url.js";

const router = Router();
const phonePattern = /^\+[1-9]\d{7,14}$/;
function required(key: string) { const value = process.env[key]; if (!value) throw new Error(`Missing ${key}`); return value; }

// Places the call. Convex problems never stop it: they only cost the lead record or the custom greeting.
async function startCall(input: { to: string; businessSlug?: string; archetype?: unknown; callerName?: string; source: string; initialIssue?: string }) {
  const base = required("PUBLIC_BASE_URL").replace(/\/$/, "");
  const business = await findBusiness(input.businessSlug);
  const archetype = knownArchetype(input.archetype) ?? DEFAULT_ARCHETYPE; // used only when no business is found
  if (input.archetype && !knownArchetype(input.archetype)) console.warn(`Unknown archetype requested; using ${DEFAULT_ARCHETYPE}`);
  const leadId: string | undefined = await tryConvexMutation("calls:createLead", { phone: input.to, name: input.callerName, businessId: business?._id, source: input.source, initialIssue: input.initialIssue });
  const client = twilio(required("TWILIO_ACCOUNT_SID"), required("TWILIO_AUTH_TOKEN"));
  const params = { businessSlug: business?.slug, archetype, leadId };
  const twiml = conversationRelayTwiml({ url: relayUrl(params).toString(), welcomeGreeting: outboundGreeting({ business, callerName: input.callerName }), parameters: params });
  const call = await client.calls.create({ to: input.to, from: required("TWILIO_PHONE_NUMBER"), twiml, statusCallback: `${base}/api/call-status`, statusCallbackMethod: "POST", statusCallbackEvent: ["completed"] });
  track(call.sid, { caller: maskCaller(input.to), businessName: business?.name });
  await tryConvexMutation("calls:logCallStart", { callSid: call.sid, leadId, businessId: business?._id, caller: input.to });
  return { callSid: call.sid, leadId };
}

// Secret checks. Both sides are SHA-256 hashed first so timingSafeEqual always compares
// equal-length buffers, and empty or whitespace-only values on either side never match:
// an unset or blank configured secret can never authorize anything, and a blank header
// value can never unlock a real one.
const sha256 = (value: string) => createHash("sha256").update(value, "utf8").digest();
const secretMatches = (expected: string | undefined, given: string | undefined) =>
  !!expected?.trim() && !!given?.trim() && timingSafeEqual(sha256(given!), sha256(expected!));

// /api/trigger-call places a real call, so it needs X-Trigger-Secret matching STLV_TRIGGER_SECRET
// ONLY. The optional read-only STLV_DASHBOARD_PASSWORD never authorizes placing a call.
// With STLV_TRIGGER_SECRET unset or empty the route refuses every request.
const requireTriggerSecret: RequestHandler = (req, res, next) => {
  res.set("Cache-Control", "no-store");
  const expected = process.env.STLV_TRIGGER_SECRET;
  if (!expected?.trim()) {
    console.error("STLV_TRIGGER_SECRET is not set; refusing operator request");
    return res.status(503).json({ error: "Trigger endpoint is disabled" });
  }
  const given = req.header("X-Trigger-Secret");
  if (!given?.trim()) return res.status(401).json({ error: "Missing X-Trigger-Secret" });
  if (!secretMatches(expected, given)) {
    console.warn("Rejected operator request with a wrong X-Trigger-Secret");
    return res.status(401).json({ error: "Invalid trigger secret" });
  }
  next();
};

// Read-only dashboard endpoints (GET /api/metrics, GET /api/calls) accept either
// STLV_TRIGGER_SECRET or the optional STLV_DASHBOARD_PASSWORD, so a demo viewer can see
// the live dashboard without being able to place calls. If neither secret is configured,
// or the header is missing or wrong, the answer is 401.
const requireDashboardSecret: RequestHandler = (req, res, next) => {
  res.set("Cache-Control", "no-store");
  const given = req.header("X-Trigger-Secret");
  const authorized = [process.env.STLV_TRIGGER_SECRET, process.env.STLV_DASHBOARD_PASSWORD]
    .some(expected => secretMatches(expected, given));
  if (!authorized) {
    console.warn("Rejected dashboard request without a valid secret");
    return res.status(401).json({ error: "Valid X-Trigger-Secret required" });
  }
  next();
};

router.get("/metrics", requireDashboardSecret, async (_req, res) => res.json(metrics(await recentCalls())));
router.get("/calls", requireDashboardSecret, async (_req, res) => res.json((await recentCalls()).map(callMetadata)));

// Public, anonymous aggregate counters for the static site. Only these seven fields leave the server:
// no phone numbers, transcripts, caller IDs, call SIDs or business names.
function publicStatsHeaders(res: Response) {
  res.set("Access-Control-Allow-Origin", publicSiteOrigin(process.env.PUBLIC_SITE_URL));
  res.set("Vary", "Origin");
  res.set("Cache-Control", "public, max-age=30");
}
router.options("/public-stats", (_req, res) => {
  publicStatsHeaders(res);
  res.set("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.set("Access-Control-Allow-Headers", "Content-Type");
  res.status(204).end();
});
type PublicStats = {
  status: "ok";
  totalCalls: number;
  completedCalls: number;
  turnCount: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  fallbackRatePct: number;
};
const PUBLIC_STATS_TTL_MS = 30_000;
let cachedPublicStats: { value: PublicStats; at: number } | undefined;
let publicStatsInFlight: Promise<PublicStats | null> | undefined;

async function loadPublicStats(): Promise<PublicStats | null> {
  if (cachedPublicStats && Date.now() - cachedPublicStats.at < PUBLIC_STATS_TTL_MS) return cachedPublicStats.value;
  publicStatsInFlight ??= recentCallsWithStatus()
    .then(({ rows, ok }) => {
      if (!ok) return cachedPublicStats?.value ?? null;
      const totals = metrics(rows);
      const fallbackRatePct = totals.turnCount ? Math.round((totals.fallbackCount / totals.turnCount) * 1000) / 10 : 0;
      const value: PublicStats = {
        status: "ok",
        totalCalls: totals.totalCalls,
        completedCalls: totals.completedCalls,
        turnCount: totals.turnCount,
        avgLatencyMs: totals.avgLatencyMs,
        p95LatencyMs: totals.p95LatencyMs,
        fallbackRatePct,
      };
      cachedPublicStats = { value, at: Date.now() };
      return value;
    })
    .finally(() => { publicStatsInFlight = undefined; });
  return publicStatsInFlight;
}

router.get("/public-stats", async (_req, res) => {
  publicStatsHeaders(res);
  const snapshot = await loadPublicStats();
  if (!snapshot) return res.status(503).json({ status: "unavailable" });
  res.json(snapshot);
});

// Rate limit: 3 calls per minute and 20 per rolling 24 hours, shared across all callers (there is
// one shared secret). Only requests that pass the secret check are counted, and they are counted
// before body validation and the allowlist, so a leaked secret cannot probe without spending quota.
// The per-day limit is fixed. The per-minute limit can be raised only for tests, and only when
// NODE_ENV=test AND STLV_TEST_TRIGGER_PER_MINUTE are both set; otherwise the default 3 applies.
const TRIGGER_PER_MINUTE = 3;
const TRIGGER_PER_DAY = 20;
function triggerPerMinute(): number {
  const override = process.env.STLV_TEST_TRIGGER_PER_MINUTE;
  if (!override) return TRIGGER_PER_MINUTE;
  const n = Number(override);
  if (process.env.NODE_ENV === "test" && Number.isInteger(n) && n > 0) {
    console.warn(`TEST ONLY: per-minute limit for /api/trigger-call and the SMS call-back raised to ${n} (NODE_ENV=test, STLV_TEST_TRIGGER_PER_MINUTE)`);
    return n;
  }
  console.warn(`Ignoring STLV_TEST_TRIGGER_PER_MINUTE (needs NODE_ENV=test and a positive integer); per-minute limit stays ${TRIGGER_PER_MINUTE}`);
  return TRIGGER_PER_MINUTE;
}
const triggerPerMinuteLimit = triggerPerMinute();
const callLimits = [
  { windowMs: 60_000, max: triggerPerMinuteLimit },
  { windowMs: 24 * 60 * 60_000, max: TRIGGER_PER_DAY },
];
// Two limiters with the same caps: one for /api/trigger-call, one for the SMS DEMO call-back.
// Kept separate so a burst of public DEMO texts cannot lock the operator out of trigger-call and
// a script hammering trigger-call cannot block QR-code demos. Combined worst case: 40 calls/day.
const triggerLimiter = new SlidingWindowLimiter(callLimits);
const smsCallbackLimiter = new SlidingWindowLimiter(callLimits);
const triggerRateLimit: RequestHandler = (_req, res, next) => {
  const result = triggerLimiter.take();
  if (result.ok) return next();
  console.warn("Rate-limited /api/trigger-call");
  res.set("Retry-After", String(result.retryAfterSeconds));
  return res.status(429).json({ error: "Too many trigger calls; try again later" });
};

// Destination allowlist: comma-separated E.164 prefixes, default +1813,+1727 (Tampa Bay).
// Applies to /api/trigger-call and to the SMS DEMO call-back. Empty value refuses every number.
const allowedPrefixes = (process.env.STLV_TRIGGER_ALLOWED_PREFIXES ?? "+1813,+1727")
  .split(",").map(prefix => prefix.trim()).filter(prefix => /^\+\d{1,14}$/.test(prefix));
const isAllowedDestination = (number: string) => allowedPrefixes.some(prefix => number.startsWith(prefix));
export const triggerConfigSummary = () =>
  `trigger-call and SMS call-back: allowed prefixes [${allowedPrefixes.map(prefix => prefix.slice(0, 5)).join(", ") || "none"}], limits ${triggerPerMinuteLimit}/min and ${TRIGGER_PER_DAY}/day each`;

router.post("/trigger-call", requireTriggerSecret, triggerRateLimit, async (req, res) => {
  const { to, archetype, source } = req.body ?? {};
  const businessSlug = normalizeSlug(req.body?.businessSlug);
  const text = (value: unknown, max: number) => typeof value === "string" ? value.slice(0, max) : undefined;
  if (typeof to !== "string" || !phonePattern.test(to)) return res.status(400).json({ error: "to must be an E.164 phone number" });
  if (!isAllowedDestination(to)) {
    console.warn(`Refused /api/trigger-call to ${to.slice(0, 4)}… (outside STLV_TRIGGER_ALLOWED_PREFIXES); no call placed`);
    return res.status(403).json({ error: "Destination number is not allowed" });
  }
  if (source !== "demo_form" && source !== "sms") return res.status(400).json({ error: "source must be demo_form or sms" });
  if (!businessSlug && !archetype) return res.status(400).json({ error: "businessSlug or archetype is required" });
  try { res.status(202).json(await startCall({ to, businessSlug, archetype, callerName: text(req.body.callerName, 100), source, initialIssue: text(req.body.initialIssue, 1000) })); }
  catch (error) { recordError(); console.error("Trigger call failed"); res.status(500).json({ error: "Unable to start call" }); }
});

// Only a text whose first word is the demo keyword (DEMO_KEYWORD, default "DEMO", any case)
// starts a call-back. Other texts get an empty TwiML reply and no call.
// Order: signature (middleware, 403) -> keyword -> allowlist -> duplicate check -> rate limit ->
// call. The allowlist and rate-limit refusals answer with a TwiML <Message> (HTTP 200) built by the
// Twilio helper, which escapes the text; no REST message send and no call.
const demoKeyword = (process.env.DEMO_KEYWORD || "DEMO").trim().toUpperCase();
const firstWord = (text: string) => text.trim().toUpperCase().match(/^[A-Z0-9]+/)?.[0] ?? "";
// "DEMO clog-kings" asks for that business's demo. A second word that matches no profile ("DEMO
// please") still gets the standard call-back.
export function parseDemoSlug(body: string): string | undefined {
  return normalizeSlug(body.trim().split(/\s+/)[1]?.replace(/[.,!?]+$/, ""));
}
// Twilio resends a webhook it got no timely answer to, with the same MessageSid. A claim is kept even
// when the call fails, because a failed request may still have rung the phone.
const handledMessages = new RecentIds(15 * 60_000, 1000);
const SMS_NOT_ALLOWED_REPLY = "Thanks! This demo is only available for Tampa Bay numbers right now.";
const SMS_BUSY_REPLY = "Sorry, the demo is busy right now. Please try again shortly.";
const twimlMessage = (text: string) => { const reply = new twilio.twiml.MessagingResponse(); reply.message(text); return reply.toString(); };

router.post("/sms-inbound", validateTwilioSignature, async (req, res) => {
  try {
    const to = String(req.body?.From ?? "");
    const body = String(req.body?.Body ?? "");
    if (!phonePattern.test(to)) return res.status(400).send("Invalid sender number");
    if (firstWord(body) !== demoKeyword) {
      console.info(`Inbound SMS without the ${demoKeyword} keyword; no call placed`);
      return res.type("text/xml").send("<Response></Response>");
    }
    if (!isAllowedDestination(to)) {
      console.warn(`DEMO text from ${to.slice(0, 4)}… is outside STLV_TRIGGER_ALLOWED_PREFIXES; replied, no call placed`);
      return res.type("text/xml").send(twimlMessage(SMS_NOT_ALLOWED_REPLY));
    }
    const messageSid = req.body?.MessageSid;
    if (typeof messageSid === "string" && messageSid && !handledMessages.claim(messageSid)) {
      console.info("Duplicate delivery of a DEMO text; no second call placed");
      return res.type("text/xml").send("<Response></Response>");
    }
    if (!smsCallbackLimiter.take().ok) {
      console.warn("Rate-limited DEMO text call-back; replied, no call placed");
      return res.type("text/xml").send(twimlMessage(SMS_BUSY_REPLY));
    }
    const result = await startCall({ to, source: "sms", businessSlug: parseDemoSlug(body), initialIssue: body.slice(0, 1000), archetype: process.env.DEFAULT_ARCHETYPE });
    res.type("text/xml").send("<Response></Response>");
    console.info("Outbound call initiated", result.callSid);
  } catch (error) { recordError(); console.error("Inbound SMS processing failed"); res.status(500).send("Unable to initiate call"); }
});

router.post("/call-status", validateTwilioSignature, async (req, res) => {
  try {
    const callSid = validCallSid(req.body?.CallSid);
    const status = String(req.body?.CallStatus || "completed");
    if (callSid && ["completed", "busy", "failed", "no-answer", "canceled"].includes(status)) {
      const durationSeconds = req.body.CallDuration != null && /^\d{1,6}$/.test(req.body.CallDuration) ? Number(req.body.CallDuration) : undefined;
      if (convexConfigured()) await convexMutation("calls:completeCall", { callSid, status, durationSeconds, recordingUrl: req.body.RecordingUrl || undefined });
      track(callSid, { status, durationSeconds });
      void finishSummary(callSid);
    }
    res.sendStatus(204);
  } catch (error) {
    if (isCallNotFound(error)) {
      console.warn(`Call status for an unlogged call (…${String(req.body.CallSid).slice(-6)}); nothing to update`);
      return res.sendStatus(204);
    }
    recordError(); console.error("Call status callback failed");
    res.sendStatus(500);
  }
});

export default router;
