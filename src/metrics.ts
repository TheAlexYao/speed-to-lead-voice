import type { Telemetry } from "./llm.js";
import { lookupStats } from "./lookup.js";
import { convexQuery, type CallRecord } from "./convex.js";

export interface CallRow extends CallRecord {
  turnCount?: number;
  fallbackCount?: number;
  providersUsed?: string[];
  latenciesMs?: number[];
  avgLatencyMs?: number;
  p95LatencyMs?: number;
}

export const maskCaller = (phone?: string) => phone && /^\+\d{8,15}$/.test(phone) ? phone.slice(0, 5) + "***" + phone.slice(-3) : undefined;
export const redactNumbers = (s?: string) => s?.replace(/\+?\d(?:[ ().-]*\d){6,}/g, "[number]");
const calls = new Map<string, CallRow>();
const errors: number[] = [];
export function recordError() {
  errors.push(Date.now());
  if (errors.length > 1000) errors.shift();
}

export function track(callSid: string, fields: Partial<CallRow> = {}) {
  const row = calls.get(callSid) ?? { callSid, status: "initiated", createdAt: Date.now() };
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) Object.assign(row, { [k]: v });
  calls.set(callSid, row);
  if (calls.size > 100) calls.delete(calls.keys().next().value!);
  return row;
}

export function latencyStats(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return {
    avgLatencyMs: Math.round(values.reduce((sum, n) => sum + n, 0) / (values.length || 1)),
    p95LatencyMs: sorted[Math.ceil(values.length * 0.95) - 1] ?? 0,
  };
}

export function turnStats(turns: Telemetry[]) {
  const latenciesMs = turns.map(t => t.latencyMs);
  return {
    turnCount: turns.length, fallbackCount: turns.filter(t => t.fallbackUsed).length,
    providersUsed: [...new Set(turns.map(t => t.provider))], latenciesMs, ...latencyStats(latenciesMs),
  };
}

export async function recentCallsWithStatus(): Promise<{ rows: CallRow[]; ok: boolean }> {
  const byId = new Map<string, CallRow>();
  let ok = true;
  try {
    const saved = await convexQuery<CallRow[]>("calls:listRecent");
    if (Array.isArray(saved)) for (const row of saved) byId.set(row.callSid, row);
  } catch { ok = false; recordError(); }
  for (const [id, row] of calls) byId.set(id, { ...byId.get(id), ...row });
  return { rows: [...byId.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, 100), ok };
}

export async function recentCalls() {
  return (await recentCallsWithStatus()).rows;
}

export function callMetadata(row: CallRow) {
  const {
    callSid, status, durationSeconds, businessName, urgencyRating, summary,
    callerName, issue, zipCode, serviceAddress, callbackWindow, isHomeownerOrAuthorized,
    outcome, requestedWindow, priceAsked, feeAcknowledged, addressProvided,
    turnCount, avgLatencyMs, fallbackCount, createdAt, caller,
  } = row;
  return {
    callSid, status, durationSeconds,
    businessName: redactNumbers(businessName), urgencyRating, summary: redactNumbers(summary),
    callerName: redactNumbers(callerName), issue: redactNumbers(issue), zipCode,
    serviceAddress: redactNumbers(serviceAddress), callbackWindow, isHomeownerOrAuthorized,
    outcome, requestedWindow, priceAsked, feeAcknowledged, addressProvided,
    turnCount, avgLatencyMs, fallbackCount, createdAt,
    caller: /^\+\d{4}\*{3}\d{3}$/.test(caller ?? "") ? caller : maskCaller(caller),
  };
}

const ratePct = (count: number, total: number) => total ? Math.round((count / total) * 1000) / 10 : 0;

export function metrics(rows: CallRow[]) {
  const turnCount = rows.reduce((sum, r) => sum + (r.turnCount || 0), 0);
  const fallbackCount = rows.reduce((sum, r) => sum + (r.fallbackCount || 0), 0);
  const estimateWindowsRequested = rows.filter(r => r.outcome === "estimate_window_requested").length;
  const priceQuestionsHandled = rows.filter(r => r.priceAsked === true).length;
  return {
    totalCalls: rows.length, completedCalls: rows.filter(r => r.status === "completed").length,
    turnCount, fallbackCount, cerebrasCount: turnCount - fallbackCount, geminiCount: fallbackCount,
    ...latencyStats(rows.flatMap(r => r.latenciesMs ?? [])),
    lookupCacheHits: lookupStats.hits, lookupCacheMisses: lookupStats.misses,
    lookupErrors: lookupStats.errors, recentErrors: errors.filter(t => Date.now() - t < 3600_000).length,
    estimateWindowsRequested,
    estimateWindowRatePct: ratePct(estimateWindowsRequested, rows.length),
    priceQuestionsHandled,
    priceQuestionRatePct: ratePct(priceQuestionsHandled, rows.length),
  };
}
