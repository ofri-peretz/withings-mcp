import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { flattenMeasures, toUnix } from "../src/withings.ts";

test("flattenMeasures scales values, names types, drops goals, sorts by time", () => {
  const rows = flattenMeasures([
    { date: 200, category: 1, measures: [{ type: 1, value: 9512, unit: -2 }, { type: 6, value: 1875, unit: -2 }] },
    { date: 100, category: 1, measures: [{ type: 999, value: 5, unit: 0 }] },
    { date: 300, category: 2, measures: [{ type: 1, value: 90, unit: 0 }] }, // a goal
  ]);
  assert.deepEqual(rows, [
    { time: new Date(100_000).toISOString(), type_999: 5 },
    { time: new Date(200_000).toISOString(), weight_kg: 95.12, fat_ratio_pct: 18.75 },
  ]);
});

test("toUnix rejects bad dates and orders start before end", () => {
  assert.throws(() => toUnix("21/12/2026"));
  assert.throws(() => toUnix("2026-13-45"));
  assert.ok(Number(toUnix("2026-12-21")) < Number(toUnix("2026-12-21", true)));
});

// The README's guarantees, enforced: only Withings hosts, no logging in the server,
// one file write (the token file), two runtime dependencies.
test("guarantees: no third-party hosts, no logs, no writes except tokens", () => {
  const files = readdirSync("src").map((f) => [f, readFileSync(`src/${f}`, "utf8")] as const);
  for (const [f, src] of files) {
    for (const [host] of src.matchAll(/https?:\/\/[^/"'`\s]+/g)) {
      assert.match(host, /^https:\/\/(account|wbsapi)\.withings\.(com|net)$/, `${f}: ${host}`);
    }
    if (f !== "auth.ts") assert.doesNotMatch(src, /console\.|process\.std(out|err)\.write/, `${f} logs`);
    assert.equal((src.match(/writeFile\(/g) ?? []).length, f === "withings.ts" ? 1 : 0, `${f} writes files`);
  }
  const deps = JSON.parse(readFileSync("package.json", "utf8")).dependencies;
  assert.deepEqual(Object.keys(deps).sort(), ["@modelcontextprotocol/sdk", "zod"]);
});
