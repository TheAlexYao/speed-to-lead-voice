// Public web pages only. Resolve once per hop and pin the selected address on the socket,
// preserving the original hostname for HTTPS certificate checks and the Host header.
import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import ipaddr from "ipaddr.js";
import { Parser } from "htmlparser2";
import { sanitizeField } from "./prompts.js";

export const MAX_BYTES = 200_000;
export function publicAddress(address: string) {
  if (!isIP(address)) return false;
  const ip = ipaddr.parse(address);
  return ip.range() === "unicast" && (ip.kind() === "ipv4" || (ip.toByteArray()[0] & 0xe0) === 0x20);
}

export async function resolvePublic(url: URL, resolve = lookup) {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port ||
      /(^|\.)(localhost|local|internal)\.?$/i.test(host)) throw Error("Blocked URL");
  const addresses = isIP(host) ? [{ address: host, family: isIP(host) }] : await resolve(host, { all: true });
  if (!addresses.length || !addresses.every(a => publicAddress(a.address))) throw Error("Blocked address");
  return addresses.find(a => a.family === 4) ?? addresses[0];
}

async function request(url: URL, signal: AbortSignal) {
  const { address, family } = await resolvePublic(url);
  signal.throwIfAborted();
  const client = url.protocol === "https:" ? https : http;
  return new Promise<http.IncomingMessage>((resolve, reject) => {
    client.get(url, {
      signal, agent: false, family,
      lookup: (_host, _opts, done) => done(null, address, family),
      headers: { Accept: "text/html,application/xhtml+xml", "Accept-Encoding": "identity" },
    }, resolve).on("error", reject);
  });
}

export async function homepage(url: URL, signal: AbortSignal) {
  for (let hop = 0; hop <= 2; hop++) {
    const res = await request(url, signal);
    const status = res.statusCode ?? 0;
    if ([301, 302, 303, 307, 308].includes(status) && res.headers.location) {
      res.destroy();
      url = new URL(res.headers.location, url);
      continue;
    }
    if (status !== 200 || !/^(text\/html|application\/xhtml\+xml)\b/i.test(res.headers["content-type"] ?? "")) {
      res.destroy();
      throw Error("No HTML");
    }
    const chunks: Buffer[] = [];
    let remaining = MAX_BYTES;
    for await (const chunk of res) {
      chunks.push(chunk.subarray(0, remaining));
      remaining -= chunk.length;
      if (remaining <= 0) break;
    }
    return { url, ...extractPage(Buffer.concat(chunks).toString()) };
  }
  throw Error("Redirect limit");
}

export function extractPage(html: string) {
  let title = "", description = "", headings = "", body = "", site = "";
  let hidden = 0, field = "";
  const parser = new Parser({
    onopentag(tag, attrs) {
      if (hidden || /^(script|style|template|noscript|svg|iframe)$/.test(tag) || "hidden" in attrs || attrs["aria-hidden"] === "true") { hidden++; return; }
      if (tag === "meta") {
        const name = (attrs.name || attrs.property || "").toLowerCase();
        if (name === "og:site_name") site = attrs.content;
        if (name === "description" || name === "og:description") description ||= attrs.content;
      }
      if (/^(title|h[1-4])$/.test(tag)) field = tag;
    },
    onclosetag(tag) {
      if (hidden) { hidden--; return; }
      if (field === tag) field = "";
    },
    ontext(text) {
      if (hidden) return;
      if (field === "title") title += text;
      else if (field) headings += " " + text;
      else body += " " + text;
    },
  });
  parser.end(html);
  return {
    site: sanitizeField(site, 80), title: sanitizeField(title, 180),
    text: [description, headings, body].map(s => sanitizeField(s, 2500)).filter(Boolean).join(" ").slice(0, 2500),
  };
}
