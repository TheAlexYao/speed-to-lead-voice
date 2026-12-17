// Preloaded into the server process by server.test.ts. Replaces every outside service (Convex and
// Cerebras over fetch, the Twilio REST client) and reports each request to the parent process.
import twilio from "twilio";

const mode = process.env.STUB_CONVEX ?? "ok";
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

globalThis.fetch = async (input, init) => {
  const url = String(input);
  const body = JSON.parse(init.body);
  if (url.startsWith("https://api.cerebras.ai/")) {
    process.send({ kind: "llm", body });
    const said = body.messages.at(-1).content;
    if (said === "break the model") return json({}, 500);
    if (said === "think slowly") await new Promise(resolve => setTimeout(resolve, 300));
    return json({ choices: [{ message: { content: `**Okay**, you said: ${said}` } }] });
  }
  if (!url.startsWith("https://stub.convex.cloud/")) throw new Error(`Unexpected request to ${url}`);
  const args = body.args[0];
  process.send({ kind: "convex", path: body.path, args });
  if (mode === "down") throw new Error("Convex is down");
  if (body.path === "businesses:getBySlug") return json({ status: "success", value: args.slug === "clog-kings" ? { _id: "biz1", slug: "clog-kings", name: "Clog Kings Plumbing", greeting: "Stored greeting that must never play." } : null });
  if (body.path === "calls:completeCall" && args.callSid === "CAmissing") return json({ status: "error", errorMessage: "Server Error", errorData: "Call not found" });
  if (body.path === "calls:completeCall" && args.callSid === "CAbroken") return json({ status: "error", errorMessage: "Server Error" });
  return json({ status: "success", value: body.path === "calls:createLead" ? "lead1" : "ok" });
};

twilio.RequestClient.prototype.request = async options => {
  process.send({ kind: "twilio", data: options.data });
  return { statusCode: 201, body: { sid: "CAoutbound" } };
};
