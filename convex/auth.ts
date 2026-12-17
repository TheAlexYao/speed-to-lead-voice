import { v } from "convex/values";

// An ordinary ConvexHttpClient has no operator identity. Verify a short-lived, purpose-specific
// signature before reading or writing call records. The shared secret stays out of Convex arguments.
export const proof = { at: v.optional(v.number()), signature: v.optional(v.string()) };

export type Proof = { at?: number; signature?: string };

export async function authorized(scope: string, { at, signature }: Proof) {
  const secret = process.env.STLV_TRIGGER_SECRET;
  if (!secret || !at || Math.abs(Date.now() - at) > 60_000 || !signature || !/^[a-f0-9]{64}$/.test(signature)) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const bytes = Uint8Array.from(signature.match(/../g)!, pair => parseInt(pair, 16));
  return crypto.subtle.verify("HMAC", key, bytes, encoder.encode(`${scope}:${at}`));
}

// Never let the proof fields reach an inserted or patched row.
export function withoutProof<T extends Proof>(args: T): Omit<T, "at" | "signature"> {
  const { at: _at, signature: _signature, ...rest } = args;
  return rest;
}
