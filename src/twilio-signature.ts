import type { RequestHandler } from "express";
import twilio from "twilio";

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
