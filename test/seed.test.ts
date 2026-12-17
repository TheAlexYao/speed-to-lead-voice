// Runs the seed script with a stand-in for npx, so nothing reaches Convex.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";

function seed(t: TestContext, flags: string[], npxExit = 0) {
  const dir = mkdtempSync(join(tmpdir(), "stlv-seed-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const log = join(dir, "log");
  writeFileSync(log, "");
  writeFileSync(join(dir, "npx"), `#!${process.execPath}\nrequire("node:fs").appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + "\\n"); process.exit(${npxExit});\n`, { mode: 0o755 });
  const script = fileURLToPath(new URL("../scripts/seed-demo-businesses.mjs", import.meta.url));
  const { status, stdout } = spawnSync(process.execPath, [script, ...flags], { encoding: "utf8", env: { PATH: `${dir}${delimiter}${process.env.PATH}` } });
  return { status, stdout, runs: readFileSync(log, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line) as string[]) };
}

test("seed script: --json and --dry-run write nothing", t => {
  const json = seed(t, ["--json"]);
  const businesses = JSON.parse(json.stdout) as any[];
  assert.deepEqual(businesses.map(b => b.slug), ["suncoast-demo", "clog-kings", "flow-pros", "mitchell-roofing", "phillips-ac", "tidal-restoration", "suncoast-electric"]);
  assert.ok(businesses.every(b => b.name && !("greeting" in b)));
  const dry = seed(t, ["--dry-run"]);
  assert.match(dry.stdout, /Dry run: nothing written/);
  assert.deepEqual([json.status, json.runs, dry.status, dry.runs], [0, [], 0, []]);
});

test("seed script: upserts every profile through the Convex CLI and stops on a failure", t => {
  const dev = seed(t, []);
  assert.equal(dev.status, 0);
  assert.equal(dev.runs.length, 7);
  assert.deepEqual(dev.runs[1].slice(0, 3), ["convex", "run", "businesses:upsert"]);
  assert.equal(JSON.parse(dev.runs[1][3]).slug, "clog-kings");
  assert.deepEqual(seed(t, ["--prod"]).runs[0].slice(0, 4), ["convex", "run", "--prod", "businesses:upsert"]);
  const failed = seed(t, [], 1);
  assert.deepEqual([failed.status, failed.runs.length], [1, 1]);
});
