#!/usr/bin/env node
// Fetch sponsored search results from SerpApi or Serper and export normalized prospect candidates.
import "dotenv/config";
import { writeFile } from "node:fs/promises";

type Ad = { title?: string; phone?: string; displayed_link?: string; link?: string; source?: string; rating?: number | string; reviews?: number | string };
type Result = { ads?: Ad[]; local_ads?: Ad[]; local_services_ads?: Ad[]; local_results?: Ad[]; places?: Ad[]; organic_results?: Ad[] };
const queries = process.argv.slice(2).length ? process.argv.slice(2) : ["emergency roof repair tampa", "emergency ac repair st petersburg"];
const provider = process.env.ADS_SEARCH_PROVIDER || (process.env.SERPAPI_KEY ? "serpapi" : "serper");
const key = provider === "serpapi" ? process.env.SERPAPI_KEY : process.env.SERPER_API_KEY;
if (!key) throw new Error("Set SERPAPI_KEY or SERPER_API_KEY");

async function search(query: string): Promise<Result> {
  if (provider === "serpapi") {
    const url = new URL("https://serpapi.com/search.json");
    url.searchParams.set("engine", "google"); url.searchParams.set("q", query); url.searchParams.set("api_key", key!);
    const response = await fetch(url); if (!response.ok) throw new Error(`SerpApi returned ${response.status}`);
    return await response.json() as Result;
  }
  const response = await fetch("https://google.serper.dev/search", { method: "POST", headers: { "X-API-KEY": key!, "Content-Type": "application/json" }, body: JSON.stringify({ q: query }) });
  if (!response.ok) throw new Error(`Serper returned ${response.status}`);
  return await response.json() as Result;
}

const candidates = new Map<string, { company: string; phone?: string; website?: string; rating?: string | number; source: string; query: string }>();
for (const query of queries) {
  const data = await search(query);
  const items = [...(data.local_services_ads || []), ...(data.local_ads || []), ...(data.ads || []), ...(data.local_results || []), ...(data.places || [])];
  for (const item of items) {
    if (!item.title) continue;
    const website = item.link;
    const id = website || `${item.title}:${item.phone || ""}`;
    candidates.set(id, { company: item.title, phone: item.phone, website, rating: item.rating, source: provider, query });
  }
}
const output = [...candidates.values()];
const path = process.env.ADS_OUTPUT || "ads-prospects.json";
await writeFile(path, JSON.stringify({ fetchedAt: new Date().toISOString(), candidates: output }, null, 2), { mode: 0o600 });
console.log(`Wrote ${output.length} candidate records to ${path}`);
