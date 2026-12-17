import type { ChatMessage } from "./conversation.js";

export interface Telemetry {
  provider: "cerebras" | "fireworks" | "gemini";
  model: string;
  status: number | "timeout" | "network" | "unconfigured" | "empty";
  latencyMs: number;
  fallbackUsed: boolean;
  fallbackReason: string | null;
}

type Attempt = Pick<Telemetry, "provider" | "model" | "status"> & { text: string };

const providers = {
  cerebras: {
    key: "CEREBRAS_API_KEY", model: "CEREBRAS_MODEL", defaultModel: "gpt-oss-120b",
    url: "https://api.cerebras.ai/v1/chat/completions", timeoutMs: 6000,
  },
  fireworks: {
    key: "FIREWORKS_API_KEY", model: "FIREWORKS_MODEL", defaultModel: "accounts/fireworks/models/deepseek-v4p1-flash-1214",
    url: "https://api.fireworks.ai/inference/v1/chat/completions", timeoutMs: 6000,
  },
  gemini: {
    key: "GEMINI_API_KEY", model: "GEMINI_MODEL", defaultModel: "gemini-4-hydrogen",
    url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", timeoutMs: 8000,
  },
} as const;

async function attempt(provider: Telemetry["provider"], messages: ChatMessage[], schema?: object): Promise<Attempt> {
  const config = providers[provider];
  const model = process.env[config.model] || config.defaultModel;
  const key = process.env[config.key];
  const base = { provider, model, text: "" };
  if (!key) return { ...base, status: "unconfigured" };
  const signal = AbortSignal.timeout(config.timeoutMs);
  try {
    const limit = schema ? 1200 : 500;
    const response = await fetch(config.url, {
      method: "POST", signal, redirect: "error",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model, messages, stream: false,
        ...(provider === "cerebras" ? { max_completion_tokens: limit } : { max_tokens: limit }),
        ...(provider === "gemini" || provider === "cerebras" && model.startsWith("gpt-oss") ? { reasoning_effort: "low" } : {}),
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

const retryable = (result: Attempt) => typeof result.status !== "number" || result.status === 429 || result.status >= 500;

// One result per logical turn. Latency includes any wait for the primary before a retry.
// Order: Cerebras, then Fireworks (when configured), then Gemini (when configured).
export async function chat(messages: ChatMessage[], options: { turn?: number; schema?: object } = {}) {
  const started = performance.now();
  let result = await attempt("cerebras", messages, options.schema);
  let fallbackUsed = false;
  let fallbackReason: string | null = null;
  if (retryable(result)) {
    if (process.env.FIREWORKS_API_KEY) {
      fallbackUsed = true;
      fallbackReason = String(result.status);
      result = await attempt("fireworks", messages, options.schema);
    }
    if ((!fallbackUsed || !result.text) && process.env.GEMINI_API_KEY) {
      fallbackUsed = true;
      fallbackReason ??= String(result.status);
      result = await attempt("gemini", messages, options.schema);
    }
  }
  const { text, ...fields } = result;
  const latencyMs = Math.round(performance.now() - started);
  const telemetry: Telemetry = { ...fields, latencyMs, fallbackUsed, fallbackReason };
  console.info(`turn=${options.turn ?? "summary"} model=${fields.model} status=${fields.status} latency_ms=${latencyMs}`, JSON.stringify(telemetry));
  return { text, telemetry };
}
