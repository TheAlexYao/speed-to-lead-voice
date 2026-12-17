import { createHmac } from "node:crypto";
import { ConvexHttpClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";
import { ConvexError } from "convex/values";
import type { BusinessProfile } from "./prompts.js";

// Convex is bookkeeping and personalization; a live call must never wait long for it or fail with it.
const TIMEOUT_MS = 3000;
const PROFILE_TTL_MS = 60_000;

function convexClient() {
  const url = process.env.CONVEX_URL || process.env.NEXT_PUBLIC_CONVEX_URL;
  return url ? new ConvexHttpClient(url) : undefined;
}
export const convexConfigured = () => Boolean(process.env.CONVEX_URL || process.env.NEXT_PUBLIC_CONVEX_URL);

function withTimeout<T>(work: Promise<T>, label: string): Promise<T> {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} timed out after ${TIMEOUT_MS}ms`)), TIMEOUT_MS);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

// Deterministic signing scope for each protected Convex function. The server always attaches the
// short-lived HMAC proof here, so callers never pass a secret or hand-build proof args.
function scopeFor(name: string, args: Record<string, unknown>): string | undefined {
  if (name === "calls:createLead") return "createLead";
  if (name === "calls:listRecent") return "recent";
  if (name === "businesses:getBySlug") return typeof args.slug === "string" ? args.slug : undefined;
  if (name === "businesses:getByTwilioPhone") return typeof args.twilioPhoneNumber === "string" ? args.twilioPhoneNumber : undefined;
  return typeof args.callSid === "string" ? args.callSid : undefined;
}

function signedArgs(name: string, args: Record<string, unknown>) {
  const scope = scopeFor(name, args);
  return scope ? { ...args, ...operatorProof(scope) } : args;
}

// Runs a Convex mutation; resolves to undefined when Convex is not configured, rejects on failure.
export async function convexMutation(name: string, args: Record<string, unknown>): Promise<any> {
  const client = convexClient();
  if (!client) return undefined;
  return withTimeout(client.mutation(makeFunctionReference<"mutation", any, any>(name), signedArgs(name, args)), name);
}

// Convex errors may include arguments such as transcript text. Log only the function name.
export async function tryConvexMutation(name: string, args: Record<string, unknown>): Promise<any> {
  try { return await convexMutation(name, args); }
  catch { console.warn(`Convex ${name} failed; the call continues`); return undefined; }
}

// Convex validation errors can quote the rejected arguments, so that part and any phone number are
// left out of the logs.
export const errorMessage = (error: unknown) =>
  (error instanceof Error ? error.message : String(error)).split(/\bObject:/)[0].replace(/\+?\d{10,15}/g, "[number]").trim().slice(0, 300);

// convex/calls.ts now creates a missing call row. Functions deployed before that change still throw
// ConvexError("Call not found"), or a plain Error whose message only a dev deployment shows.
export const isCallNotFound = (error: unknown): boolean =>
  (error instanceof ConvexError && error.data === "Call not found") || (error instanceof Error && error.message.includes("Call not found"));

export function normalizeSlug(value: unknown): string | undefined {
  return typeof value === "string" && /^[a-z0-9-]{2,64}$/i.test(value.trim()) ? value.trim().toLowerCase() : undefined;
}

// The greeting (TwiML webhook) and the system prompt (WebSocket) look up the same business seconds
// apart. The short cache keeps them consistent and gives the first reply no extra wait.
const profiles = new Map<string, { business: BusinessProfile; at: number }>();

// Never throws: an unknown slug, missing configuration or a Convex failure all return undefined.
export async function findBusiness(slug: string | undefined): Promise<BusinessProfile | undefined> {
  if (!slug) return undefined;
  const cached = profiles.get(slug);
  if (cached && Date.now() - cached.at < PROFILE_TTL_MS) return cached.business;
  try {
    const client = convexClient(); // throws on a malformed CONVEX_URL, such as a .convex.site address
    if (!client) return undefined;
    const business = await withTimeout(client.query(makeFunctionReference<"query", any, any>("businesses:getBySlug"), { slug, ...operatorProof(slug) }), "businesses:getBySlug") as BusinessProfile | null;
    if (!business) { profiles.delete(slug); console.warn(`No business profile for slug "${slug}"`); return undefined; }
    profiles.set(slug, { business, at: Date.now() });
    return business;
  } catch (error) {
    console.warn(`Business lookup for "${slug}" failed:`, errorMessage(error).startsWith("Invalid deployment address") ? "Invalid deployment address" : "profile unavailable");
    return cached?.business;
  }
}

export function normalizePhone(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const compact = value.trim().replace(/[\s().-]/g, "");
  if (/^\+\d{7,15}$/.test(compact)) return compact;
  if (/^\d{10,15}$/.test(compact)) return `+${compact}`;
  return undefined;
}

// Routes an inbound call by the Twilio number it was dialed on. Never throws: an unknown number,
// missing configuration or a Convex failure all return undefined, so the caller can try the next rule.
const profilesByPhone = new Map<string, { business: BusinessProfile; at: number }>();
export async function findBusinessByPhone(phone: string | undefined): Promise<BusinessProfile | undefined> {
  const normalized = normalizePhone(phone);
  if (!normalized) return undefined;
  const cached = profilesByPhone.get(normalized);
  if (cached && Date.now() - cached.at < PROFILE_TTL_MS) return cached.business;
  try {
    const client = convexClient();
    if (!client) return undefined;
    const business = await withTimeout(client.query(makeFunctionReference<"query", any, any>("businesses:getByTwilioPhone"), { twilioPhoneNumber: normalized, ...operatorProof(normalized) }), "businesses:getByTwilioPhone") as BusinessProfile | null;
    if (!business) { profilesByPhone.delete(normalized); return undefined; }
    profilesByPhone.set(normalized, { business, at: Date.now() });
    return business;
  } catch (error) {
    console.warn(`Business lookup for the dialed number failed:`, errorMessage(error).startsWith("Invalid deployment address") ? "Invalid deployment address" : "profile unavailable");
    return cached?.business;
  }
}

export async function convexQuery<T>(name: string, args: Record<string, unknown> = {}) {
  const client = convexClient();
  if (!client) return undefined;
  return withTimeout(client.query(makeFunctionReference<"query", any, T>(name), signedArgs(name, args)), name);
}

// Warm the small directory at relay setup, before the caller starts spelling a name.
let directory: Promise<BusinessProfile[]> | undefined;
let refreshAt = 0;
export function seededBusinesses() {
  if (!directory || Date.now() >= refreshAt) {
    refreshAt = Date.now() + PROFILE_TTL_MS;
    directory = convexQuery<BusinessProfile[]>("businesses:listProfiles")
      .then(rows => Array.isArray(rows) ? rows : []).catch(() => []);
  }
  return directory;
}

// Short-lived proof for sensitive Convex reads. Never put the trigger secret in function args.
export function operatorProof(scope: string) {
  const secret = process.env.STLV_TRIGGER_SECRET;
  const at = Date.now();
  return secret ? { at, signature: createHmac("sha256", secret).update(`${scope}:${at}`).digest("hex") } : {};
}
