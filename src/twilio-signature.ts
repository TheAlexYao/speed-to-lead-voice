import type { IncomingMessage } from "node:http";
import type { RequestHandler } from "express";
import twilio from "twilio";
import { relayUrl } from "./relay.js";

// Twilio signature check for every Twilio-facing HTTP route. On by default; the only way to
// turn it off is TWILIO_VALIDATE_SIGNATURE=false (for local experiments only).
// Twilio signs the full public URL it called (PUBLIC_BASE_URL + path + query) plus the POST
// form parameters with the account auth token.
export const signatureValidationEnabled = () => process.env.TWILIO_VALIDATE_SIGNATURE !== "false";

export const validateTwilioSignature: RequestHandler = (req, res, next) => {
  if (!signatureValidationEnabled()) return next();
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const baseUrl = process.env.PUBLIC_BASE_URL;
  if (!authToken || !baseUrl) {
    console.error("Twilio signature check needs TWILIO_AUTH_TOKEN and PUBLIC_BASE_URL");
    return res.status(500).send("Server not configured");
  }
  const signature = req.header("X-Twilio-Signature");
  const url = `${baseUrl.replace(/\/$/, "")}${req.originalUrl}`;
  if (!signature || !twilio.validateRequest(authToken, signature, url, req.body ?? {})) {
    console.warn(`Rejected unsigned or invalid Twilio request to ${req.originalUrl}`);
    return res.status(403).send("Invalid Twilio signature");
  }
  next();
};

// ConversationRelay sends X-Twilio-Signature on the WebSocket handshake (Twilio docs: "Conversation
// Relay includes an X-Twilio-Signature header in the initial WebSocket handshake request"), signed
// like a webhook over the URL Twilio was told to connect to, with no body params. We validate the
// exact URL Twilio requested: the relay origin from relayUrl() (RELAY_WS_URL, or PUBLIC_BASE_URL with
// https -> wss) plus the request path and query as received. Query params such as businessSlug,
// archetype and leadId are therefore covered by the signature and cannot be added or changed.
export function validTwilioUpgrade(request: IncomingMessage): boolean {
  if (!signatureValidationEnabled()) return true;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const signature = request.headers["x-twilio-signature"];
  if (!authToken || typeof signature !== "string" || !signature) return false;
  let origin: string;
  try { origin = relayUrl().origin; } catch { return false; }
  return twilio.validateRequest(authToken, signature, `${origin}${request.url ?? ""}`, {});
}
