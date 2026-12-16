import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  businesses: defineTable({
    name: v.string(),
    phone: v.optional(v.string()),
    greeting: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_name", ["name"]),
  calls: defineTable({
    caller: v.string(),
    businessId: v.optional(v.id("businesses")),
    twilioCallSid: v.optional(v.string()),
    status: v.string(),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_caller", ["caller"]),
});
