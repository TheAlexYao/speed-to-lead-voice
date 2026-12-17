import assert from "node:assert/strict";
import { test } from "node:test";
import { ConvexError } from "convex/values";
import { Conversation, MAX_HISTORY_MESSAGES, callSidFromEvent } from "../src/conversation.js";
import { errorMessage, isCallNotFound, normalizeSlug } from "../src/convex.js";
import { parseDemoSlug } from "../src/routes/trigger.js";

test("history is capped at 24 messages after the system prompt and keeps the opening", () => {
  const conversation = new Conversation("rules");
  for (let i = 1; i <= 30; i++) conversation.addExchange(`caller ${i}`, `sarah ${i}`);
  const { messages } = conversation;
  assert.equal(MAX_HISTORY_MESSAGES, 24);
  assert.equal(messages.length, 25);
  assert.deepEqual(messages[0], { role: "system", content: "rules" });
  assert.deepEqual(messages.slice(1, 6).map(m => m.content), ["caller 1", "sarah 1", "caller 2", "sarah 2", "caller 21"]);
  assert.equal(messages.at(-1)?.content, "sarah 30");
  messages.slice(1).forEach((m, i) => assert.equal(m.role, i % 2 ? "assistant" : "user"));
  assert.deepEqual(conversation.withCaller("next").at(-1), { role: "user", content: "next" });
  assert.equal(conversation.messages.length, 25, "withCaller does not change the history");
});

test("the setup event's callSid wins; other events and bad values keep the current one", () => {
  assert.equal(callSidFromEvent({ type: "setup", callSid: "CA222" }, undefined), "CA222");
  assert.equal(callSidFromEvent({ type: "setup", callSid: "CA222" }, "CA111"), "CA222");
  assert.equal(callSidFromEvent({ type: "setup" }, "CA111"), "CA111");
  assert.equal(callSidFromEvent({ type: "setup", callSid: { bad: 1 } }, "CA111"), "CA111");
  assert.equal(callSidFromEvent({ type: "prompt", callSid: "CA222" }, "CA111"), "CA111");
});

test("SMS DEMO <slug> parsing", () => {
  assert.equal(parseDemoSlug("DEMO clog-kings"), "clog-kings");
  assert.equal(parseDemoSlug("  demo\n Clog-Kings. thanks"), "clog-kings");
  for (const body of ["DEMO", "DEMO x", "DEMO clog_kings", "DEMO <script>", `DEMO ${"a".repeat(65)}`]) assert.equal(parseDemoSlug(body), undefined, body);
  assert.equal(normalizeSlug({}), undefined);
});

test("Convex errors: call-not-found detection and log redaction", () => {
  assert.ok(isCallNotFound(new ConvexError("Call not found")));
  assert.ok(isCallNotFound(new Error("[Request ID: 1] Server Error\nUncaught Error: Call not found")));
  assert.ok(!isCallNotFound(new Error("fetch failed")));
  assert.equal(errorMessage(new Error("Bad value for +17275550100.\n\nObject: {caller: \"x\"}")), "Bad value for [number].");
});
