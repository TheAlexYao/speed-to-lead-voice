import { sanitizeField, type BusinessProfile } from "./prompts.js";
import { homepage, MAX_BYTES } from "./website.js";

export type Mention = { name: string; domain?: string; city?: string };
export const joinLetters = (text: string) => text.replace(/\b[a-z](?:[\s-]+[a-z]){2,}\b/gi, word => word.replace(/[\s-]/g, "").toLowerCase());

export function mention(text: string, previous = "", opening = true): Mention | undefined {
  const line = joinLetters(text).replace(/\s+dot\s+/gi, ".").replace(/^dot\s+/i, ".");
  if (/@|(?:\d[\s().-]*){7}|\b(?!https?:)[a-z]+:\/\//i.test(line)) return;
  const target = /^\.[a-z]{2,}\b/i.test(line) ? previous + line : line;
  const domain = target.match(/\b(?:www\.)?((?:[a-z\d][a-z\d-]{0,62}\.)+[a-z]{2,24})\b/i)?.[1]?.toLowerCase();
  if (domain && domain.length <= 253) return { domain, name: domain.split(".")[0] };
  const intro = /^(?:(?:my|our|the) (?:business|company|website)(?: name)?(?: is called| is|'s)|it's|we're|we are|i run|i own|look up|try|switch to|pretend you're)\s+/i;
  const label = line.replace(intro, "").replace(/[.!?,]+$/, "").trim();
  const [name, city] = label.split(/\s+(?:in|near|out of)\s+|,\s+/, 2);
  if (!name || name.length > 80 || !/^[\p{L}\d& '’.-]+$/u.test(name) || name.split(/\s+/).length > 6) return;
  if (/^(?:i|we|you|my|yes|no|hello|hi|hey|what|who|why|how|where|can|are|is|it|a|the|this|please|thanks|okay|sure|help|fine|great|ok|sorry|plumbing|roofing|hvac|electric|demo)\b|\b(?:leak\w*|burst|smell|gas|fire|spark\w*|flood\w*|help|broken|out|emergency|need|quote|estimate|appointment|zip|call|tune-up|repair|tomorrow)\b/i.test(name)) return;
  const business = /\b(plumbing|electric\w*|roofing|air conditioning|hvac|restoration|heating|design|studio|consulting|services|partners|co|llc|inc|group|solutions|kings|pros|spa|dental|bakery)\b/i;
  if (!intro.test(line) && !(business.test(name) && /\s/.test(name)) &&
      !(opening && (city || /^[a-z][\w'-]{2,}(?: [a-z][\w'-]+){0,3}$/i.test(name)))) return;
  return { name, city: city && /^[\p{L} .'-]{2,50}$/u.test(city) ? city : undefined };
}

const keyOf = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
export function matchSeed({ name }: Mention, seeds: BusinessProfile[]) {
  const key = keyOf(name);
  if (key.length < 3) return;
  const exact = seeds.find(b => [b.slug, b.name].some(v => keyOf(v) === key));
  if (exact) return exact;
  const matches = seeds.filter(b => [b.slug, b.name].some(v => {
    const other = keyOf(v);
    if (key.length < 6) return false;
    if (key.startsWith(other) || other.startsWith(key)) return true;
    // Allow one recognition error, without picking between ambiguous matches.
    let i = 0;
    while (i < key.length && key[i] === other[i]) i++;
    return key.slice(i + 1) === other.slice(i + 1) || key.slice(i) === other.slice(i + 1) || key.slice(i + 1) === other.slice(i);
  }));
  if (matches.length === 1) return matches[0];
}

type SearchResult = { title?: string; link?: string; snippet?: string };
type Knowledge = { title?: string; website?: string; description?: string; type?: string; attributes?: Record<string, string> };
async function search(input: Mention, signal: AbortSignal) {
  const response = await fetch("https://google.serper.dev/search", {
    method: "POST", redirect: "error", signal,
    headers: { "X-API-KEY": process.env.SERPER_API_KEY!, "Content-Type": "application/json" },
    body: JSON.stringify({ q: input.domain || [input.name, input.city].filter(Boolean).join(" "), num: 3 }),
  });
  if (!response.ok || !response.body) throw Error("Search failed");
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body) {
    if ((size += chunk.length) > MAX_BYTES) throw Error("Search response too large");
    chunks.push(chunk);
  }
  const data: { organic?: SearchResult[]; knowledgeGraph?: Knowledge } = JSON.parse(Buffer.concat(chunks).toString());
  const kg = data.knowledgeGraph;
  const results = data.organic?.slice(0, 3) || [];
  const text = [kg?.type, kg?.description, ...results.flatMap(r => [r.title, r.snippet])].filter(Boolean).join("\n");
  if (!text) return;
  const link = [kg?.website, ...results.map(r => r.link)].find(s => s && /^https?:\/\//i.test(s) &&
    !/(?:yelp|angi|facebook|instagram|linkedin|bbb|yellowpages|tripadvisor|mapquest|google)\./i.test(s));
  return { kg, text, url: link ? new URL(link) : undefined };
}

async function retrieve(input: Mention, signal: AbortSignal) {
  const started = performance.now();
  const hasSearch = !!process.env.SERPER_API_KEY;
  const first = hasSearch ? AbortSignal.any([signal, AbortSignal.timeout(2100)]) : signal;
  let page = input.domain ? await homepage(new URL("https://" + input.domain), first).catch(() => undefined) : undefined;
  if (page && (!page.text || /just a moment|captcha|access denied/i.test(page.title))) page = undefined;
  const found = !page && hasSearch ? await search(input, signal) : undefined;
  if (found?.url && performance.now() - started < 2400 && !signal.aborted) {
    page = await homepage(found.url, AbortSignal.any([signal, AbortSignal.timeout(1000)])).catch(() => undefined);
  }
  if (!page && !found) return;
  const url = page?.url ?? found?.url;
  const domain = url?.hostname.replace(/^www\./, "") ?? input.domain ?? "";
  const title = page?.title.split(/\s+[|–—-]\s+/).find(s => keyOf(s).includes(keyOf(input.name)));
  const name = sanitizeField(page?.site || found?.kg?.title || title || input.name, 80);
  const servicesSummary = sanitizeField([page?.title, page?.text.slice(0, found ? 1500 : 2500), found?.text].filter(Boolean).join("\n"), 2500);
  if (!name || !servicesSummary) return;
  const facts = name + " " + servicesSummary.slice(0, 450);
  const industry = /\b(plumbing|hvac|roofing|electrician|air conditioning|electrical services|water damage restoration)\b/i.test(facts)
    ? "home services" : sanitizeField(found?.kg?.type || facts.match(/\b(?:AI consultancy|consulting|engineering|design|software|dentistry|restaurant)\b/i)?.[0], 80);
  return {
    slug: domain || keyOf(name), name, domain, industry, servicesSummary,
    serviceArea: sanitizeField(found?.kg?.attributes?.["Service area"] || input.city, 120),
    hours: sanitizeField(found?.kg?.attributes?.Hours || servicesSummary.match(/\bhours?[: ]+([^.!?]{4,90})/i)?.[1], 100),
    sourceUrl: url?.origin.slice(0, 300) || "https://google.serper.dev/search", confidence: page ? "high" : "medium",
  };
}

const cache = new Map<string, { expires: number; profile: BusinessProfile }>();
export const lookupStats = { hits: 0, misses: 0, errors: 0 };

export async function lookupBusiness(input: Mention, onWait: () => void = () => {}) {
  const key = input.domain || [input.name, input.city].join("|").toLowerCase();
  const cached = cache.get(key);
  cache.delete(key);
  if (cached && cached.expires > Date.now()) {
    lookupStats.hits++;
    cache.set(key, cached);
    return cached.profile;
  }
  if (!input.domain && !process.env.SERPER_API_KEY) return;
  lookupStats.misses++;
  onWait();
  // Also bound DNS, which the OS resolver cannot cancel.
  const controller = new AbortController();
  let timer: NodeJS.Timeout;
  const deadline = new Promise<undefined>(resolve => {
    timer = setTimeout(() => { controller.abort(); resolve(undefined); }, 3500);
  });
  const profile = await Promise.race([retrieve(input, controller.signal), deadline])
    .catch(() => undefined).finally(() => clearTimeout(timer));
  if (!profile) { lookupStats.errors++; return; }
  if (cache.size >= 200) cache.delete(cache.keys().next().value!);
  cache.set(key, { profile, expires: Date.now() + 3_600_000 });
  return profile;
}
