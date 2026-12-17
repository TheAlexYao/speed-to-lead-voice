// Generates the static assets for the public site in site/.
// Currently: site/qr-call.svg, a QR code that dials the live demo number.
// Usage: npm run build:site
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";

const DEMO_TEL = "tel:+17272973038";
const out = fileURLToPath(new URL("../site/qr-call.svg", import.meta.url));

await mkdir(fileURLToPath(new URL("../site/", import.meta.url)), { recursive: true });
const svg = await QRCode.toString(DEMO_TEL, {
  type: "svg",
  margin: 2,
  errorCorrectionLevel: "M",
  color: { dark: "#142426", light: "#ffffff" },
});
await writeFile(out, svg, "utf8");
console.log(`Wrote site/qr-call.svg for ${DEMO_TEL} (${Buffer.byteLength(svg, "utf8")} bytes)`);
