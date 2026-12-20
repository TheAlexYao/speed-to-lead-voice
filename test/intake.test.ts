import assert from "node:assert/strict";
import { test } from "node:test";
import { chat } from "../src/llm.js";
import { callMetadata, latencyStats, metrics, turnStats } from "../src/metrics.js";
import { summarize } from "../src/summary.js";
import { sendOwnerAlert } from "../src/services/notification.js";

const messages = [{ role: "user" as const, content: "Hi" }];
const modelResponse = (content: string) => Response.json({ choices: [{ message: { content } }] });
process.env.CEREBRAS_API_KEY = "stub";
process.env.GEMINI_API_KEY = "stub";
delete process.env.FIREWORKS_API_KEY;

test("429, 5xx, network, timeout, empty reply and missing primary key all use Gemini", async t => {
  let status: number | string;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    if (url.includes("cerebras")) {
      if (status === "network") throw Error("offline");
      if (status === "timeout") throw new DOMException("timeout", "TimeoutError");
      if (status === "empty") return modelResponse("");
      return new Response(null, { status: Number(status) });
    }
    const body = JSON.parse(String(init.body));
    assert.equal(body.reasoning_effort, "low");
    return modelResponse("I can help.");
  });
  for (status of [429, 500, 503, "network", "timeout", "empty", "unconfigured"]) {
    if (status === "unconfigured") delete process.env.CEREBRAS_API_KEY;
    const { text, telemetry } = await chat(messages);
    assert.equal(text, "I can help.");
    assert.equal(telemetry.fallbackReason, String(status));
    assert.equal(telemetry.provider, "gemini");
    assert.equal(turnStats([telemetry]).fallbackCount, 1);
  }
  process.env.CEREBRAS_API_KEY = "stub";
});

test("failover order is Cerebras, then Fireworks when configured, then Gemini", async t => {
  const calls: string[] = [];
  let fireworksStatus = 200;
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    const name = url.includes("cerebras") ? "cerebras" : url.includes("fireworks") ? "fireworks" : "gemini";
    calls.push(name);
    if (name === "cerebras") return new Response(null, { status: 503 });
    if (name === "fireworks") {
      assert.equal(url, "https://api.fireworks.ai/inference/v1/chat/completions");
      const body = JSON.parse(String(init.body));
      assert.equal(body.model, "accounts/fireworks/models/deepseek-v4p1-flash-1214");
      assert.equal(body.max_tokens, 500);
      if (fireworksStatus !== 200) return new Response(null, { status: fireworksStatus });
      return modelResponse("Fireworks reply");
    }
    return modelResponse("Gemini reply");
  });

  // Fireworks succeeds: Gemini is never called.
  process.env.FIREWORKS_API_KEY = "stub";
  calls.length = 0;
  let outcome = await chat(messages);
  assert.deepEqual(calls, ["cerebras", "fireworks"]);
  assert.equal(outcome.text, "Fireworks reply");
  assert.equal(outcome.telemetry.provider, "fireworks");
  assert.equal(outcome.telemetry.fallbackUsed, true);
  assert.equal(outcome.telemetry.fallbackReason, "503");

  // Fireworks fails: Gemini is the last tier.
  calls.length = 0;
  fireworksStatus = 500;
  outcome = await chat(messages);
  assert.deepEqual(calls, ["cerebras", "fireworks", "gemini"]);
  assert.equal(outcome.text, "Gemini reply");
  assert.equal(outcome.telemetry.provider, "gemini");
  assert.equal(outcome.telemetry.fallbackUsed, true);
  assert.equal(outcome.telemetry.fallbackReason, "503");

  // Fireworks returns 404 (e.g. bad model ID): Gemini is still tried.
  calls.length = 0;
  fireworksStatus = 404;
  outcome = await chat(messages);
  assert.deepEqual(calls, ["cerebras", "fireworks", "gemini"]);
  assert.equal(outcome.text, "Gemini reply");
  assert.equal(outcome.telemetry.provider, "gemini");

  // Fireworks not configured: Gemini is tried directly after Cerebras.
  delete process.env.FIREWORKS_API_KEY;
  calls.length = 0;
  fireworksStatus = 200;
  outcome = await chat(messages);
  assert.deepEqual(calls, ["cerebras", "gemini"]);
  assert.equal(outcome.telemetry.provider, "gemini");
});

test("permanent primary failure does not retry and no provider body leaks into telemetry", async t => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("sensitive", { status: 400 }));
  const outcome = await chat(messages);
  assert.equal(outcome.telemetry.status, 400);
  assert.equal(fetch.mock.callCount(), 1);
  assert.doesNotMatch(JSON.stringify(outcome), /sensitive/);
});

