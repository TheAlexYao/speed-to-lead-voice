// Creates or updates the St. Pete demo business profiles in Convex. Safe to run again: the upsert
// is keyed by slug. Public business information only, no personal contact details.
//
// businesses:upsert is an internal mutation, so this goes through the Convex CLI and needs a machine
// with Convex access: `npx convex login`, or CONVEX_DEPLOY_KEY from the environment, .env or BWS.
// Usage: npm run seed:demo [-- --prod | --dry-run | --json]
//   --prod     write to the project's production deployment (a deploy key always picks its own)
//   --dry-run  list the profiles, write nothing
//   --json     print the profiles as JSON, write nothing
import { spawnSync } from "node:child_process";
import { pathToFileURL, fileURLToPath } from "node:url";

const PLUMBING_TIERS = "Emergency: active flooding, burst pipe, sewage backing up into the home. Same day: backed-up drain, no water, leaking water heater. Routine: fixture installs, maintenance, estimates.";
const HVAC_TIERS = "Emergency: burning smell, smoke or sparks from equipment. Same day: no AC in the heat, system leaking water. Routine: tune-ups, maintenance, replacement estimates.";

export const businesses = [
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

function seed(flags) {
  if (flags.includes("--json")) return console.log(JSON.stringify(businesses, null, 2));
  if (flags.includes("--dry-run")) {
    for (const business of businesses) console.log(`${business.slug}: ${business.name}`);
    return console.log("Dry run: nothing written");
  }
  const target = flags.includes("--prod") ? ["--prod"] : [];
  for (const business of businesses) {
    const { status, error } = spawnSync("npx", ["convex", "run", ...target, "businesses:upsert", JSON.stringify(business)], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      stdio: ["inherit", "ignore", "inherit"],
    });
    if (status !== 0) {
      // Usually missing access or a wrong deployment, so the other profiles would fail the same way.
      console.error(`Could not save ${business.slug}${error ? `: ${error.message}` : ""}; stopped. It is safe to run this again.`);
      process.exitCode = 1;
      return;
    }
    console.log(`Saved ${business.slug}: ${business.name}`);
  }
  console.log(`Done: ${businesses.length} demo businesses are up to date`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) seed(process.argv.slice(2));
