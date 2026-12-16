import twilio from "twilio";

function client() {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!sid || !token) throw new Error("Twilio credentials are required for notifications");
  return twilio(sid, token);
}
function fromNumber() {
  const number = process.env.TWILIO_PHONE_NUMBER;
  if (!number) throw new Error("TWILIO_PHONE_NUMBER is required");
  return number;
}

export async function sendDemoFollowUp(to: string, link: string, measuredLatency?: string) {
  const latency = measuredLatency ? ` Measured response latency in this demo: ${measuredLatency}.` : "";
  return client().messages.create({ to, from: fromNumber(), body: `Thanks for trying the AI receptionist demo.${latency} See details and book a follow-up: ${link}` });
}

export async function sendOwnerAlert(input: { to: string; urgency: "P1" | "P2" | "P3"; summary: string; customerName?: string; callbackNumber: string; transcriptSnippet?: string }) {
  const body = `New ${input.urgency} lead: ${input.customerName || "Name not provided"}. Callback: ${input.callbackNumber}. ${input.summary}${input.transcriptSnippet ? ` Excerpt: ${input.transcriptSnippet.slice(0, 300)}` : ""}`;
  return client().messages.create({ to: input.to, from: fromNumber(), body: body.slice(0, 1500) });
}
