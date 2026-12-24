import { afterEach, expect, test, vi } from "vitest";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

let dir: string | undefined;
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  if (dir) await rm(dir, { recursive: true, force: true });
});

test("a late 401 reuses the refreshed token", async () => {
  dir = await mkdtemp(join(tmpdir(), "withings-mcp-"));
  const file = join(dir, "tokens.json");
  const saved = {
    access_token: "access-1",
    refresh_token: "refresh-1",
    expires_at: Date.now() + 3_600_000,
    userid: "1",
  };
  await writeFile(file, JSON.stringify(saved));
  vi.stubEnv("WITHINGS_TOKEN_FILE", file);
  vi.stubEnv("WITHINGS_CLIENT_ID", "id");
  vi.stubEnv("WITHINGS_CLIENT_SECRET", "secret");
  vi.stubEnv("WITHINGS_REDIRECT_URI", "http://localhost/callback");

  // Withings: access-1 is rejected after a per-path delay; refresh-1 works once.
  const delays: Record<string, number> = { "/fast": 10, "/slow": 200 };
  const refreshes: (string | null)[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    if (path === "/v2/oauth2") {
      const sent = (init.body as URLSearchParams).get("refresh_token");
      refreshes.push(sent);
      if (sent !== "refresh-1" || refreshes.length > 1)
        return Response.json({ status: 401, error: "invalid refresh_token" });
      return Response.json({
        status: 0,
        body: {
          access_token: "access-2",
          refresh_token: "refresh-2",
          expires_in: 10_800,
          userid: 1,
        },
      });
    }
    if (new Headers(init.headers).get("Authorization") === "Bearer access-2")
      return Response.json({ status: 0, body: { path } });
    await delay(delays[path]);
    return Response.json({ status: 401 });
  });

  // Imported here because the token file path is read when the module loads.
  const { call } = await import("../src/withings.ts");
  const results = await Promise.allSettled([call("/fast", {}), call("/slow", {})]);

  expect(results).toEqual([
    { status: "fulfilled", value: { path: "/fast" } },
    { status: "fulfilled", value: { path: "/slow" } },
  ]);
  expect(refreshes).toEqual(["refresh-1"]);
  expect(JSON.parse(await readFile(file, "utf8")).refresh_token).toBe("refresh-2");
});
