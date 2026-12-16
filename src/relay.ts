import twilio from "twilio";

// Builds the <Connect><ConversationRelay> TwiML used for every call. ConversationRelay speaks the
// text our WebSocket handler sends back, using ElevenLabs through Twilio (no ElevenLabs API key
// needed). ELEVENLABS_VOICE_ID is optional; without it Twilio uses its default ElevenLabs voice.
export function conversationRelayTwiml(opts: { url: string; welcomeGreeting: string }): string {
  const voice = process.env.ELEVENLABS_VOICE_ID;
  const twiml = new twilio.twiml.VoiceResponse();
  twiml.connect().conversationRelay({
    url: opts.url,
    welcomeGreeting: opts.welcomeGreeting,
    ttsProvider: "ElevenLabs",
    ...(voice ? { voice } : {}),
  });
  return twiml.toString();
}

export const RELAY_PATH = "/ws/conversation-relay";

// The ConversationRelay WebSocket URL Twilio connects to. RELAY_WS_URL wins when set; otherwise it
// is derived from PUBLIC_BASE_URL (https -> wss, http -> ws for local runs). The path is always
// RELAY_PATH. Optional query params (businessSlug, archetype, leadId) ride along in the URL.
export function relayUrl(params: Record<string, string | undefined> = {}): URL {
  let url: URL;
  if (process.env.RELAY_WS_URL) {
    url = new URL(process.env.RELAY_WS_URL);
  } else {
    const base = process.env.PUBLIC_BASE_URL;
    if (!base) throw new Error("Missing PUBLIC_BASE_URL (needed to derive the relay WebSocket URL)");
    url = new URL(base);
    url.protocol = url.protocol === "http:" ? "ws:" : "wss:";
  }
  url.pathname = RELAY_PATH;
  url.search = "";
  url.hash = "";
  for (const [key, value] of Object.entries(params)) if (value) url.searchParams.set(key, value);
  return url;
}
