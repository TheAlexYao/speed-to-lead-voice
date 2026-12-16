// Writes a QR code PNG that opens a text to the demo number with the demo keyword filled in:
//   sms:<TWILIO_PHONE_NUMBER>?body=<DEMO_KEYWORD>
// Usage: npm run demo-qr [-- <output.png>]   (default output: demo-qr.png)
// Reads TWILIO_PHONE_NUMBER and DEMO_KEYWORD (default "DEMO") from the environment or .env.
import "dotenv/config";
import QRCode from "qrcode";

const number = (process.env.TWILIO_PHONE_NUMBER || "").trim();
if (!/^\+[1-9]\d{7,14}$/.test(number)) {
  console.error("Set TWILIO_PHONE_NUMBER to an E.164 number, e.g. +15555550100");
  process.exit(1);
}
const keyword = (process.env.DEMO_KEYWORD || "DEMO").trim();
const out = process.argv[2] || "demo-qr.png";
const link = `sms:${number}?body=${encodeURIComponent(keyword)}`;

await QRCode.toFile(out, link, { type: "png", width: 600, margin: 2, errorCorrectionLevel: "M" });
console.log(`Wrote ${out} for ${link}`);
