import { setTimeout as pause } from "node:timers/promises";
import { Conversation, type ChatMessage } from "./conversation.js";
import { seededBusinesses } from "./convex.js";
import { chat, type Telemetry } from "./llm.js";
import { joinLetters, lookupBusiness, matchSeed, mention, type Mention } from "./lookup.js";
import { buildSystemPrompt, cleanForSpeech, type Archetype, type BusinessProfile } from "./prompts.js";

const RETRY = "Sorry, I had trouble with that. Could you say that again?";

export function oneQuestion(text: string) {
  // A compound question can contain just one question mark.
  const first = joinLetters(cleanForSpeech(text)).replace(/\?.*$/, "?");
  const compound = /\b(?:what|when|where|how|who|can|could|do|are|is|may|would)\b[^.!?]*?(?=(?:,\s+(?:and\s+)?|\s+and\s+)(?:what|when|where|how|who|can you|could you|do you|are you|is there)\b.*\?$)/i;
  const match = compound.exec(first);
  if (match) return first.slice(0, match.index + match[0].length) + "?";
  return first.replace(/\b(name|zip(?: code)?|phone number) and (?:your |the )?(?:best )?(?:callback |phone )?(?:number|zip(?: code)?|name)\?/i, "$1?");
}

export class PhoneSession {
  readonly history: Conversation;
  private seeds?: Promise<BusinessProfile[]>;
  private previous = "";
  private turn = 0;
  private lastMention?: Mention;

  constructor(public business?: BusinessProfile, archetype?: Archetype, seeds?: BusinessProfile[]) {
    this.history = new Conversation(buildSystemPrompt({ business, archetype }));
    if (!business && !archetype) this.seeds = seeds ? Promise.resolve(seeds) : seededBusinesses();
  }

  private async personalize(input: Mention, raw: string, say: (line: string) => void) {
    const same = input.domain ? input.domain === this.lastMention?.domain : input.name === this.lastMention?.name && input.city === this.lastMention.city;
    if (same) return;
    // The directory is already warming during the greeting. Never wait on a slow Convex
    // connection before speaking the lookup acknowledgment.
    const seeds = await Promise.race([this.seeds!, pause(100, [])]);
    const seed = matchSeed(input, seeds);
    if (!seed && !input.domain && this.business && !/look up|switch to/i.test(raw)) return;
    const profile = seed ?? await lookupBusiness(input, () => say("One second while I pull up the business."));
    if (!profile) return;
    this.business = input.domain && !profile.domain ? { ...profile, domain: input.domain } : profile;
    this.history.systemPrompt = buildSystemPrompt({ business: this.business });
    this.lastMention = input;
  }

  async respond(raw: string, say: (line: string) => void): Promise<{ reply: ChatMessage; telemetry?: Telemetry }> {
    this.turn++;
    let caller = raw;
    if (this.seeds) {
      caller = joinLetters(raw).replace(/\b([a-z]+),?\s+\1\b/i, "$1");
      const input = mention(caller, this.previous, this.turn === 1);
      const spelling = raw.match(/\b[a-z](?:[\s-]+[a-z]){2,}\b/i)?.[0];
      this.previous = spelling ? joinLetters(spelling) : input?.name ?? "";
      if (spelling && !input?.domain && !this.business) {
        const answer = "Got it. What's the website ending?";
        say(answer);
        return { reply: this.history.addExchange(caller, answer) };
      }
      if (input) {
        if (input.domain) caller = caller.replace(/^(?:dot\s+|\.)[a-z]{2,24}\b/i, input.domain);
        await this.personalize(input, raw, say);
      }
    }
    const { text, telemetry } = await chat(this.history.withCaller(caller), { turn: this.turn });
    const answer = oneQuestion(text) || RETRY;
    say(answer);
    return { reply: this.history.addExchange(caller, answer), telemetry };
  }
}
