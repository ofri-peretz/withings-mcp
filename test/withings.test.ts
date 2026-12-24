import { test, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { flattenMeasures, toUnix } from "../src/withings.ts";

test("flattenMeasures scales values, names types, drops goals, sorts by time", () => {
  const rows = flattenMeasures([
    {
      date: 200,
      category: 1,
      measures: [
        { type: 1, value: 9512, unit: -2 },
        { type: 6, value: 1875, unit: -2 },
      ],
    },
    { date: 100, category: 1, measures: [{ type: 999, value: 5, unit: 0 }] },
    { date: 300, category: 2, measures: [{ type: 1, value: 90, unit: 0 }] }, // a goal
  ]);
  expect(rows).toEqual([
    { time: new Date(100_000).toISOString(), type_999: 5 },
    { time: new Date(200_000).toISOString(), weight_kg: 95.12, fat_ratio_pct: 18.75 },
  ]);
});

test("toUnix rejects bad dates and orders start before end", () => {
  expect(() => toUnix("21/12/2026")).toThrow();
  expect(() => toUnix("2026-13-45")).toThrow();
  expect(Number(toUnix("2026-12-21")) < Number(toUnix("2026-12-21", true))).toBe(true);
});

// What each src file may import from node:fs and node:fs/promises. Unlisted files: nothing.
const FS_IMPORTS: Record<string, string[]> = {
  "withings.ts": ["readFile", "writeFile", "mkdir", "chmod"],
};

/** Every use of the fs module in `src` that is not a plain named import of an allowed name. */
function fsViolations(file: string, src: string): string[] {
  const allowed = FS_IMPORTS[file] ?? [];
  const violations: string[] = [];
  const rest = src.replace(
    /\bimport\s*\{([^}]*)\}\s*from\s*["'](?:node:)?fs(?:\/promises)?["']/g,
    (_, names: string) => {
      const imported = names.split(",").map((name) => name.trim());
      violations.push(...imported.filter((name) => name && !allowed.includes(name)));
      return "";
    },
  );
  // Any mention of the module left over is a namespace, default or dynamic import, or a require.
  return [...violations, ...(rest.match(/["'`](?:node:)?fs(?:\/promises)?["'`]/g) ?? [])];
}

test("the guarantee check rejects other file writes", () => {
  const bad = [
    `import { appendFile } from "node:fs/promises";`,
    `import { writeFileSync } from "node:fs";`,
    `import { appendFileSync } from "node:fs";`,
    `import { createWriteStream } from "node:fs";`,
    `import { open } from "node:fs/promises";\nawait open("x", "w");`,
    `import * as fs from "node:fs";`,
    `import fs from "node:fs";`,
    `import fs, { readFile } from "node:fs/promises";`,
    `import { default as fs } from "node:fs";`,
    `import { writeFile as save } from "node:fs/promises";`,
    `import {\n  readFile,\n  appendFile,\n} from "node:fs/promises";`,
    `import { appendFile } from 'fs/promises';`,
    `const fs = await import("node:fs");`,
    `const fs = require("fs");`,
  ];
  for (const src of bad) expect(fsViolations("withings.ts", src), src).not.toEqual([]);

  const allowed = `import {\n  readFile,\n  writeFile,\n} from "node:fs/promises";`;
  expect(fsViolations("withings.ts", allowed)).toEqual([]);
  expect(fsViolations("index.ts", allowed)).toEqual(["readFile", "writeFile"]);
});

// The README's guarantees, enforced: only Withings hosts, no logging in the server,
// one file write (the token file), two runtime dependencies.
test("guarantees: no third-party hosts, no logs, no writes except tokens", () => {
  const files = readdirSync("src").map((f) => [f, readFileSync(`src/${f}`, "utf8")] as const);
  for (const [f, src] of files) {
    for (const [host] of src.matchAll(/https?:\/\/[^/"'`\s]+/g)) {
      expect(host, `${f}: ${host}`).toMatch(/^https:\/\/(account|wbsapi)\.withings\.(com|net)$/);
    }
    if (f !== "auth.ts")
      expect(src, `${f} logs`).not.toMatch(/console\.|process\.std(out|err)\.write/);
    expect(fsViolations(f, src), `${f} uses node:fs beyond its allowlist`).toEqual([]);
    expect((src.match(/writeFile\(/g) ?? []).length, `${f} writes files`).toBe(
      f === "withings.ts" ? 1 : 0,
    );
  }
  const deps = JSON.parse(readFileSync("package.json", "utf8")).dependencies;
  expect(Object.keys(deps).toSorted()).toEqual(["@modelcontextprotocol/sdk", "zod"]);
});
