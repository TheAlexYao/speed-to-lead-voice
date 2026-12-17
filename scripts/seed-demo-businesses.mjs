// Creates or updates the St. Pete demo business profiles in Convex. Safe to run again: the upsert
// is keyed by slug. Public business information only, no personal contact details.
// Usage: npm run seed:demo [-- --dry-run]   (needs CONVEX_URL from the environment, .env or BWS)
//
// No profile sets a greeting: the app then picks "Thanks for calling ..." for inbound calls and
// "Thanks for reaching out to ..." for call-backs.
import "dotenv/config";
import { ConvexHttpClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";

const PLUMBING_TIERS = "Emergency: active flooding, burst pipe, sewage backing up into the home. Same day: backed-up drain, no water, leaking water heater. Routine: fixture installs, maintenance, estimates.";
const HVAC_TIERS = "Emergency: burning smell, smoke or sparks from equipment. Same day: no AC in the heat, system leaking water. Routine: tune-ups, maintenance, replacement estimates.";

const businesses = [
  {
    slug: "suncoast-demo",
    name: "Suncoast Air & Plumbing",
    serviceArea: "St. Petersburg, Florida",
    emergencyTiers: `${HVAC_TIERS} ${PLUMBING_TIERS}`,
    customPrompt: "Fictional demo company for heating, cooling and plumbing in homes.",
  },
  {
    slug: "clog-kings",
    name: "Clog Kings Plumbing",
    serviceArea: "St. Petersburg, Florida",
    emergencyTiers: PLUMBING_TIERS,
    customPrompt: "Plumbing company. Open 24/7 for emergency plumbing.",
  },
  {
    slug: "flow-pros",
    name: "Flow Pros Plumbing",
    serviceArea: "St. Petersburg, Florida",
    emergencyTiers: PLUMBING_TIERS,
    customPrompt: "Plumbing company. Open 24/7 for emergency plumbing.",
  },
  {
    slug: "mitchell-roofing",
    name: "Mitchell Roofing",
    serviceArea: "St. Petersburg, Florida",
    emergencyTiers: "Emergency: active ceiling leak, or a roof that needs emergency tarping. Same day: visible storm damage with no active leak. Routine: replacement and estimates.",
    customPrompt: "Roofing company. Services include roofing and emergency tarping. Hours: Monday to Friday, 8 AM to 5 PM. For roof calls also ask the roof material (tile, shingle or flat), whether it is leaking now, and when the storm hit.",
  },
  {
    slug: "phillips-ac",
    name: "Phillips Air Conditioning & Heating",
    serviceArea: "St. Petersburg, Florida",
    emergencyTiers: HVAC_TIERS,
    customPrompt: "Air conditioning and heating company. Hours: 8 AM to 8 PM, plus 24/7 emergency service.",
  },
  {
    slug: "tidal-restoration",
    name: "Tidal Restoration",
    serviceArea: "St. Petersburg, Florida",
    emergencyTiers: "Emergency: active flooding, standing water or raw sewage. Priority: contained water damage, mold inspection. Routine: estimates and follow-up after earlier work.",
    customPrompt: "Water and mold restoration company. Open 24/7. Also ask what caused the water, whether it is still coming in, whether the property is a home or business, and whether an insurance claim is open.",
  },
  {
    slug: "suncoast-electric",
    name: "Suncoast Electric",
    serviceArea: "St. Petersburg, Florida",
    emergencyTiers: "Emergency: sparks, smoke, a burning smell, or a downed line. Same day: partial power loss, a breaker that keeps tripping. Routine: panel upgrades, fixture installs, estimates.",
    customPrompt: "Residential and commercial electrical company. Open 24/7.",
  },
];

if (process.argv.includes("--dry-run")) {
  for (const business of businesses) console.log(`${business.slug}: ${business.name}`);
  console.log("Dry run: nothing written");
  process.exit(0);
}

const url = process.env.CONVEX_URL;
if (!url) {
  console.error("Set CONVEX_URL (environment, .env or BWS) to the Convex deployment to seed");
  process.exit(1);
}
const convex = new ConvexHttpClient(url);
const upsert = makeFunctionReference("businesses:upsert");
let failed = 0;
for (const business of businesses) {
  try {
    await convex.mutation(upsert, business);
    console.log(`Saved ${business.slug}: ${business.name}`);
  } catch (error) {
    failed += 1;
    console.error(`Could not save ${business.slug}: ${error instanceof Error ? error.message : error}`);
  }
}
if (failed) process.exit(1);
console.log(`Done: ${businesses.length} demo businesses are up to date`);
