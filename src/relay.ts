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
