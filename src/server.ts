import "dotenv/config";
import express from "express";
import { createServer } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import twilio from "twilio";

const app = express();
app.use(express.urlencoded({ extended: false }));
app.use(express.json());
const server = createServer(app);
const wss = new WebSocketServer({ noServer: true });
const required = (key: string) => {
  const value = process.env[key];
  if (!value) throw new Error(`Missing required environment variable: ${key}`);
  return value;
};

app.get("/health", (_req, res) => res.json({ ok: true }));

// Enable request signature validation with twilio.validateRequest before production use.
app.post("/webhooks/twilio/sms", async (req, res) => {
  try {
    const from = String(req.body.From ?? "");
    if (!/^\+[1-9]\d{7,14}$/.test(from)) return res.status(400).send("Invalid From number");
    const accountSid = required("TWILIO_ACCOUNT_SID");
    const authToken = required("TWILIO_AUTH_TOKEN");
    const callerId = required("TWILIO_PHONE_NUMBER");
    const baseUrl = required("PUBLIC_BASE_URL").replace(/\/$/, "");
    const client = twilio(accountSid, authToken);
    const call = await client.calls.create({
      to: from,
      from: callerId,
      url: `${baseUrl}/twiml/conversation-relay`,
      method: "POST",
      statusCallback: `${baseUrl}/webhooks/twilio/call-status`,
      statusCallbackMethod: "POST",
    });
    // Optional Convex persistence; failures don't conceal the call SID from Twilio.
    if (process.env.CONVEX_URL) {
      console.info("Call created; configure a Convex mutation to persist call", call.sid);
    }
    res.type("text/xml").send("<Response></Response>");
  } catch (error) {
    console.error("Unable to start outbound lead call", error);
    res.status(500).send("Unable to start call");
  }
});

app.post("/twiml/conversation-relay", (_req, res) => {
  const host = new URL(required("PUBLIC_BASE_URL")).host;
  const twiml = new twilio.twiml.VoiceResponse();
  // ConversationRelay handles speech playback; streamed response text is sent by the WS handler.
  twiml.connect().conversationRelay({ url: `wss://${host}/conversation-relay`, welcomeGreeting: "Hi, thanks for reaching out. How can I help?" });
  res.type("text/xml").send(twiml.toString());
});

app.post("/webhooks/twilio/call-status", (_req, res) => res.sendStatus(204));

server.on("upgrade", (request, socket, head) => {
  if (request.url !== "/conversation-relay") return socket.destroy();
  wss.handleUpgrade(request, socket, head, (ws) => wss.emit("connection", ws, request));
});

wss.on("connection", (ws: WebSocket) => {
  ws.on("message", async (raw) => {
    try {
      const event = JSON.parse(raw.toString()) as { type?: string; voicePrompt?: string; prompt?: string; [key: string]: unknown };
      const text = event.voicePrompt ?? event.prompt;
      if (event.type !== "prompt" || !text) return;
      const response = await streamCerebras(String(text));
      // ConversationRelay text-token protocol: relay performs caller-facing speech output.
      ws.send(JSON.stringify({ type: "text", token: response, last: true }));
      // Optional Flash synthesis call demonstrates audio generation for downstream playback adapters.
      // Raw audio is deliberately not sent through the ConversationRelay text protocol.
      void synthesizeFlash(response).catch((err) => console.error("ElevenLabs synthesis failed", err));
    } catch (error) {
      console.error("ConversationRelay message failed", error);
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "text", token: "Sorry, I had trouble with that. Could you say that again?", last: true }));
    }
  });
});

async function streamCerebras(userText: string): Promise<string> {
  const response = await fetch("https://api.cerebras.ai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${required("CEREBRAS_API_KEY")}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: process.env.CEREBRAS_MODEL || "llama-3.3-70b", stream: false, messages: [
      { role: "system", content: "You are a concise, helpful business receptionist responding to a new lead. Ask one clear follow-up question when useful." },
      { role: "user", content: userText },
    ] }),
  });
  if (!response.ok) throw new Error(`Cerebras API returned ${response.status}`);
  const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
  return data.choices?.[0]?.message?.content ?? "Thanks for reaching out. How can I help?";
}

async function synthesizeFlash(text: string): Promise<Buffer> {
  const voiceId = required("ELEVENLABS_VOICE_ID");
  const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}/stream`, {
    method: "POST",
    headers: { "xi-api-key": required("ELEVENLABS_API_KEY"), "Content-Type": "application/json", Accept: "audio/mpeg" },
    body: JSON.stringify({ text, model_id: "eleven_flash_v2_5", output_format: "mp3_44100_128" }),
  });
  if (!response.ok) throw new Error(`ElevenLabs API returned ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

const port = Number(process.env.PORT || 3000);
server.listen(port, () => console.log(`Listening on ${port}`));
