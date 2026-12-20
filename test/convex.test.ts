// Runs the real Convex handlers against a small in-memory database.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { register } from "node:module";
import { operatorProof } from "../src/convex.js";
import { test } from "node:test";

const generated = new URL("./convex-generated-server.mjs", import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`export const resolve = (specifier, context, next) =>
  specifier.endsWith("_generated/server") ? { url: ${JSON.stringify(generated)}, shortCircuit: true } : next(specifier, context);`)}`);
const calls: any = await import("../convex/calls.js");
const businesses: any = await import("../convex/businesses.js");
const { authorized } = await import("../convex/auth.js");

process.env.STLV_TRIGGER_SECRET = "unit-stub";
const sign = (scope: string) => operatorProof(scope);

function fakeDb() {
  const rows = new Map<string, any>();
  const tables = new Map<string, string>();
  const get = async (id: string) => rows.has(id) ? { ...rows.get(id) } : null;
  const db = {
    get,
    insert: async (table: string, row: any) => { const _id = `${table}${rows.size + 1}`; rows.set(_id, { ...row, _id }); tables.set(_id, table); return _id; },
    patch: async (id: string, fields: any) => { assert.ok(rows.has(id), id); rows.set(id, { ...rows.get(id), ...fields }); },
    query: (table: string) => ({
      take: async (n: number) => [...rows.values()].filter(row => tables.get(row._id) === table).slice(0, n),
      order: () => ({ take: async (n: number) => [...rows.values()].filter(row => tables.get(row._id) === table).reverse().slice(0, n) }),
      withIndex: (_name: string, range: any) => {
      const wanted: Array<[string, unknown]> = [];
      const q = { eq: (field: string, value: unknown) => { wanted.push([field, value]); return q; } };
      range(q);
      const match = () => [...rows.values()].filter(row => tables.get(row._id) === table && wanted.every(([field, value]) => row[field] === value)).map(r => ({ ...r }));
      return {
        unique: async () => {
          const found = match();
          assert.ok(found.length <= 1, "unique");
          return found[0] ?? null;
        },
        take: async (n: number) => match().slice(0, n),
      };
    } }),
  };
  const run = (fn: any, args: object) => fn._handler({ db }, args);
  return { run, get, all: (table: string) => [...rows.values()].filter(row => tables.get(row._id) === table) };
}

test("authorized accepts a fresh scoped signature and rejects expiry, wrong scope and missing secret", async () => {
  assert.equal(await authorized("scope", sign("scope")), true);
  assert.equal(await authorized("scope", { ...sign("scope"), at: Date.now() - 70_000 }), false);
  assert.equal(await authorized("other", sign("scope")), false);
  assert.equal(await authorized("scope", {}), false);
  const saved = process.env.STLV_TRIGGER_SECRET;
  delete process.env.STLV_TRIGGER_SECRET;
  assert.equal(await authorized("scope", sign("scope")), false);
  process.env.STLV_TRIGGER_SECRET = saved;
});

test("businesses:upsert is internal and idempotent; getBySlug stays public", async () => {
  assert.equal(businesses.upsert.isInternal, true);
  assert.equal(businesses.upsert.isPublic, undefined);
  assert.equal(businesses.getBySlug.isPublic, true);
  const { run, all } = fakeDb();
  const id = await run(businesses.upsert, { slug: "a", name: "First" });
  assert.equal(await run(businesses.upsert, { slug: "a", name: "Second" }), id);
  assert.deepEqual(all("businesses").map(b => b.name), ["Second"]);
});

test("unsigned business lookups only expose the public allowlist; signed lookups get full config", async () => {
  const { run } = fakeDb();
  await run(businesses.upsert, {
    slug: "harbor", name: "Harbor Demo", phone: "+17275550101", ownerNotificationPhone: "+17275550111",
    twilioPhoneNumber: "+1 (727) 555-0199", greeting: "Secret greeting", customPrompt: "Internal prompt",
  });
  await assert.rejects(run(businesses.upsert, { slug: "bad", name: "Bad", twilioPhoneNumber: "7275550199" }), /E\.164/);
  await assert.rejects(run(businesses.upsert, { slug: "dup", name: "Dup", twilioPhoneNumber: "+17275550199" }), /already assigned/);

  const publicSlug = await run(businesses.getBySlug, { slug: "harbor" });
  assert.deepEqual(Object.keys(publicSlug).sort(), ["_id", "emergencyTiers", "name", "serviceArea", "slug"]);
  assert.equal((await run(businesses.getBySlug, { slug: "harbor", ...sign("businesses:getBySlug:harbor") })).ownerNotificationPhone, "+17275550111");
  assert.equal((await run(businesses.getBySlug, { slug: "harbor", ...sign("businesses:getBySlug:other") })).ownerNotificationPhone, undefined);
  assert.equal((await run(businesses.getBySlug, { slug: "harbor", ...sign("harbor") })).customPrompt, undefined);

  const publicPhone = await run(businesses.getByTwilioPhone, { twilioPhoneNumber: "+17275550199" });
  assert.deepEqual(Object.keys(publicPhone).sort(), ["_id", "emergencyTiers", "name", "serviceArea", "slug"]);
  assert.equal((await run(businesses.getByTwilioPhone, { twilioPhoneNumber: "+17275550199", ...sign("businesses:getByTwilioPhone:+17275550199") })).ownerNotificationPhone, "+17275550111");
  assert.equal(await run(businesses.getByTwilioPhone, { twilioPhoneNumber: "+17275550000" }), null);

  assert.deepEqual(await run(businesses.listProfiles, {}), []);
  const dir = await run(businesses.listProfiles, sign("businesses:listProfiles"));
  assert.equal(dir.length, 1);
  assert.equal(dir[0].customPrompt, "Internal prompt");
});

test("write mutations reject missing, expired and wrong-scope proof", async () => {
  const { run, all } = fakeDb();
  await assert.rejects(run(calls.createLead, { phone: "+17275550100", source: "sms" }), /Unauthorized/);
  await assert.rejects(run(calls.createLead, { phone: "+17275550100", source: "sms", ...sign("recent") }), /Unauthorized/);
  await assert.rejects(run(calls.logCallStart, { callSid: "CAx", ...sign("CAy") }), /Unauthorized/);
  await assert.rejects(run(calls.appendTranscript, { callSid: "CAx", text: "Caller: hi" }), /Unauthorized/);
  await assert.rejects(run(calls.completeCall, { callSid: "CAx", status: "completed" }), /Unauthorized/);
  await assert.rejects(run(calls.completeCall, { callSid: "CAx", status: "completed", ...sign("calls:completeCall:CAx"), at: Date.now() - 70_000 }), /Unauthorized/);
  assert.equal(all("calls").length, 0);
  assert.equal(all("leads").length, 0);
});

test("a call logged in the usual order ends up complete", async () => {
  const { run, get, all } = fakeDb();
  const leadId = await run(calls.createLead, { phone: "+17275550100", source: "sms", ...sign("calls:createLead") });
  const id = await run(calls.logCallStart, { callSid: "CA1", leadId, businessId: "biz1", caller: "+17275550100", ...sign("calls:logCallStart:CA1") });
  assert.equal((await get(id)).status, "initiated");
  await run(calls.appendTranscript, { callSid: "CA1", text: "Caller: hi", ...sign("calls:appendTranscript:CA1") });
  await run(calls.appendTranscript, { callSid: "CA1", text: "Sarah: hello", ...sign("calls:appendTranscript:CA1") });
  await run(calls.completeCall, { callSid: "CA1", status: "completed", durationSeconds: 9, ...sign("calls:completeCall:CA1") });
  const { status, transcript, durationSeconds, caller } = await get(id);
  assert.deepEqual({ status, transcript, durationSeconds, caller }, { status: "completed", transcript: "Caller: hi\nSarah: hello", durationSeconds: 9, caller: "+17275550100" });
  assert.equal((await get(leadId)).status, "contacted");
  assert.equal(all("calls").length, 1);
  assert.equal("signature" in all("calls")[0], false, "proof fields never reach the row");
  assert.equal("at" in all("leads")[0], false);
});

test("transcript and completion may land before logCallStart, which fills in the rest", async () => {
  const { run, get, all } = fakeDb();
  const leadId = await run(calls.createLead, { phone: "+17275550100", source: "sms", ...sign("calls:createLead") });
  const id = await run(calls.appendTranscript, { callSid: "CA2", text: "Caller: hi", ...sign("calls:appendTranscript:CA2") });
  assert.equal((await get(id)).status, "initiated");
  assert.equal((await run(calls.completeCall, { callSid: "CA2", status: "completed", durationSeconds: 3, ...sign("calls:completeCall:CA2") })).callId, id);
  assert.equal(await run(calls.logCallStart, { callSid: "CA2", leadId, businessId: "biz1", caller: "+17275550100", ...sign("calls:logCallStart:CA2") }), id);
  const call = await get(id);
  assert.deepEqual([call.status, call.durationSeconds, call.transcript, call.leadId, call.businessId, call.caller], ["completed", 3, "Caller: hi", leadId, "biz1", "+17275550100"]);
  assert.equal((await get(leadId)).status, "contacted", "the late lead gets the call's result");
  await run(calls.logCallStart, { callSid: "CA2", businessId: "biz2", ...sign("calls:logCallStart:CA2") });
  assert.equal((await get(id)).businessId, "biz1", "known values are kept");
  assert.equal(all("calls").length, 1);
});

test("completeCall alone creates the row", async () => {
  const { run, all } = fakeDb();
  await run(calls.completeCall, { callSid: "CA3", status: "no-answer", ...sign("calls:completeCall:CA3") });
  assert.deepEqual(all("calls").map(c => [c.callSid, c.status]), [["CA3", "no-answer"]]);
  assert.ok(all("calls")[0].createdAt > 0);
});

test("summary claims require scoped proof, expire, and preserve the first complete result", async () => {
  const { run, get } = fakeDb();
  const callSid = "CAauth";
  const id = await run(calls.logCallStart, { callSid, caller: "+19085550796", businessId: "biz1", ...sign(`calls:logCallStart:${callSid}`) });
  await run(calls.appendTranscript, { callSid, text: "Caller: emergency", ...sign(`calls:appendTranscript:${callSid}`) });
  const claimProof = operatorProof(`calls:claimSummary:${callSid}`);
  const completeProof = operatorProof(`calls:completeCall:${callSid}`);
  assert.equal(await run(calls.claimSummary, { callSid, ...operatorProof("calls:listRecent") }), false);
  assert.equal(await run(calls.claimSummary, { callSid, ...completeProof }), false);
  assert.equal(await run(calls.claimSummary, { callSid, ...claimProof, at: Date.now() - 70_000 }), false);
  assert.equal(await run(calls.claimSummary, { callSid, ...claimProof }), "Caller: emergency");
  assert.equal(await run(calls.claimSummary, { callSid, ...claimProof }), null);
  const completed = { callSid, status: "completed", urgencyRating: "P1", summary: "Urgent", zipCode: "33704", isHomeownerOrAuthorized: false, ...completeProof };
  await run(calls.completeCall, completed);
  await run(calls.completeCall, { ...completed, summary: "Other", urgencyRating: "P3", status: "ringing", durationSeconds: 42 });
  const row = await get(id);
  assert.deepEqual([row.status, row.durationSeconds, row.summary, row.urgencyRating, row.isHomeownerOrAuthorized, row.dispatchedAt], ["completed", 42, "Urgent", "P1", false, undefined]);
  assert.equal(await run(calls.claimSummary, { callSid, ...claimProof }), null);
  assert.deepEqual(await run(calls.listRecent, {}), []);
  assert.deepEqual(await run(calls.listRecent, claimProof), []);
  const [recent] = await run(calls.listRecent, operatorProof("calls:listRecent"));
  assert.equal(recent.caller, "+1908***796");
  assert.equal(recent.summary, "Urgent");
  assert.equal(recent.zipCode, "33704");
  assert.doesNotMatch(JSON.stringify(recent), /transcript|19085550796|recording/);
});

test("conversion intake fields are persisted, protected from late overwrites and exposed by listRecent", async () => {
  const { run, get } = fakeDb();
  const callSid = "CAconv";
  const id = await run(calls.logCallStart, { callSid, caller: "+19085550796", ...sign(`calls:logCallStart:${callSid}`) });
  await run(calls.appendTranscript, { callSid, text: "Caller: estimate, price?", ...sign(`calls:appendTranscript:${callSid}`) });
  const proof = operatorProof(`calls:completeCall:${callSid}`);
  await run(calls.completeCall, {
    callSid, status: "completed", urgencyRating: "P3", summary: "Estimate requested", issue: "Water heater",
    zipCode: "33704", serviceAddress: "1234 Gulf Blvd", callbackWindow: "today afternoon", isHomeownerOrAuthorized: true,
    outcome: "estimate_window_requested", requestedWindow: "today afternoon", priceAsked: true, feeAcknowledged: true, addressProvided: true,
    ...proof,
  });
  // A late status callback or second worker cannot overwrite the original intake or outcome.
  await run(calls.completeCall, {
    callSid, status: "completed", outcome: "info_only", requestedWindow: "tomorrow morning",
    priceAsked: false, feeAcknowledged: false, addressProvided: false, serviceAddress: "Elsewhere", zipCode: "00000",
    ...proof,
  });
  const row = await get(id);
  assert.equal(row.outcome, "estimate_window_requested");
  assert.equal(row.requestedWindow, "today afternoon");
  assert.equal(row.priceAsked, true);
  assert.equal(row.feeAcknowledged, true);
  assert.equal(row.addressProvided, true);
  assert.equal(row.serviceAddress, "1234 Gulf Blvd");
  const [recent] = await run(calls.listRecent, operatorProof("calls:listRecent"));
  assert.equal(recent.outcome, "estimate_window_requested");
  assert.equal(recent.requestedWindow, "today afternoon");
  assert.equal(recent.priceAsked, true);
  assert.equal(recent.feeAcknowledged, true);
  assert.equal(recent.addressProvided, true);
  assert.equal(recent.serviceAddress, "1234 Gulf Blvd");
  assert.equal(recent.zipCode, "33704");
  assert.equal(recent.isHomeownerOrAuthorized, true);
  assert.equal(recent.issue, "Water heater");
  assert.equal("transcript" in recent, false);
});

test("new Convex call outcome fields are optional so existing records never break", async () => {
  const source = await readFile(new URL("../convex/schema.ts", import.meta.url), "utf8");
  for (const field of ["serviceAddress", "outcome", "requestedWindow", "priceAsked", "feeAcknowledged", "addressProvided"]) {
    assert.match(source, new RegExp(`${field}: v\\.optional\\(`), field);
  }
});
