// Runs the real Convex handlers against a small in-memory database.
import assert from "node:assert/strict";
import { register } from "node:module";
import { operatorProof } from "../src/convex.js";
import { test } from "node:test";

const generated = new URL("./convex-generated-server.mjs", import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`export const resolve = (specifier, context, next) =>
  specifier.endsWith("_generated/server") ? { url: ${JSON.stringify(generated)}, shortCircuit: true } : next(specifier, context);`)}`);
const calls: any = await import("../convex/calls.js");
const businesses: any = await import("../convex/businesses.js");

function fakeDb() {
  const rows = new Map<string, any>();
  const tables = new Map<string, string>();
  const get = async (id: string) => rows.has(id) ? { ...rows.get(id) } : null;
  const db = {
    get,
    insert: async (table: string, row: any) => { const _id = `${table}${rows.size + 1}`; rows.set(_id, { ...row, _id }); tables.set(_id, table); return _id; },
    patch: async (id: string, fields: any) => { assert.ok(rows.has(id), id); rows.set(id, { ...rows.get(id), ...fields }); },
    query: (table: string) => ({
      order: () => ({ take: async (n: number) => [...rows.values()].filter(row => tables.get(row._id) === table).reverse().slice(0, n) }),
      withIndex: (_name: string, range: any) => {
      const wanted: Array<[string, unknown]> = [];
      const q = { eq: (field: string, value: unknown) => { wanted.push([field, value]); return q; } };
      range(q);
      return { unique: async () => {
        const found = [...rows.values()].filter(row => tables.get(row._id) === table && wanted.every(([field, value]) => row[field] === value));
        assert.ok(found.length <= 1, "unique");
        return found[0] ? { ...found[0] } : null;
      } };
    } }),
  };
  const run = (fn: any, args: object) => fn._handler({ db }, args);
  return { run, get, all: (table: string) => [...rows.values()].filter(row => tables.get(row._id) === table) };
}

test("businesses:upsert is internal and idempotent; getBySlug stays public", async () => {
  assert.equal(businesses.upsert.isInternal, true);
  assert.equal(businesses.upsert.isPublic, undefined);
  assert.equal(businesses.getBySlug.isPublic, true);
  const { run, all } = fakeDb();
  const id = await run(businesses.upsert, { slug: "a", name: "First" });
  assert.equal(await run(businesses.upsert, { slug: "a", name: "Second" }), id);
  assert.deepEqual(all("businesses").map(b => b.name), ["Second"]);
});

test("a call logged in the usual order ends up complete", async () => {
  const { run, get, all } = fakeDb();
  const leadId = await run(calls.createLead, { phone: "+17275550100", source: "sms" });
  const id = await run(calls.logCallStart, { callSid: "CA1", leadId, businessId: "biz1", caller: "+17275550100" });
  assert.equal((await get(id)).status, "initiated");
  await run(calls.appendTranscript, { callSid: "CA1", text: "Caller: hi" });
  await run(calls.appendTranscript, { callSid: "CA1", text: "Sarah: hello" });
  await run(calls.completeCall, { callSid: "CA1", status: "completed", durationSeconds: 9 });
  const { status, transcript, durationSeconds, caller } = await get(id);
  assert.deepEqual({ status, transcript, durationSeconds, caller }, { status: "completed", transcript: "Caller: hi\nSarah: hello", durationSeconds: 9, caller: "+17275550100" });
  assert.equal((await get(leadId)).status, "contacted");
  assert.equal(all("calls").length, 1);
});

test("transcript and completion may land before logCallStart, which fills in the rest", async () => {
  const { run, get, all } = fakeDb();
  const leadId = await run(calls.createLead, { phone: "+17275550100", source: "sms" });
  const id = await run(calls.appendTranscript, { callSid: "CA2", text: "Caller: hi" });
  assert.equal((await get(id)).status, "initiated");
  assert.equal((await run(calls.completeCall, { callSid: "CA2", status: "completed", durationSeconds: 3 })).callId, id);
  assert.equal(await run(calls.logCallStart, { callSid: "CA2", leadId, businessId: "biz1", caller: "+17275550100" }), id);
  const call = await get(id);
  assert.deepEqual([call.status, call.durationSeconds, call.transcript, call.leadId, call.businessId, call.caller], ["completed", 3, "Caller: hi", leadId, "biz1", "+17275550100"]);
  assert.equal((await get(leadId)).status, "contacted", "the late lead gets the call's result");
  await run(calls.logCallStart, { callSid: "CA2", businessId: "biz2" });
  assert.equal((await get(id)).businessId, "biz1", "known values are kept");
  assert.equal(all("calls").length, 1);
});

test("completeCall alone creates the row", async () => {
  const { run, all } = fakeDb();
  await run(calls.completeCall, { callSid: "CA3", status: "no-answer" });
  assert.deepEqual(all("calls").map(c => [c.callSid, c.status]), [["CA3", "no-answer"]]);
  assert.ok(all("calls")[0].createdAt > 0);
});

test("summary claims require scoped proof, expire, and preserve the first complete result", async () => {
  process.env.STLV_TRIGGER_SECRET = "unit-stub";
  const { run, get } = fakeDb();
  const callSid = "CAauth";
  const id = await run(calls.logCallStart, { callSid, caller: "+19085550796", businessId: "biz1" });
  await run(calls.appendTranscript, { callSid, text: "Caller: emergency" });
  const proof = operatorProof(callSid);
  assert.equal(await run(calls.claimSummary, { callSid, ...operatorProof("recent") }), false);
  assert.equal(await run(calls.claimSummary, { callSid, ...proof, at: Date.now() - 70_000 }), false);
  assert.equal(await run(calls.claimSummary, { callSid, ...proof }), "Caller: emergency");
  assert.equal(await run(calls.claimSummary, { callSid, ...proof }), null);
  const completed = { callSid, status: "completed", urgencyRating: "P1", summary: "Urgent", zipCode: "33704", isHomeownerOrAuthorized: false };
  await run(calls.completeCall, completed);
  await run(calls.completeCall, { ...completed, summary: "Other", urgencyRating: "P3", status: "ringing", durationSeconds: 42 });
  const row = await get(id);
  assert.deepEqual([row.status, row.durationSeconds, row.summary, row.urgencyRating, row.isHomeownerOrAuthorized, row.dispatchedAt], ["completed", 42, "Urgent", "P1", false, undefined]);
  assert.equal(await run(calls.claimSummary, { callSid, ...proof }), null);
  assert.deepEqual(await run(calls.listRecent, {}), []);
  assert.deepEqual(await run(calls.listRecent, proof), []);
  const [recent] = await run(calls.listRecent, operatorProof("recent"));
  assert.equal(recent.caller, "+1908***796");
  assert.equal(recent.summary, "Urgent");
  assert.doesNotMatch(JSON.stringify(recent), /transcript|19085550796|33704|recording/);
});
