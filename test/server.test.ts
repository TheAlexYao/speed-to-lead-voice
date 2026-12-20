// Runs the real server in a child process with every outside service stubbed (stub-providers.mjs).
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { WebSocket } from "ws";
import { WALK_UP_GREETING } from "../src/prompts.js";

type Sent = { kind: string; path?: string; args?: any; body?: any; data?: any };
const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));
// Drops the automatically attached HMAC proof fields so tests can compare the payload itself.
const fields = ({ at, signature, ...rest }: any) => rest;

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as AddressInfo;
  probe.close();
  return port;
}

async function until<T>(get: () => T | undefined | false, what: string): Promise<T> {
  for (let i = 0; i < 400; i++) { const value = get(); if (value) return value; await new Promise(resolve => setTimeout(resolve, 20)); }
  throw new Error(`Timed out waiting for ${what}`);
}

async function startServer(t: TestContext, env: Record<string, string> = {}) {
  const port = await freePort();
  // cwd is a directory without a .env, so no real credentials can be loaded.
  const child: ChildProcess = spawn(process.execPath, ["--import", import.meta.resolve("tsx"), "--import", new URL("./stub-providers.mjs", import.meta.url).href, file("../src/server.ts")], {
    cwd: tmpdir(),
    env: { PATH: process.env.PATH, PORT: String(port), PUBLIC_BASE_URL: `http://127.0.0.1:${port}`, TWILIO_ACCOUNT_SID: "ACtest", TWILIO_AUTH_TOKEN: "test", TWILIO_PHONE_NUMBER: "+17275550199", TWILIO_VALIDATE_SIGNATURE: "false", CEREBRAS_API_KEY: "test", CONVEX_URL: "https://stub.convex.cloud", STLV_TRIGGER_SECRET: "s", ...env },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  t.after(() => { child.kill(); });
  let log = "";
  child.stdout!.on("data", chunk => { log += chunk; });
  child.stderr!.on("data", chunk => { log += chunk; });
  const sent: Sent[] = [];
  child.on("message", message => sent.push(message as Sent));
  await until(() => { if (child.exitCode !== null) throw new Error(log); return log.includes("Listening"); }, "server start");
  return {
    sent,
    log: () => log,
    get: (path: string, key?: string) => fetch(`http://127.0.0.1:${port}${path}`, { headers: key ? { "X-Trigger-Secret": key } : {} }),
    options: (path: string) => fetch(`http://127.0.0.1:${port}${path}`, { method: "OPTIONS" }),
    convex: (path: string) => sent.filter(s => s.path === path),
    post: (path: string, form: Record<string, string>, headers: Record<string, string> = {}) =>
      fetch(`http://127.0.0.1:${port}${path}`, { method: "POST", body: new URLSearchParams(form), headers }),
  };
}

// Plays Twilio's side of a call: opens the relay URL from the TwiML, sends setup, then speaks.
async function dial(t: TestContext, twiml: string, callSid: string, viaParameters = false) {
  const attribute = (name: string) => twiml.match(new RegExp(`${name}="([^"]*)"`))![1].replaceAll("&amp;", "&").replaceAll("&apos;", "'");
  const url = new URL(attribute(" url"));
  if (viaParameters) url.search = "";
  const ws = new WebSocket(url);
  t.after(() => ws.close());
  await once(ws, "open");
  const heard: string[] = [];
  ws.on("message", raw => { const event = JSON.parse(raw.toString()); assert.equal(event.last, true); heard.push(event.token); });
  const customParameters = Object.fromEntries([...twiml.matchAll(/<Parameter name="([^"]*)" value="([^"]*)"/g)].map(m => [m[1], m[2]]));
  ws.send(JSON.stringify({ type: "setup", callSid, customParameters }));
  return {
    close: () => ws.close(), url, heard, greeting: attribute("welcomeGreeting"),
    send: (event: object) => ws.send(JSON.stringify(event)),
    say: async (...lines: string[]) => {
      const before = heard.length;
      for (const line of lines) ws.send(JSON.stringify({ type: "prompt", voicePrompt: line, last: true }));
      await until(() => heard.length === before + lines.length, "replies");
    },
  };
}

test("inbound walk-up call: greeting, memory, ordered transcript, recovery from a model failure", async t => {
  const server = await startServer(t);
  const res = await server.post("/twiml/conversation-relay", { CallSid: "CAinbound", From: "+17275550100" });
  assert.equal(res.status, 200);
  const twiml = await res.text();
  assert.match(twiml, /<ConversationRelay[^>]*welcomeGreetingInterruptible="none"/);
  assert.match(twiml, /<ConversationRelay[^>]*interruptSensitivity="low"/);
  assert.match(twiml, /<ConversationRelay[^>]*transcriptionProvider="Deepgram"/);
  assert.match(twiml, /<ConversationRelay[^>]*speechModel="nova-3-general"/);
  assert.match(twiml, /<ConversationRelay[^>]*hints=/);
  const call = await dial(t, twiml, "CAinbound");
  assert.equal(call.greeting, WALK_UP_GREETING);
  assert.equal(call.url.searchParams.get("callSid"), "CAinbound");
  await call.say("Bob's Plumbing", "break the model", "my pipe burst");
  assert.deepEqual(call.heard, ["Okay, you said: Bob's Plumbing", "Sorry, I had trouble with that. Could you say that again?", "Okay, you said: my pipe burst"]);

  const last = server.sent.filter(s => s.kind === "llm").at(-1)!.body;
  assert.equal(last.model, "gpt-oss-120b");
  assert.deepEqual(last.messages.map((m: any) => m.role), ["system", "user", "assistant", "user", "assistant", "user"]);
  assert.match(last.messages[0].content, /voice of the Speed to Lead AI demo/);

  await until(() => server.convex("calls:appendTranscript").length === 6, "transcript");
  assert.deepEqual(server.convex("calls:logCallStart").map(s => fields(s.args)), [{ callSid: "CAinbound", caller: "+17275550100" }]);
  assert.deepEqual(server.convex("calls:appendTranscript").slice(0, 2).map(s => fields(s.args)), [
    { callSid: "CAinbound", text: "Caller: Bob's Plumbing" }, { callSid: "CAinbound", text: "Sarah: Okay, you said: Bob's Plumbing" },
  ]);
  // The server signs every call write with a fresh HMAC proof; the secret itself never leaves it.
  assert.match(server.convex("calls:logCallStart")[0].args.signature, /^[a-f0-9]{64}$/);
  assert.equal(server.convex("calls:logCallStart")[0].args.at > 0, true);
  assert.match(server.log(), /turn=3 model=gpt-oss-120b status=200 latency_ms=\d+/);
  assert.doesNotMatch(server.log(), /7275550100|pipe burst/);
});

test("inbound call pinned to a business; withheld caller ID is left out", async t => {
  const server = await startServer(t, { DEMO_BUSINESS_SLUG: "clog-kings", CEREBRAS_MODEL: "other-model" });
  const call = await dial(t, await (await server.post("/twiml/conversation-relay", { CallSid: "CApinned", From: "anonymous" })).text(), "CApinned");
  assert.match(call.greeting, /^Thanks for calling Clog Kings Plumbing/);
  assert.equal(call.url.searchParams.get("businessSlug"), "clog-kings");
  await call.say("hi");
  const { body } = server.sent.find(s => s.kind === "llm")!;
  assert.equal(body.model, "other-model");
  assert.equal(body.reasoning_effort, undefined);
  assert.match(body.messages[0].content, /"business_name": "Clog Kings Plumbing"/);
  assert.deepEqual(fields(server.convex("calls:logCallStart")[0].args), { callSid: "CApinned", businessId: "biz1" });
  assert.match(server.convex("businesses:getBySlug")[0].args.signature, /^[a-f0-9]{64}$/);
});

test("DEMO <slug> text, plain DEMO text and trigger-call start the right demo", async t => {
  const server = await startServer(t);
  const twimlFor = async (n: number) => (await until(() => server.sent.filter(s => s.kind === "twilio")[n], "Twilio call")).data.Twiml as string;

  assert.equal((await server.post("/api/sms-inbound", { From: "+17275550100", Body: "Demo Clog-Kings" })).status, 200);
  // Only the setup event identifies this call and, with the query string removed, its business.
  const call = await dial(t, await twimlFor(0), "CAoutbound", true);
  assert.equal(call.greeting, "Hi, thanks for reaching out to Clog Kings Plumbing. This is Sarah on our AI demo, how can I help?");
  await call.say("my drain is backed up");
  assert.match(server.sent.find(s => s.kind === "llm")!.body.messages[0].content, /Clog Kings Plumbing/);
  await until(() => server.convex("calls:appendTranscript").length === 2, "transcript");
  assert.equal(server.convex("calls:appendTranscript")[0].args.callSid, "CAoutbound");
  assert.equal(server.convex("calls:logCallStart")[0].args.businessId, "biz1");
  assert.match(server.convex("calls:createLead")[0].args.signature, /^[a-f0-9]{64}$/);

  assert.equal((await server.post("/api/sms-inbound", { From: "+17275550100", Body: "demo please" })).status, 200);
  assert.match(await twimlFor(1), /archetype=residential_trades/);
  assert.doesNotMatch(await twimlFor(1), /businessSlug/);

  const res = await server.post("/api/trigger-call", { to: "+17275550100", source: "demo_form", archetype: "roofing", callerName: "Sam" }, { "X-Trigger-Secret": "s" });
  assert.equal(res.status, 202);
  assert.deepEqual(await res.json(), { callSid: "CAoutbound", leadId: "lead1" });
  const roofing = await dial(t, await twimlFor(2), "CAoutbound");
  assert.match(roofing.greeting, /^Hi Sam, thanks for reaching out\./);
  await roofing.say("hi");
  assert.match(server.sent.filter(s => s.kind === "llm").at(-1)!.body.messages[0].content, /roofing and storm damage company/);
});

test("an interruption trims the reply the caller was hearing, even while the next answer is being written", async t => {
  const server = await startServer(t);
  const call = await dial(t, await (await server.post("/twiml/conversation-relay", { CallSid: "CAcut" })).text(), "CAcut");
  const llm = () => server.sent.filter(s => s.kind === "llm");
  call.send({ type: "interrupt", utteranceUntilInterrupt: "Hey there, this is" }); // the greeting
  await call.say("my AC is out");
  call.send({ type: "interrupt" }); // no text: ignored
  call.send({ type: "prompt", voicePrompt: "think slowly", last: true });
  await until(() => llm().length === 2, "the slow turn");
  call.send({ type: "interrupt", utteranceUntilInterrupt: "Okay, you", durationUntilInterruptMs: 400 });
  await until(() => call.heard.length === 2, "the slow reply");
  await call.say("are you there");
  assert.deepEqual(llm().at(-1)!.body.messages.slice(1).map((m: any) => m.content), [
    "my AC is out", "Okay, you [caller interrupted]", "think slowly", "Okay, you said: think slowly", "are you there",
  ]);
});

test("a repeated MessageSid places one call and costs no quota", async t => {
  const server = await startServer(t);
  const text = async (MessageSid: string) => {
    const res = await server.post("/api/sms-inbound", { From: "+17275550100", Body: "DEMO", MessageSid });
    assert.equal(res.status, 200);
    return res.text();
  };
  const calls = () => server.sent.filter(s => s.kind === "twilio").length;
  const replies = await Promise.all(["SM1", "SM1", "SM1", "SM1", "SM1"].map(text));
  assert.deepEqual(new Set(replies), new Set(["<Response></Response>"]));
  await until(() => calls() === 1, "the call");
  // The limit is 3 a minute, so these only fit if the repeats were not counted.
  for (const sid of ["SM2", "SM3"]) assert.equal(await text(sid), "<Response></Response>");
  await until(() => calls() === 3, "three calls");
  assert.match(await text("SM4"), /demo is busy/);
  assert.equal(calls(), 3);
});

test("a CONVEX_URL the client rejects falls back to the walk-up demo", async t => {
  const server = await startServer(t, { CONVEX_URL: "https://stub.convex.site", DEMO_BUSINESS_SLUG: "clog-kings" });
  const res = await server.post("/twiml/conversation-relay", { CallSid: "CAbadurl", From: "+17275550100" });
  assert.equal(res.status, 200);
  const call = await dial(t, await res.text(), "CAbadurl");
  assert.equal(call.greeting, WALK_UP_GREETING);
  await call.say("hello");
  assert.equal(call.heard[0], "Okay, you said: hello");
  assert.match(server.log(), /Business lookup for "clog-kings" failed: Invalid deployment address/);
});

test("call-status: 204 for an unknown call, 500 for a real failure", async t => {
  const server = await startServer(t);
  const status = async (CallSid: string) => (await server.post("/api/call-status", { CallSid, CallStatus: "completed" })).status;
  assert.equal(await status("CAknown"), 204);
  assert.equal(await status("CAmissing"), 204);
  assert.equal(await status("CAbroken"), 500);
});

test("calls still work when Convex is down", async t => {
  const server = await startServer(t, { STUB_CONVEX: "down", DEMO_BUSINESS_SLUG: "clog-kings" });
  const call = await dial(t, await (await server.post("/twiml/conversation-relay", { CallSid: "CAdown", From: "+17275550100" })).text(), "CAdown");
  assert.equal(call.greeting, WALK_UP_GREETING);
  await call.say("hello");
  assert.equal(call.heard[0], "Okay, you said: hello");
  assert.equal((await server.post("/api/sms-inbound", { From: "+17275550100", Body: "DEMO clog-kings" })).status, 200);
  assert.ok(server.sent.some(s => s.kind === "twilio"));
});

test("dashboard loads without data and protects both operator endpoints", async t => {
  const server = await startServer(t);
  const html = await (await server.get("/dashboard")).text();
  assert.match(html, /type="password"/);
  assert.match(html, /sessionStorage/);
  assert.match(html, /Dashboard password/);
  assert.match(html, /Enter the dashboard password to load recent calls\./);
  // Safe DOM only: no HTML-string sinks anywhere in the dashboard.
  assert.doesNotMatch(html, /localStorage|innerHTML|outerHTML|insertAdjacentHTML|STLV_TRIGGER_SECRET/);
  // Conversion KPIs and outcome details are surfaced, and the dashboard shares the site brand system.
  assert.match(html, /Estimate windows requested/);
  assert.match(html, /Price questions handled/);
  assert.match(html, /estimateWindowsRequested/);
  assert.match(html, /priceQuestionsHandled/);
  assert.match(html, /requestedWindow/);
  assert.match(html, /priceAsked/);
  assert.match(html, /addressProvided/);
  assert.match(html, /outcome-estimate-window-requested/);
  assert.match(html, /--signal:#059669/);
  assert.match(html, /--ink:#090D16/);
  assert.match(html, /id="signal-mark"/);
  assert.doesNotMatch(html, /--paper:#f4f1ea|--signal:#e8a317/);
  const siteCss = await readFile(file("../site/styles.css"), "utf8");
  assert.match(siteCss, /--bg: #f7f3f0/);
  assert.match(siteCss, /--navy: #0b1938/);
  assert.match(siteCss, /"Plus Jakarta Sans"/);
  for (const route of ["/api/calls", "/api/metrics"]) {
    assert.equal((await server.get(route)).status, 401);
    assert.equal((await server.get(route, "bad")).status, 401);
    const res = await server.get(route, "s");
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
  }
  // With neither secret configured, read access is refused outright.
  const disabled = await startServer(t, { STLV_TRIGGER_SECRET: "" });
  assert.equal((await disabled.get("/api/calls", "s")).status, 401);
  assert.equal((await disabled.get("/api/metrics", "s")).status, 401);
});

test("STLV_DASHBOARD_PASSWORD unlocks the read-only endpoints but never trigger-call", async t => {
  const server = await startServer(t, { STLV_DASHBOARD_PASSWORD: "view-only-pass" });
  // Read-only endpoints accept the dashboard password…
  assert.equal((await server.get("/api/metrics", "view-only-pass")).status, 200);
  assert.equal((await server.get("/api/calls", "view-only-pass")).status, 200);
  assert.equal((await server.get("/api/calls", "view-only-pass")).headers.get("cache-control"), "no-store");
  // …and the trigger secret continues to work for reads too.
  assert.equal((await server.get("/api/metrics", "s")).status, 200);
  assert.equal((await server.get("/api/calls", "s")).status, 200);
  // The dashboard password must never authorize placing a real call.
  const form = { to: "+18135550123", source: "demo_form", archetype: "roofing" };
  assert.equal((await server.post("/api/trigger-call", form, { "X-Trigger-Secret": "view-only-pass" })).status, 401);
  // Wrong or missing credentials are refused on all three endpoints.
  for (const route of ["/api/metrics", "/api/calls"]) {
    assert.equal((await server.get(route)).status, 401);
    assert.equal((await server.get(route, "wrong-pass")).status, 401);
  }
  assert.equal((await server.post("/api/trigger-call", form, { "X-Trigger-Secret": "wrong-pass" })).status, 401);
  assert.equal((await server.post("/api/trigger-call", form)).status, 401);
  // The trigger secret still places a call (strictly gated on it alone).
  assert.equal((await server.post("/api/trigger-call", form, { "X-Trigger-Secret": "s" })).status, 202);
  // Nothing was ever placed without the trigger secret: exactly one Twilio call started.
  await until(() => server.sent.filter(s => s.kind === "twilio").length === 1, "the authorized call");
});

test("an empty or blank STLV_DASHBOARD_PASSWORD never grants access", async t => {
  for (const blank of ["", "   "]) {
    const server = await startServer(t, { STLV_DASHBOARD_PASSWORD: blank });
    for (const route of ["/api/metrics", "/api/calls"]) {
      // A blank configured password matches nothing — not even itself…
      assert.equal((await server.get(route, blank)).status, 401);
      assert.equal((await server.get(route)).status, 401);
      // …while the real trigger secret keeps working.
      assert.equal((await server.get(route, "s")).status, 200);
    }
    const form = { to: "+18135550123", source: "demo_form", archetype: "roofing" };
    assert.equal((await server.post("/api/trigger-call", form, { "X-Trigger-Secret": blank })).status, 401);
    assert.ok(!server.sent.some(s => s.kind === "twilio"));
  }
});

test("seeded walk-up, socket close and callback races produce one summary and masked metadata", async t => {
  const server = await startServer(t);
  for (const sid of ["CAcloseFirst", "CAstatusFirst"]) {
    const form = { CallSid: sid, CallStatus: "completed", CallDuration: "42" };
    const call = await dial(t, await (await server.post("/twiml/conversation-relay", { CallSid: sid, From: "+19085550796" })).text(), sid);
    await call.say("Clog Kings in St. Pete", "I own the home, burst pipe, ZIP 33704.");
    assert.match(server.sent.filter(s => s.kind === "llm").at(-1)!.body.messages[0].content, /Clog Kings Plumbing/);
    if (sid === "CAcloseFirst") call.close();
    else await server.post("/api/call-status", form);
    const summary = await until(() => server.convex("calls:completeCall").find(s => s.args.callSid === sid && s.args.summary), "summary");
    assert.equal(summary.args.zipCode, "33704");
    assert.equal(summary.args.urgencyRating, "P1");
    call.close();
    await Promise.all([server.post("/api/call-status", form), server.post("/api/call-status", form)]);
    await until(() => server.convex("calls:completeCall").some(s => s.args.callSid === sid && s.args.turnCount === 2), "tracking");
  }
  assert.equal(server.sent.filter(s => s.kind === "llm" && s.body.response_format).length, 2);
  assert.ok(!server.sent.some(s => s.kind === "twilio"));
  const calls = await (await server.get("/api/calls", "s")).json();
  assert.equal(calls[0].caller, "+1908***796");
  assert.equal(calls[0].durationSeconds, 42);
  assert.equal(calls[0].businessName, "Clog Kings Plumbing");
  assert.equal(calls[0].issue, "Burst pipe");
  assert.equal(calls[0].zipCode, "33704");
  assert.equal(calls[0].serviceAddress, "1234 Gulf Blvd");
  assert.equal(calls[0].isHomeownerOrAuthorized, true);
  assert.equal(calls[0].outcome, "estimate_window_requested");
  assert.equal(calls[0].requestedWindow, "today afternoon");
  assert.equal(calls[0].priceAsked, true);
  assert.equal(calls[0].feeAcknowledged, true);
  assert.equal(calls[0].addressProvided, true);
  assert.doesNotMatch(JSON.stringify(calls), /transcript|19085550796/);
  const metrics = await (await server.get("/api/metrics", "s")).json();
  assert.deepEqual([metrics.totalCalls, metrics.completedCalls, metrics.turnCount, metrics.cerebrasCount], [2, 2, 4, 4]);
  assert.equal(metrics.estimateWindowsRequested, 2);
  assert.equal(metrics.estimateWindowRatePct, 100);
  assert.equal(metrics.priceQuestionsHandled, 2);
  assert.equal(metrics.priceQuestionRatePct, 100);
  assert.doesNotMatch(JSON.stringify(metrics), /CAcloseFirst|caller|transcript|summary/);
});

test("inbound calls route by To number, then DEMO_BUSINESS_SLUG, then walk-up", async t => {
  const server = await startServer(t, { DEMO_BUSINESS_SLUG: "clog-kings" });
  // 1. The dialed Twilio number wins over DEMO_BUSINESS_SLUG.
  const byTo = await dial(t, await (await server.post("/twiml/conversation-relay", { CallSid: "CAto", From: "+17275550100", To: "+17275550199" })).text(), "CAto");
  assert.equal(byTo.url.searchParams.get("businessSlug"), "harbor-demo");
  assert.match(byTo.greeting, /^Thanks for calling Harbor Demo Co/);
  assert.deepEqual(fields(server.convex("businesses:getByTwilioPhone")[0].args), { twilioPhoneNumber: "+17275550199" });
  assert.match(server.convex("businesses:getByTwilioPhone")[0].args.signature, /^[a-f0-9]{64}$/);

  // 2. An unknown To falls back to DEMO_BUSINESS_SLUG.
  const bySlug = await dial(t, await (await server.post("/twiml/conversation-relay", { CallSid: "CAslug", From: "+17275550100", To: "+17275550000" })).text(), "CAslug");
  assert.equal(bySlug.url.searchParams.get("businessSlug"), "clog-kings");

  // 3. With neither match the caller gets the walk-up demo.
  const walkUpServer = await startServer(t);
  const walkUp = await dial(t, await (await walkUpServer.post("/twiml/conversation-relay", { CallSid: "CAwalk", From: "+17275550100", To: "+17275550000" })).text(), "CAwalk");
  assert.equal(walkUp.greeting, WALK_UP_GREETING);
  assert.equal(walkUp.url.searchParams.get("businessSlug"), null);
});

test("GET /api/public-stats returns anonymous aggregates with CORS and cache headers", async t => {
  const server = await startServer(t);
  const call = await dial(t, await (await server.post("/twiml/conversation-relay", { CallSid: "CAstats", From: "+19085550796" })).text(), "CAstats");
  await call.say("Clog Kings in St. Pete", "burst pipe");
  const res = await server.get("/api/public-stats");
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("access-control-allow-origin"), "https://speed-to-lead-voice.pages.dev");
  assert.equal(res.headers.get("vary"), "Origin");
  assert.equal(res.headers.get("cache-control"), "public, max-age=30");
  const body = await res.json();
  assert.deepEqual(Object.keys(body).sort(), ["avgLatencyMs", "completedCalls", "fallbackRatePct", "p95LatencyMs", "status", "totalCalls", "turnCount"]);
  assert.equal(body.status, "ok");
  assert.equal(body.totalCalls, 1);
  assert.equal(body.turnCount, 2);
  assert.equal(typeof body.avgLatencyMs, "number");
  assert.equal(typeof body.p95LatencyMs, "number");
  assert.equal(typeof body.fallbackRatePct, "number");
  assert.doesNotMatch(JSON.stringify(body), /19085550796|CAstats|Clog|Kings|burst|33704|transcript|caller/i);

  const preflight = await server.options("/api/public-stats");
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), "https://speed-to-lead-voice.pages.dev");
  assert.equal(preflight.headers.get("vary"), "Origin");
  assert.match(preflight.headers.get("access-control-allow-methods") ?? "", /GET/);

  const custom = await startServer(t, { PUBLIC_SITE_URL: "https://example.com/landing" });
  assert.equal((await custom.get("/api/public-stats")).headers.get("access-control-allow-origin"), "https://example.com");
});

test("only terminal status may recover a saved transcript after restart", async t => {
  const server = await startServer(t);
  for (const CallStatus of ["ringing", "in-progress", "completed"]) {
    await server.post("/api/call-status", { CallSid: "CArecovered", CallStatus });
  }
  await until(() => server.convex("calls:completeCall").some(s => s.args.summary), "recovered summary");
  assert.equal(server.convex("calls:claimSummary").length, 1);
});
