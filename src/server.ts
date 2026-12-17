import "dotenv/config";
import express from "express";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import triggerRoutes, { triggerConfigSummary } from "./routes/trigger.js";
import { signatureValidationEnabled, validTwilioUpgrade, validateTwilioSignature } from "./twilio-signature.js";
import { RELAY_PATH, conversationRelayTwiml, relayUrl } from "./relay.js";
import { inboundGreeting, knownArchetype } from "./prompts.js";
import { callSidFromEvent, markInterrupted, validCallSid, type ChatMessage, type RelayEvent } from "./conversation.js";
import { findBusiness, normalizeSlug, seededBusinesses, tryConvexMutation } from "./convex.js";
import { PhoneSession } from "./session.js";
import { maskCaller, recordError, track, turnStats } from "./metrics.js";
import { finishSummary, registerCall } from "./summary.js";
import type { Telemetry } from "./llm.js";

// Fail fast: every Twilio signature check and every call URL depends on these two.
const missingEnv = ["TWILIO_AUTH_TOKEN", "PUBLIC_BASE_URL"].filter(key => !process.env[key]?.trim());
if (missingEnv.length) {
  console.error(`FATAL: missing required environment variable(s): ${missingEnv.join(", ")}. Set them in .env, the host environment or BWS (npm run start:bws). Refusing to start.`);
  process.exit(1);
}
try {
  if (!/^https?:$/.test(new URL(process.env.PUBLIC_BASE_URL!).protocol)) throw new Error("not http(s)");
} catch {
  console.error("FATAL: PUBLIC_BASE_URL must be an http(s) origin such as https://your-host.example. Refusing to start.");
  process.exit(1);
}

// Where bare GET / sends visitors: the public marketing site. Any value that is not an http(s)
// URL falls back to the hosted site, so a typo in the env var cannot break the root route.
export const DEFAULT_PUBLIC_SITE_URL = "https://speed-to-lead-voice.pages.dev";
export function publicSiteUrl(raw: string | undefined): string {
  const value = raw?.trim();
  if (!value) return DEFAULT_PUBLIC_SITE_URL;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : DEFAULT_PUBLIC_SITE_URL;
  } catch {
    return DEFAULT_PUBLIC_SITE_URL;
  }
}

