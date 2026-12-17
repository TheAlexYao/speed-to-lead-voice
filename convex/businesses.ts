import { internalMutation, query } from "./_generated/server";
import { v } from "convex/values";

// Internal: only the Convex CLI or dashboard can write profiles (npm run seed:demo), never a public client.
export const upsert = internalMutation({
  args: {
    slug: v.string(), name: v.string(), phone: v.optional(v.string()),
    emergencyTiers: v.optional(v.string()), serviceArea: v.optional(v.string()),
    customPrompt: v.optional(v.string()), ownerNotificationPhone: v.optional(v.string()),
    greeting: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("businesses").withIndex("by_slug", q => q.eq("slug", args.slug)).unique();
    if (existing) { await ctx.db.patch(existing._id, args); return existing._id; }
    return await ctx.db.insert("businesses", { ...args, createdAt: Date.now() });
  },
});

export const getBySlug = query({
  args: { slug: v.string() },
  handler: async (ctx, { slug }) => ctx.db.query("businesses").withIndex("by_slug", q => q.eq("slug", slug)).unique(),
});

// No contact or notification numbers belong in the walk-up directory.
export const listProfiles = query({
  args: {},
  handler: async ctx => (await ctx.db.query("businesses").take(100))
    .map(({ _id, slug, name, serviceArea, emergencyTiers, customPrompt }) =>
      ({ _id, slug, name, serviceArea, emergencyTiers, customPrompt })),
});
