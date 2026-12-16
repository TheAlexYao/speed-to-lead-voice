import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

const urgency = v.union(v.literal("P1"), v.literal("P2"), v.literal("P3"));

export default defineSchema({
  businesses: defineTable({
    slug: v.string(),
    name: v.string(),
    phone: v.optional(v.string()),
    emergencyTiers: v.optional(v.string()),
    serviceArea: v.optional(v.string()),
    customPrompt: v.optional(v.string()),
    ownerNotificationPhone: v.optional(v.string()),
    greeting: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_slug", ["slug"]).index("by_name", ["name"]),
  prospects: defineTable({
    phone: v.string(),
    name: v.optional(v.string()),
    businessId: v.optional(v.id("businesses")),
    source: v.string(),
    status: v.string(),
    initialIssue: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_phone", ["phone"]).index("by_business", ["businessId"]),
  leads: defineTable({
    phone: v.string(),
    name: v.optional(v.string()),
    businessId: v.optional(v.id("businesses")),
    source: v.string(),
    status: v.string(),
    initialIssue: v.optional(v.string()),
    createdAt: v.number(),
  }).index("by_phone", ["phone"]).index("by_business", ["businessId"]),
  calls: defineTable({
    caller: v.optional(v.string()),
    callSid: v.optional(v.string()),
    leadId: v.optional(v.id("leads")),
    businessId: v.optional(v.id("businesses")),
    status: v.string(),
    durationSeconds: v.optional(v.number()),
    recordingUrl: v.optional(v.string()),
    transcript: v.optional(v.string()),
    summary: v.optional(v.string()),
    urgencyRating: v.optional(urgency),
    dispatchedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  }).index("by_call_sid", ["callSid"]).index("by_caller", ["caller"]).index("by_lead", ["leadId"]),
});