const app = express();
app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use("/api", triggerRoutes);
const server = createServer(app);
const wss = new WebSocketServer({ noServer: true });
app.get("/", (_req, res) => res.redirect(302, publicSiteUrl(process.env.PUBLIC_SITE_URL)));
app.get("/dashboard", (_req, res) => res.sendFile(fileURLToPath(new URL("./dashboard.html", import.meta.url))));
app.get("/health", (_req, res) => res.json({ ok: true }));
// Inbound calls to the demo number. DEMO_BUSINESS_SLUG pins the line to one business; without it (or
// when that profile cannot be loaded) the caller gets the walk-up demo.
app.post("/twiml/conversation-relay", validateTwilioSignature, async (req, res) => {
  try {
    const callSid = validCallSid(req.body?.CallSid);
    const from = String(req.body?.From ?? "");
    const business = await findBusiness(normalizeSlug(process.env.DEMO_BUSINESS_SLUG));
    if (!business) void seededBusinesses();
    if (callSid) track(callSid, { caller: maskCaller(from), businessName: business?.name });
    if (callSid) void tryConvexMutation("calls:logCallStart", { callSid, businessId: business?._id, caller: /^\+[1-9]\d{7,14}$/.test(from) ? from : undefined });
    const params = { callSid, businessSlug: business?.slug };
    res.type("text/xml").send(conversationRelayTwiml({ url: relayUrl(params).toString(), welcomeGreeting: inboundGreeting(business), parameters: params }));
  } catch (error) { recordError(); console.error("Inbound call TwiML failed"); res.status(500).send("Unable to answer call"); }
});
server.on("upgrade", (request, socket, head) => {
  if ((request.url ?? "").split("?")[0] !== RELAY_PATH) return socket.destroy();
  // Reject before the WebSocket opens, so an unsigned client never reaches the Cerebras handler.
  if (!validTwilioUpgrade(request)) {
    console.warn("Rejected unsigned or invalid ConversationRelay WebSocket handshake");
    return socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Type: text/plain\r\nContent-Length: 24\r\n\r\nInvalid Twilio signature");
  }
  wss.handleUpgrade(request, socket, head, ws => wss.emit("connection", ws, request));
});
wss.on("connection", (ws: WebSocket, request) => {
  const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
  let callSid = validCallSid(url.searchParams.get("callSid"));
  let businessSlug = normalizeSlug(url.searchParams.get("businessSlug"));
  let archetype = knownArchetype(url.searchParams.get("archetype"));
  let conversation: Promise<PhoneSession> | undefined;
  const telemetry: Telemetry[] = [];
  let transcript = "";
  let lastReply: ChatMessage | undefined;
  // Turns run one at a time, so a fast talker cannot scramble the history. Transcript writes have
  // their own queue: they stay in order but never hold up speech.
  let turns = Promise.resolve();
  let writes = Promise.resolve();

  const loadConversation = () => conversation ??= findBusiness(businessSlug).then(business => new PhoneSession(business, archetype));
  const record = (speaker: "Caller" | "Sarah", text: string) => {
    transcript = (transcript + speaker + ": " + text + "\n").slice(-30000);
    writes = writes.then(async () => { if (callSid) await tryConvexMutation("calls:appendTranscript", { callSid, text: `${speaker}: ${text}` }); });
  };
  const say = (text: string) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "text", token: text, last: true })); };

  const takeTurn = async (callerText: string) => {
    if (ws.readyState !== WebSocket.OPEN) return;
    record("Caller", callerText);
    const session = await loadConversation();
    const result = await session.respond(callerText, say);
    lastReply = result.reply;
    if (result.telemetry) {
      telemetry.push(result.telemetry);
      if (result.telemetry.status !== 200 || result.telemetry.fallbackReason && result.telemetry.fallbackReason !== "unconfigured") recordError();
    }
    if (callSid) track(callSid, { businessName: session.business?.name, businessDomain: session.business?.domain, ...turnStats(telemetry) });
    record("Sarah", result.reply.content);
  };

  const drain = async () => { await turns; await writes; return transcript; };
  ws.on("close", async () => {
    if (!callSid) return;
    await turns;
    if (transcript) {
      const row = track(callSid);
      if (row.status === "initiated") row.status = "completed";
      const { status, businessName, businessDomain } = row;
      await tryConvexMutation("calls:completeCall", { callSid, status, businessName, businessDomain, ...turnStats(telemetry) });
    }
    await finishSummary(callSid, drain);
  });
  ws.on("error", () => { recordError(); console.warn("ConversationRelay socket error"); });
  ws.on("message", raw => {
    let event: RelayEvent | null;
    try { event = JSON.parse(raw.toString()); } catch { return console.warn("Ignored a ConversationRelay message that is not JSON"); }
    if (!event || typeof event !== "object") return;
    if (event.type === "setup") {
      callSid = callSidFromEvent(event, callSid);
      businessSlug ??= normalizeSlug(event.customParameters?.businessSlug);
      archetype ??= knownArchetype(event.customParameters?.archetype);
      if (callSid) {
        track(callSid);
        registerCall(callSid, drain);
      }
      void loadConversation();
      return;
    }
    if (event.type === "interrupt") {
      // Pick the reply now: a turn still waiting on the model may add a newer one before this runs.
      const reply = lastReply, heard = event.utteranceUntilInterrupt;
      if (reply && typeof heard === "string") turns = turns.then(() => markInterrupted(reply, heard));
      return;
    }
    if (event.type !== "prompt" || event.last === false) return;
    const callerText = String(event.voicePrompt ?? event.prompt ?? "").trim().slice(0, 2000);
    if (callerText) turns = turns.then(() => takeTurn(callerText)).catch(() => { recordError(); console.error("ConversationRelay turn failed"); });
  });
});

const port = Number(process.env.PORT || 3000);
server.listen(port, () => {
  console.log(`Listening on ${port}`);
  console.log(triggerConfigSummary());
  if (!signatureValidationEnabled()) console.warn("WARNING: TWILIO_VALIDATE_SIGNATURE=false, Twilio webhook signatures are NOT checked");
});
