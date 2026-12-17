import "dotenv/config";
import express from "express";
import { createServer } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import triggerRoutes, { triggerConfigSummary } from "./routes/trigger.js";
import { signatureValidationEnabled, validTwilioUpgrade, validateTwilioSignature } from "./twilio-signature.js";
import { RELAY_PATH, conversationRelayTwiml, relayUrl } from "./relay.js";
import { buildSystemPrompt, cleanForSpeech, inboundGreeting, knownArchetype } from "./prompts.js";
import { Conversation, callSidFromEvent, markInterrupted, validCallSid, type ChatMessage, type RelayEvent } from "./conversation.js";
import { errorMessage, findBusiness, normalizeSlug, tryConvexMutation } from "./convex.js";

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

const app = express();
app.use(express.urlencoded({ extended: false }));
app.use(express.json());
app.use("/api", triggerRoutes);
const server = createServer(app);
const wss = new WebSocketServer({ noServer: true });
const required = (key: string) => { const value = process.env[key]; if (!value) throw new Error(`Missing required environment variable: ${key}`); return value; };
app.get("/health", (_req, res) => res.json({ ok: true }));
// Inbound calls to the demo number. DEMO_BUSINESS_SLUG pins the line to one business; without it (or
// when that profile cannot be loaded) the caller gets the walk-up demo.
app.post("/twiml/conversation-relay", validateTwilioSignature, async (req, res) => {
  try {
    const callSid = validCallSid(req.body?.CallSid);
    const from = String(req.body?.From ?? "");
    const business = await findBusiness(normalizeSlug(process.env.DEMO_BUSINESS_SLUG));
    if (callSid) void tryConvexMutation("calls:logCallStart", { callSid, businessId: business?._id, caller: /^\+[1-9]\d{7,14}$/.test(from) ? from : undefined });
    const params = { callSid, businessSlug: business?.slug };
    res.type("text/xml").send(conversationRelayTwiml({ url: relayUrl(params).toString(), welcomeGreeting: inboundGreeting(business), parameters: params }));
  } catch (error) { console.error("Inbound call TwiML failed", error); res.status(500).send("Unable to answer call"); }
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
const RETRY_LINE = "Sorry, I had trouble with that. Could you say that again?";
wss.on("connection", (ws: WebSocket, request) => {
  const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);
  let callSid = validCallSid(url.searchParams.get("callSid"));
  let businessSlug = normalizeSlug(url.searchParams.get("businessSlug"));
  let archetype = knownArchetype(url.searchParams.get("archetype"));
  let conversation: Promise<Conversation> | undefined;
  let turn = 0;
  let lastReply: ChatMessage | undefined;
  // Turns run one at a time, so a fast talker cannot scramble the history. Transcript writes have
  // their own queue: they stay in order but never hold up speech.
  let turns = Promise.resolve();
  let writes = Promise.resolve();

  const loadConversation = () => conversation ??= findBusiness(businessSlug).then(business => new Conversation(buildSystemPrompt({ business, archetype })));
  const record = (speaker: "Caller" | "Sarah", text: string) => {
    writes = writes.then(async () => { if (callSid) await tryConvexMutation("calls:appendTranscript", { callSid, text: `${speaker}: ${text}` }); });
  };
  const say = (text: string) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "text", token: text, last: true })); };

  const takeTurn = async (callerText: string) => {
    if (ws.readyState !== WebSocket.OPEN) return;
    turn += 1;
    record("Caller", callerText);
    const history = await loadConversation();
    let answer = RETRY_LINE;
    try { answer = await generateResponse(history.withCaller(callerText), `call=${callSid?.slice(-6) ?? "unknown"} turn=${turn}`) || RETRY_LINE; }
    catch (error) { console.error("ConversationRelay turn failed:", errorMessage(error)); }
    say(answer);
    lastReply = history.addExchange(callerText, answer);
    record("Sarah", answer);
  };

  ws.on("error", error => console.warn("ConversationRelay socket error:", errorMessage(error)));
  ws.on("message", raw => {
    let event: RelayEvent | null;
    try { event = JSON.parse(raw.toString()); } catch { return console.warn("Ignored a ConversationRelay message that is not JSON"); }
    if (!event || typeof event !== "object") return;
    if (event.type === "setup") {
      callSid = callSidFromEvent(event, callSid);
      businessSlug ??= normalizeSlug(event.customParameters?.businessSlug);
      archetype ??= knownArchetype(event.customParameters?.archetype);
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
    if (callerText) turns = turns.then(() => takeTurn(callerText)).catch(error => console.error("ConversationRelay turn failed:", errorMessage(error)));
  });
});

// Returns the reply ready to be spoken, or "" when the model gave no usable text.
async function generateResponse(messages: ChatMessage[], label: string): Promise<string> {
  const model = process.env.CEREBRAS_MODEL || "gpt-oss-120b";
  const started = performance.now();
  let outcome = "error";
  try {
    const response = await fetch("https://api.cerebras.ai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${required("CEREBRAS_API_KEY")}`, "Content-Type": "application/json" },
      // gpt-oss always reasons, and those tokens count toward the cap: low effort keeps the phone
      // reply fast, and the cap leaves room for both.
      body: JSON.stringify({ model, stream: false, messages, max_completion_tokens: 500, ...(model.startsWith("gpt-oss") ? { reasoning_effort: "low" } : {}) }),
      signal: AbortSignal.timeout(10_000),
    });
    outcome = String(response.status);
    if (!response.ok) throw new Error(`Cerebras API returned ${response.status}`);
    const data = await response.json() as { choices?: Array<{ message?: { content?: string | null } }> };
    return cleanForSpeech(data.choices?.[0]?.message?.content ?? "");
  } finally {
    console.info(`Cerebras ${label} model=${model} status=${outcome} latency_ms=${Math.round(performance.now() - started)}`);
  }
}
const port = Number(process.env.PORT || 3000);
server.listen(port, () => {
  console.log(`Listening on ${port}`);
  console.log(triggerConfigSummary());
  if (!signatureValidationEnabled()) console.warn("WARNING: TWILIO_VALIDATE_SIGNATURE=false, Twilio webhook signatures are NOT checked");
});
