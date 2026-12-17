import { internalMutation, query } from "./_generated/server";
import { v } from "convex/values";
import { authorized, proof } from "./auth";

function normalizePhone(value: string): string {
  const compact = value.trim().replace(/[\s().-]/g, "");
  if (/^\+\d{7,15}$/.test(compact)) return compact;
  if (/^\d{10,15}$/.test(compact)) return `+${compact}`;
  return value.trim();
}

// The owner's alert number is private. Only a signed server request may see it.
function withOwnerPhone<T extends { ownerNotificationPhone?: string }>(row: T | null, signed: boolean) {
  if (!row) return null;
  if (signed) return row;
  const { ownerNotificationPhone: _private, ...rest } = row;
  return rest;
}

// Internal: only the Convex CLI or dashboard can write profiles (npm run seed:demo), never a public client.
export const upsert = internalMutation({
  args: {
    slug: v.string(), name: v.string(), phone: v.optional(v.string()),
    emergencyTiers: v.optional(v.string()), serviceArea: v.optional(v.string()),
    customPrompt: v.optional(v.string()), ownerNotificationPhone: v.optional(v.string()),
    twilioPhoneNumber: v.optional(v.string()), greeting: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { twilioPhoneNumber, ...rest } = args;
    const row = twilioPhoneNumber ? { ...rest, twilioPhoneNumber: normalizePhone(twilioPhoneNumber) } : rest;
    const existing = await ctx.db.query("businesses").withIndex("by_slug", q => q.eq("slug", args.slug)).unique();
    if (existing) { await ctx.db.patch(existing._id, row); return existing._id; }
    return await ctx.db.insert("businesses", { ...row, createdAt: Date.now() });
  },
});

export const getBySlug = query({
  args: { slug: v.string(), ...proof },
  handler: async (ctx, args) => {
    const row = await ctx.db.query("businesses").withIndex("by_slug", q => q.eq("slug", args.slug)).unique();
    return withOwnerPhone(row, await authorized(args.slug, args));
  },
});

// Routes an inbound call to the business that owns the dialed Twilio number.
export const getByTwilioPhone = query({
  args: { twilioPhoneNumber: v.string(), ...proof },
  handler: async (ctx, args) => {
    const row = await ctx.db.query("businesses").withIndex("by_twilio_phone", q => q.eq("twilioPhoneNumber", normalizePhone(args.twilioPhoneNumber))).unique();
    return withOwnerPhone(row, await authorized(args.twilioPhoneNumber, args));
  },
});

// No contact or notification numbers belong in the walk-up directory.
export const listProfiles = query({
  args: {},
  handler: async ctx => (await ctx.db.query("businesses").take(100))
    .map(({ _id, slug, name, serviceArea, emergencyTiers, customPrompt }) =>
      ({ _id, slug, name, serviceArea, emergencyTiers, customPrompt })),
});
