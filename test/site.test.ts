// Root redirect to the public site, plus sanity checks on the static files in site/.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));

async function freePort(): Promise<number> {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as AddressInfo;
  probe.close();
  return port;
}

async function startServer(t: TestContext, env: Record<string, string> = {}) {
  const port = await freePort();
  const child: ChildProcess = spawn(process.execPath, ["--import", import.meta.resolve("tsx"), "--import", new URL("./stub-providers.mjs", import.meta.url).href, file("../src/server.ts")], {
    cwd: tmpdir(),
    env: { PATH: process.env.PATH, PORT: String(port), PUBLIC_BASE_URL: `http://127.0.0.1:${port}`, TWILIO_AUTH_TOKEN: "test", TWILIO_VALIDATE_SIGNATURE: "false", CEREBRAS_API_KEY: "test", CONVEX_URL: "https://stub.convex.cloud", STLV_TRIGGER_SECRET: "s", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => { child.kill(); });
  let log = "";
  child.stdout!.on("data", chunk => { log += chunk; });
  child.stderr!.on("data", chunk => { log += chunk; });
  for (let i = 0; i < 400 && !log.includes("Listening"); i++) {
    if (child.exitCode !== null) throw new Error(log);
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  if (!log.includes("Listening")) throw new Error(log);
  return (path: string) => fetch(`http://127.0.0.1:${port}${path}`, { redirect: "manual" });
}

const DEFAULT_SITE = "https://speed-to-lead-voice.pages.dev";

test("GET / redirects 302 to PUBLIC_SITE_URL and falls back on bad values", async t => {
  const byDefault = await startServer(t);
  const res = await byDefault("/");
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), DEFAULT_SITE);

  const custom = await startServer(t, { PUBLIC_SITE_URL: "https://example.com/landing" });
  const customRes = await custom("/");
  assert.equal(customRes.status, 302);
  assert.equal(customRes.headers.get("location"), "https://example.com/landing");

  for (const bad of ["javascript:alert(1)", "not a url", "ftp://example.com"]) {
    const server = await startServer(t, { PUBLIC_SITE_URL: bad });
    const badRes = await server("/");
    assert.equal(badRes.status, 302);
    assert.equal(badRes.headers.get("location"), DEFAULT_SITE);
  }
});

test("site/ ships the static assets with clean, public-safe copy", async () => {
  const webps = ["hero-phone.webp", "photo-jobsite.webp", "photo-phone-wave.webp", "photo-homeowner.webp", "photo-tools.webp"];
  for (const name of ["index.html", "styles.css", "app.js", "qr-call.svg", "og-image.jpg", "favicon.svg", "apple-touch-icon.png", "photo-jobsite-1440.webp", ...webps, "robots.txt", "sitemap.xml", "llms.txt", "_headers"]) {
    assert.ok(existsSync(file(`../site/${name}`)), `site/${name} should exist`);
  }
  const index = await readFile(file("../site/index.html"), "utf8");
  const app = await readFile(file("../site/app.js"), "utf8");
  const all = await Promise.all(["index.html", "app.js", "llms.txt", "sitemap.xml", "robots.txt", "_headers", "styles.css"].map(n => readFile(file(`../site/${n}`), "utf8")));
  const combined = all.join("\n");

  // Every WebP asset is referenced by the landing page.
  for (const name of webps) assert.match(index, new RegExp(`src="\\./${name.replace(".", "\\.")}"`), `index.html should reference ${name}`);
  assert.match(index, /src="\.\/qr-call\.svg"/);

  // Social + icon metadata.
  assert.match(index, /<link rel="icon" href="\.\/favicon\.svg" type="image\/svg\+xml">/);
  assert.match(index, /<link rel="apple-touch-icon" href="\.\/apple-touch-icon\.png">/);
  assert.match(index, /srcset="\.\/photo-jobsite-1440\.webp 1440w, \.\/photo-jobsite\.webp 2880w"/);
  assert.match(index, /<meta property="og:image" content="https:\/\/speed-to-lead-voice\.pages\.dev\/og-image\.jpg">/);
  assert.match(index, /<meta name="twitter:card" content="summary_large_image">/);
  assert.match(index, /<meta name="twitter:image" content="https:\/\/speed-to-lead-voice\.pages\.dev\/og-image\.jpg">/);
  assert.match(index, /AI receptionist for Tampa Bay contractors/);

  // One consistent font stack: no JetBrains Mono, no full-viewport height traps.
  assert.doesNotMatch(index, /JetBrains\+?Mono/i);
  assert.doesNotMatch(all[6], /JetBrains Mono/i);
  assert.doesNotMatch(all[6], /100vh/);

  // Truthful copy: no fabricated speed claim, no old fictional business name.
  assert.match(index, /class="proof-giant">24\/7</);
  assert.doesNotMatch(combined, /Under 1 sec/);
  assert.doesNotMatch(combined, /Suncoast Air/);
  assert.match(index, /Pelican Cove Plumbing &amp; Air/);
  assert.match(app, /Pelican Cove Plumbing & Air/);
  assert.match(app, /\(727\) 555-0146/);

  // No em dashes anywhere in the public copy.
  for (const [name, text] of [["index.html", index], ["app.js", app], ["styles.css", all[6]], ["llms.txt", all[2]]]) {
    assert.ok(!text.includes("\u2014"), `site/${name} must not contain em dashes`);
  }

  // Sample call pre-populates on load and never exposes placeholder rows.
  assert.doesNotMatch(index, /Waiting\.\.\./);
  assert.match(app, /showInitial\(\);/);
  assert.match(app, /renderUpTo\(2\)/);
  assert.match(index, /class="intake-row is-filled" data-field="business"/);
  // Fictional examples only: no real St. Petersburg businesses from the prospect list.
  const realNames = [/clog kings/i, /flow pros/i, /mitchell roofing/i, /phillips ac/i, /tidal restoration/i, /suncoast electric/i];
  for (const pattern of realNames) assert.doesNotMatch(combined, pattern);
  // The site must stay static and DOM-safe.
  assert.doesNotMatch(app, /innerHTML|insertAdjacentHTML|document\.write|setInterval/);
  assert.doesNotMatch(app, /Press Ctrl\+C|Copy failed/);
  assert.doesNotMatch(index, /<script(?![^>]*\bsrc=)/i);
  assert.match(index, /href="tel:\+17272973038"/);
  assert.match(index, /rel="canonical" href="https:\/\/speed-to-lead-voice\.pages\.dev\/"/);
  assert.match(index, /id="demo-number"/);
  assert.match(index, /id="demo-step-one"/);
  assert.match(index, /tabindex="0"/);
  assert.match(index, /Sarah is your AI receptionist/);
  assert.match(index, /<p class="eyebrow">SAMPLE CALL<\/p>/);
  assert.doesNotMatch(index + "\n" + app, /\b(SSRF|ConversationRelay|WebSocket|Cerebras|Convex|ElevenLabs|TwiML|HMAC|barge-in|failover|429)\b/i);
  assert.match(index, /src="\.\/hero-phone\.webp"[^>]*class="hero-phone"/);
  assert.match(await readFile(file("../site/qr-call.svg"), "utf8"), /^<svg[\s\S]*#142426/);
  assert.match(combined, /speed-to-lead-voice\.pages\.dev/);
});
