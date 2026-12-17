import { mutation } from "./_generated/server";
import { ConvexError, v } from "convex/values";

const urgency = v.union(v.literal("P1"), v.literal("P2"), v.literal("P3"));

export const createLead = mutation({
  args: { phone: v.string(), name: v.optional(v.string()), businessId: v.optional(v.id("businesses")), source: v.string(), initialIssue: v.optional(v.string()) },
  handler: async (ctx, args) => ctx.db.insert("leads", { ...args, status: "new", createdAt: Date.now() }),
});

export const logCallStart = mutation({
  args: { callSid: v.string(), leadId: v.optional(v.id("leads")), businessId: v.optional(v.id("businesses")), caller: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("calls").withIndex("by_call_sid", q => q.eq("callSid", args.callSid)).unique();
    if (existing) return existing._id;
    return await ctx.db.insert("calls", { ...args, status: "initiated", createdAt: Date.now(), updatedAt: Date.now() });
  },
});

export const appendTranscript = mutation({
  args: { callSid: v.string(), text: v.string() },
  handler: async (ctx, { callSid, text }) => {
    const call = await ctx.db.query("calls").withIndex("by_call_sid", q => q.eq("callSid", callSid)).unique();
    if (!call) throw new ConvexError("Call not found");
    const transcript = [call.transcript, text].filter(Boolean).join("\n").slice(-30000);
    await ctx.db.patch(call._id, { transcript, updatedAt: Date.now() });
    return call._id;
  },
});

export const completeCall = mutation({
  args: { callSid: v.string(), status: v.string(), durationSeconds: v.optional(v.number()), recordingUrl: v.optional(v.string()), transcript: v.optional(v.string()), summary: v.optional(v.string()), urgencyRating: v.optional(urgency), dispatchedAt: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const call = await ctx.db.query("calls").withIndex("by_call_sid", q => q.eq("callSid", args.callSid)).unique();
    if (!call) throw new ConvexError("Call not found");
    await ctx.db.patch(call._id, { ...args, updatedAt: Date.now() });
    if (call.leadId) await ctx.db.patch(call.leadId, { status: args.status === "completed" ? "contacted" : args.status });
    if (call.businessId && args.urgencyRating === "P1") {
      const business = await ctx.db.get(call.businessId);
      if (business?.ownerNotificationPhone) await ctx.db.patch(call._id, { dispatchedAt: args.dispatchedAt ?? Date.now() });
    }
    return { callId: call._id, businessId: call.businessId, leadId: call.leadId, urgencyRating: args.urgencyRating, status: args.status };
  },
});