test("summary validates priority, masks numbers, and never derives a ZIP from six digits", async t => {
  let zipCode = "33704", urgencyRating = "P2";
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    assert.equal(JSON.parse(String(init.body)).response_format.type, "json_schema");
    return modelResponse(JSON.stringify({ summary: "No AC. Call 727-555-0112", zipCode, urgencyRating, isHomeownerOrAuthorized: false, issue: "No AC", callbackWindow: "today" }));
  });
  const result = await summarize("Caller: No AC. 33704.");
  assert.equal(result.isHomeownerOrAuthorized, false);
  assert.equal(result.zipCode, "33704");
  assert.equal(result.callbackWindow, "today");
  assert.doesNotMatch(result.summary!, /727/);
  zipCode = "30704";
  assert.equal((await summarize("Caller: ZIP 330704")).zipCode, undefined);
  urgencyRating = "P4";
  await assert.rejects(summarize("Caller: service"), /Invalid call summary/);
});

test("summary extracts normalized outcome, requested window, price and address fields", async t => {
  const payload = {
    summary: "Caller asked about an estimate and the price.",
    urgencyRating: "P3",
    callerName: "Dana",
    issue: "Water heater estimate",
    zipCode: "33704",
    serviceAddress: "1234 Gulf Blvd, St. Pete",
    callbackWindow: "tomorrow morning",
    isHomeownerOrAuthorized: true,
    outcome: " ESTIMATE_WINDOW_REQUESTED ",
    requestedWindow: "today afternoon",
    priceAsked: true,
    feeAcknowledged: true,
    addressProvided: true,
  };
  t.mock.method(globalThis, "fetch", async () => modelResponse(JSON.stringify(payload)));
  const result = await summarize("Caller: I own the home, 1234 Gulf Blvd, ZIP 33704. What does it cost? Today afternoon works.");
  assert.equal(result.outcome, "estimate_window_requested");
  assert.equal(result.requestedWindow, "today afternoon");
  assert.equal(result.priceAsked, true);
  assert.equal(result.feeAcknowledged, true);
  assert.equal(result.addressProvided, true);
  assert.equal(result.serviceAddress, "1234 Gulf Blvd, St. Pete");
  assert.equal(result.zipCode, "33704");
  assert.equal(result.isHomeownerOrAuthorized, true);
});

test("summary normalizes unknown outcomes and derives missing addressProvided safely", async t => {
  t.mock.method(globalThis, "fetch", async () => modelResponse(JSON.stringify({
    summary: "General question.", urgencyRating: "P3", outcome: "nonsense", requestedWindow: null,
    priceAsked: "yes", feeAcknowledged: null, addressProvided: null, zipCode: "33704",
  })));
  const result = await summarize("Caller: Just a question, ZIP 33704.");
  assert.equal(result.outcome, undefined);
  assert.equal(result.requestedWindow, undefined);
  assert.equal(result.priceAsked, undefined);
  assert.equal(result.feeAcknowledged, undefined);
  assert.equal(result.addressProvided, true, "a verified ZIP counts as an address provided");
});

test("metrics reports conversion KPIs alongside latency", () => {
  const rows = [
    { callSid: "A", status: "completed", createdAt: 1, outcome: "estimate_window_requested" as const, requestedWindow: "today afternoon", priceAsked: true, feeAcknowledged: true, addressProvided: true },
    { callSid: "B", status: "completed", createdAt: 2, outcome: "info_only" as const, priceAsked: false },
    { callSid: "C", status: "completed", createdAt: 3, outcome: "callback_requested" as const, priceAsked: true, feeAcknowledged: false },
    { callSid: "D", status: "completed", createdAt: 4 },
  ];
  const m = metrics(rows);
  assert.equal(m.estimateWindowsRequested, 1);
  assert.equal(m.estimateWindowRatePct, 25);
  assert.equal(m.priceQuestionsHandled, 2);
  assert.equal(m.priceQuestionRatePct, 50);
  assert.equal(metrics([]).estimateWindowRatePct, 0);
  assert.equal(metrics([]).priceQuestionRatePct, 0);
  const meta = callMetadata(rows[0]);
  assert.equal(meta.outcome, "estimate_window_requested");
  assert.equal(meta.requestedWindow, "today afternoon");
  assert.equal(meta.priceAsked, true);
  assert.equal(meta.feeAcknowledged, true);
  assert.equal(meta.addressProvided, true);
});

test("operator metadata uses an allowlist and p95 is calculated over individual turns", () => {
  const row = { callSid: "CA1", transcript: "hidden", caller: "+19085550796", status: "completed", createdAt: 1, summary: "call 908.555.0796", latenciesMs: [12, 14, 16], turnCount: 3, fallbackCount: 1 };
  assert.equal(callMetadata(row).caller, "+1908***796");
  assert.doesNotMatch(JSON.stringify(callMetadata(row)), /hidden|555|latenciesMs/);
  assert.equal(metrics([row]).avgLatencyMs, 14);
  assert.equal(metrics([row]).cerebrasCount, 2);
  assert.equal(metrics([row]).geminiCount, 1);
  assert.equal(latencyStats(Array.from({ length: 20 }, (_, i) => i + 1)).p95LatencyMs, 19);
});

test("owner SMS is off by default, before even reading Twilio credentials", async () => {
  delete process.env.ENABLE_POST_CALL_SMS;
  delete process.env.TWILIO_ACCOUNT_SID;
  assert.equal(await sendOwnerAlert({ to: "unused", urgency: "P1", summary: "test", callbackNumber: "unused" }), undefined);
});
