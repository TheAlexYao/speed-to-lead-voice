import { mutation, type MutationCtx } from "./_generated/server";
import { v } from "convex/values";

const urgency = v.union(v.literal("P1"), v.literal("P2"), v.literal("P3"));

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

export const completeCall = mutation({
  args: { callSid: v.string(), status: v.string(), durationSeconds: v.optional(v.number()), recordingUrl: v.optional(v.string()), transcript: v.optional(v.string()), summary: v.optional(v.string()), urgencyRating: v.optional(urgency), dispatchedAt: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const call = await findOrCreateCall(ctx, args.callSid);
    await ctx.db.patch(call._id, { ...args, updatedAt: Date.now() });
    if (call.leadId) await ctx.db.patch(call.leadId, { status: leadStatus(args.status) });
    if (call.businessId && args.urgencyRating === "P1") {
      const business = await ctx.db.get(call.businessId);
      if (business?.ownerNotificationPhone) await ctx.db.patch(call._id, { dispatchedAt: args.dispatchedAt ?? Date.now() });
    }
    return { callId: call._id, businessId: call.businessId, leadId: call.leadId, urgencyRating: args.urgencyRating, status: args.status };
  },
});
