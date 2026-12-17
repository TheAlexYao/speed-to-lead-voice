import { internalMutation, query } from "./_generated/server";
import { v } from "convex/values";
import { authorized, proof } from "./auth";

const E164 = /^\+[1-9]\d{7,14}$/;

function normalizePhone(value: string): string {
  return value.trim().replace(/[\s().-]/g, "");
}

// Unsigned callers only see a strict public allowlist. Contact numbers, Twilio numbers,
// greetings, and customPrompt require a signed server request.
function projectBusiness<T extends {
  _id: unknown; slug: string; name: string; serviceArea?: string; emergencyTiers?: string;
}>(row: T | null, signed: boolean) {
  if (!row) return null;
  if (signed) return row;
  return {
    _id: row._id,
    slug: row.slug,
    name: row.name,
    serviceArea: row.serviceArea,
    emergencyTiers: row.emergencyTiers,
  };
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
    let normalizedPhone: string | undefined;
    if (twilioPhoneNumber !== undefined) {
      normalizedPhone = normalizePhone(twilioPhoneNumber);
      if (!E164.test(normalizedPhone)) throw new Error("twilioPhoneNumber must be valid E.164 (e.g. +17275551234)");
      const owners = await ctx.db.query("businesses").withIndex("by_twilio_phone", q => q.eq("twilioPhoneNumber", normalizedPhone)).take(2);
      if (owners.some(b => b.slug !== args.slug)) throw new Error("twilioPhoneNumber is already assigned to another business");
    }
    const row = normalizedPhone !== undefined ? { ...rest, twilioPhoneNumber: normalizedPhone } : rest;
    const existing = await ctx.db.query("businesses").withIndex("by_slug", q => q.eq("slug", args.slug)).unique();
    if (existing) { await ctx.db.patch(existing._id, row); return existing._id; }
    return await ctx.db.insert("businesses", { ...row, createdAt: Date.now() });
  },
});

export const getBySlug = query({
  args: { slug: v.string(), ...proof },
  handler: async (ctx, args) => {
    const row = await ctx.db.query("businesses").withIndex("by_slug", q => q.eq("slug", args.slug)).unique();
    return projectBusiness(row, await authorized(`businesses:getBySlug:${args.slug}`, args));
  },
});

// Routes an inbound call to the business that owns the dialed Twilio number.
export const getByTwilioPhone = query({
  args: { twilioPhoneNumber: v.string(), ...proof },
  handler: async (ctx, args) => {
    const normalized = normalizePhone(args.twilioPhoneNumber);
    if (!E164.test(normalized)) return null;
    const row = await ctx.db.query("businesses").withIndex("by_twilio_phone", q => q.eq("twilioPhoneNumber", normalized)).unique();
    return projectBusiness(row, await authorized(`businesses:getByTwilioPhone:${normalized}`, args));
  },
});

// Full walk-up directory (including customPrompt) requires a signed server request.
export const listProfiles = query({
  args: proof,
  handler: async (ctx, args) => {
    if (!await authorized("businesses:listProfiles", args)) return [];
    return (await ctx.db.query("businesses").take(100))
      .map(({ _id, slug, name, serviceArea, emergencyTiers, customPrompt }) =>
        ({ _id, slug, name, serviceArea, emergencyTiers, customPrompt }));
  },
});
