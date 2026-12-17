export interface ChatMessage { role: "system" | "user" | "assistant"; content: string }

// 12 caller/assistant exchanges, not counting the system prompt at index 0.
export const MAX_HISTORY_MESSAGES = 24;
// The opening exchanges usually hold the business name (walk-up demo) and the caller's problem, so
// they are kept and the oldest exchanges after them are dropped first.
const PINNED_MESSAGES = 4;

// One phone call's memory. Messages are added as whole exchanges, so the model always sees caller
// and assistant turns alternate.
export class Conversation {
  private turns: ChatMessage[] = [];

  constructor(private readonly systemPrompt: string) {}

  get messages(): ChatMessage[] {
    return [{ role: "system", content: this.systemPrompt }, ...this.turns];
  }

  // What to send to the model for a new caller utterance.
  withCaller(text: string): ChatMessage[] {
    return [...this.messages, { role: "user", content: text }];
  }

  // Returns the stored reply, so an interruption can be recorded on it later.
  addExchange(caller: string, assistant: string): ChatMessage {
    const reply: ChatMessage = { role: "assistant", content: assistant };
    this.turns.push({ role: "user", content: caller }, reply);
    const excess = this.turns.length - MAX_HISTORY_MESSAGES;
    if (excess > 0) this.turns.splice(PINNED_MESSAGES, excess);
    return reply;
  }
}

// Cuts a reply down to what the caller heard before talking over it. Text that is not part of the
// reply (Twilio also reports interruptions of the greeting) changes nothing.
export function markInterrupted(reply: ChatMessage, heard: string): void {
  const spoken = heard.trim();
  const start = reply.content.indexOf(spoken);
  if (start < 0) return;
  reply.content = `${reply.content.slice(0, start + spoken.length)} [caller interrupted]`.trim();
}

export interface RelayEvent {
  type?: string;
  callSid?: unknown;
  customParameters?: Record<string, unknown>;
  voicePrompt?: unknown;
  prompt?: unknown;
  utteranceUntilInterrupt?: unknown;
  last?: boolean;
}

export const validCallSid = (value: unknown): string | undefined =>
  typeof value === "string" && /^[A-Za-z0-9_-]{2,64}$/.test(value) ? value : undefined;

// ConversationRelay's setup event names the call it belongs to, so it wins over the URL's callSid.
// Outbound calls have no callSid in the URL at all (the TwiML is built before the call exists).
export const callSidFromEvent = (event: RelayEvent, current: string | undefined): string | undefined =>
  (event.type === "setup" ? validCallSid(event.callSid) : undefined) ?? current;
