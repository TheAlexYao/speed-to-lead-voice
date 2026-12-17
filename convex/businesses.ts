import { mutation, query } from "./_generated/server";
import { v } from "convex/values";

export const upsert = mutation({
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
