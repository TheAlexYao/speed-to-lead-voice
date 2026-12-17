import { query, mutation, type MutationCtx } from "./_generated/server";
import { v } from "convex/values";
import { callDetails } from "./schema";

// logCallStart, the live transcript and Twilio's status callback can arrive in any order, so whichever
// lands first creates the row.
async function findOrCreateCall(ctx: MutationCtx, callSid: string) {
  const existing = await ctx.db.query("calls").withIndex("by_call_sid", q => q.eq("callSid", callSid)).unique();
  if (existing) return existing;
  const now = Date.now();
  const id = await ctx.db.insert("calls", { callSid, status: "initiated", createdAt: now, updatedAt: now });
  return (await ctx.db.get(id))!;
}

const leadStatus = (callStatus: string) => callStatus === "completed" ? "contacted" : callStatus;

export const createLead = mutation({
  args: { phone: v.string(), name: v.optional(v.string()), businessId: v.optional(v.id("businesses")), source: v.string(), initialIssue: v.optional(v.string()) },
  handler: async (ctx, args) => ctx.db.insert("leads", { ...args, status: "new", createdAt: Date.now() }),
});

export const logCallStart = mutation({
  args: { callSid: v.string(), leadId: v.optional(v.id("leads")), businessId: v.optional(v.id("businesses")), caller: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const call = await findOrCreateCall(ctx, args.callSid);
    // Only fills gaps; the status is left alone because the call may already have ended.
    await ctx.db.patch(call._id, { caller: call.caller ?? args.caller, leadId: call.leadId ?? args.leadId, businessId: call.businessId ?? args.businessId, updatedAt: Date.now() });
    // completeCall could not update a lead it did not know about yet.
    if (args.leadId && !call.leadId && call.status !== "initiated") await ctx.db.patch(args.leadId, { status: leadStatus(call.status) });
    return call._id;
  },
});

export const appendTranscript = mutation({
  args: { callSid: v.string(), text: v.string() },
  handler: async (ctx, { callSid, text }) => {
    const call = await findOrCreateCall(ctx, callSid);
    const transcript = [call.transcript, text].filter(Boolean).join("\n").slice(-30000);
    await ctx.db.patch(call._id, { transcript, updatedAt: Date.now() });
    return call._id;
  },
});

const terminal = ["completed", "busy", "failed", "no-answer", "canceled"];

export const completeCall = mutation({
  args: {
    callSid: v.string(), status: v.string(), durationSeconds: v.optional(v.number()), recordingUrl: v.optional(v.string()),
    transcript: v.optional(v.string()), dispatchedAt: v.optional(v.number()), ...callDetails,
  },
  handler: async (ctx, args) => {
    const call = await findOrCreateCall(ctx, args.callSid);
    const status = terminal.includes(call.status) ? call.status : args.status;
    const patch = { ...args, status };
    if (call.summary) {
      // A late status callback or second worker cannot overwrite the original intake.
      for (const key of ["summary", "urgencyRating", "callerName", "issue", "zipCode", "callbackWindow", "isHomeownerOrAuthorized"] as const) delete patch[key];
    }
    await ctx.db.patch(call._id, { ...patch, updatedAt: Date.now() });
    if (call.leadId && call.status !== status) await ctx.db.patch(call.leadId, { status: leadStatus(status) });
    return { callId: call._id, businessId: call.businessId, leadId: call.leadId, urgencyRating: call.urgencyRating ?? args.urgencyRating, status };
  },
});

// An ordinary ConvexHttpClient has no operator identity. Verify a short-lived, purpose-specific
// signature before reading any call records. The shared secret stays out of Convex arguments.
const proof = { at: v.optional(v.number()), signature: v.optional(v.string()) };
async function authorized(scope: string, { at, signature }: { at?: number; signature?: string }) {
  const secret = process.env.STLV_TRIGGER_SECRET;
  if (!secret || !at || Math.abs(Date.now() - at) > 60_000 || !signature || !/^[a-f0-9]{64}$/.test(signature)) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const bytes = Uint8Array.from(signature.match(/../g)!, pair => parseInt(pair, 16));
  return crypto.subtle.verify("HMAC", key, bytes, encoder.encode(`${scope}:${at}`));
}

export const claimSummary = mutation({
  args: { callSid: v.string(), ...proof },
  handler: async (ctx, args) => {
    if (!await authorized(args.callSid, args)) return false;
    const call = await findOrCreateCall(ctx, args.callSid);
    if (call.summary || (call.summaryClaimedAt ?? 0) > Date.now() - 30_000) return null;
    if (!call.transcript) return false;
    await ctx.db.patch(call._id, { summaryClaimedAt: Date.now() });
    return call.transcript;
  },
});

export const listRecent = query({
  args: proof,
  handler: async (ctx, args) => {
    if (!await authorized("recent", args)) return [];
    const rows = await ctx.db.query("calls").order("desc").take(100);
    return rows.filter(r => r.callSid).map(r => ({
      callSid: r.callSid, status: r.status, durationSeconds: r.durationSeconds, businessName: r.businessName,
      urgencyRating: r.urgencyRating, summary: r.summary, turnCount: r.turnCount, avgLatencyMs: r.avgLatencyMs,
      latenciesMs: r.latenciesMs, fallbackCount: r.fallbackCount, createdAt: r.createdAt,
      caller: r.caller && /^\+\d{8,15}$/.test(r.caller) ? r.caller.slice(0, 5) + "***" + r.caller.slice(-3) : undefined,
    }));
  },
});
