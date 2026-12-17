import type { ChatMessage } from "./conversation.js";

export interface Telemetry {
  provider: "cerebras" | "gemini";
  model: string;
  status: number | "timeout" | "network" | "unconfigured" | "empty";
  latencyMs: number;
  fallbackUsed: boolean;
  fallbackReason: string | null;
}

type Attempt = Pick<Telemetry, "provider" | "model" | "status"> & { text: string };

async function attempt(provider: Telemetry["provider"], messages: ChatMessage[], schema?: object): Promise<Attempt> {
  const primary = provider === "cerebras";
  const model = primary ? process.env.CEREBRAS_MODEL || "gpt-oss-120b" : process.env.GEMINI_MODEL || "gemini-4-hydrogen";
  const key = primary ? process.env.CEREBRAS_API_KEY : process.env.GEMINI_API_KEY;
  const base = { provider, model, text: "" };
  if (!key) return { ...base, status: "unconfigured" };
  const signal = AbortSignal.timeout(primary ? 6000 : 8000);
  try {
    const limit = schema ? 1200 : 500;
    const url = primary ? "https://api.cerebras.ai/v1/chat/completions" : "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
    const response = await fetch(url, {
      method: "POST", signal, redirect: "error",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model, messages, stream: false,
        ...(primary ? { max_completion_tokens: limit } : { max_tokens: limit }),
        ...(!primary || model.startsWith("gpt-oss") ? { reasoning_effort: "low" } : {}),
        ...(schema ? { response_format: { type: "json_schema", json_schema: { name: "intake", strict: true, schema } } } : {}),
      }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return { ...base, status: response.status };
    }
    const data = await response.json() as { choices?: { message?: { content?: string } }[] };
    const text = data.choices?.[0]?.message?.content?.trim() || "";
    return { ...base, text, status: text ? response.status : "empty" };
  } catch (error) {
    return { ...base, status: signal.aborted || error instanceof Error && error.name === "TimeoutError" ? "timeout" : "network" };
  }
}

// One result per logical turn. Latency includes any wait for the primary before a retry.
export async function chat(messages: ChatMessage[], options: { turn?: number; schema?: object } = {}) {
  const started = performance.now();
  let result = await attempt("cerebras", messages, options.schema);
  const retry = typeof result.status !== "number" || result.status === 429 || result.status >= 500;
  const fallbackUsed = retry && !!process.env.GEMINI_API_KEY;
  const fallbackReason = fallbackUsed ? String(result.status) : null;
  if (fallbackUsed) result = await attempt("gemini", messages, options.schema);
  const { text, ...fields } = result;
  const latencyMs = Math.round(performance.now() - started);
  const telemetry: Telemetry = { ...fields, latencyMs, fallbackUsed, fallbackReason };
  console.info(`turn=${options.turn ?? "summary"} model=${fields.model} status=${fields.status} latency_ms=${latencyMs}`, JSON.stringify(telemetry));
  return { text, telemetry };
}
