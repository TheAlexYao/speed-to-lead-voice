import "dotenv/config";
import express from "express";
import { createServer } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import triggerRoutes, { triggerConfigSummary } from "./routes/trigger.js";
import { signatureValidationEnabled, validTwilioUpgrade, validateTwilioSignature } from "./twilio-signature.js";
import { RELAY_PATH, conversationRelayTwiml, relayUrl } from "./relay.js";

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
app.post("/twiml/conversation-relay", validateTwilioSignature, (_req, res) => {
  res.type("text/xml").send(conversationRelayTwiml({ url: relayUrl().toString(), welcomeGreeting: "Hi, thanks for reaching out. How can I help?" }));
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
  const callSid = url.searchParams.get("callSid");
  ws.on("message", async raw => {
    try {
      const event = JSON.parse(raw.toString()) as { type?: string; voicePrompt?: string; prompt?: string };
      const text = event.voicePrompt ?? event.prompt;
      if (event.type !== "prompt" || !text) return;
      const answer = await generateResponse(String(text));
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "text", token: answer, last: true }));
      if (callSid) { /* transcript persistence can be added when relay events provide stable call SID mapping */ }
    } catch (error) {
      console.error("ConversationRelay message failed", error);
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "text", token: "Sorry, I had trouble with that. Could you say that again?", last: true }));
    }
  });
});
async function generateResponse(userText: string): Promise<string> {
  const response = await fetch("https://api.cerebras.ai/v1/chat/completions", { method: "POST", headers: { Authorization: `Bearer ${required("CEREBRAS_API_KEY")}`, "Content-Type": "application/json" }, body: JSON.stringify({ model: process.env.CEREBRAS_MODEL || "llama-3.3-70b", stream: false, messages: [{ role: "system", content: "You are a concise, helpful business receptionist responding to a new lead. Ask one clear follow-up question when useful." }, { role: "user", content: userText }] }) });
  if (!response.ok) throw new Error(`Cerebras API returned ${response.status}`);
  const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
  return data.choices?.[0]?.message?.content || "Thanks for reaching out. How can I help?";
}
const port = Number(process.env.PORT || 3000);
server.listen(port, () => {
  console.log(`Listening on ${port}`);
  console.log(triggerConfigSummary());
  if (!signatureValidationEnabled()) console.warn("WARNING: TWILIO_VALIDATE_SIGNATURE=false, Twilio webhook signatures are NOT checked");
});
