// Withings API client: OAuth tokens on local disk, one refresh at a time, pagination.
// The only hosts contacted are account.withings.com (browser sign-in) and wbsapi.withings.net.
import { readFile, writeFile, mkdir, chmod } from "node:fs/promises";
import { homedir } from "node:os";
import { join, dirname } from "node:path";

export const API = "https://wbsapi.withings.net";
export const AUTHORIZE_URL = "https://account.withings.com/oauth2_user/authorize2";
export const SCOPES = "user.metrics,user.activity,user.info";

export const TOKEN_FILE =
  process.env.WITHINGS_TOKEN_FILE ?? join(homedir(), ".config", "withings-mcp", "tokens.json");

export interface Tokens {
  access_token: string;
  refresh_token: string;
  expires_at: number; // ms epoch
  userid: string;
}

export function config() {
  const clientId = process.env.WITHINGS_CLIENT_ID;
  const clientSecret = process.env.WITHINGS_CLIENT_SECRET;
  const redirectUri = process.env.WITHINGS_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri) {
    throw new Error("Set WITHINGS_CLIENT_ID, WITHINGS_CLIENT_SECRET and WITHINGS_REDIRECT_URI.");
  }
  return { clientId, clientSecret, redirectUri };
}

export async function loadTokens(): Promise<Tokens> {
  try {
    return JSON.parse(await readFile(TOKEN_FILE, "utf8"));
  } catch {
    throw new Error(`No Withings tokens at ${TOKEN_FILE}. Run: npm run auth`);
  }
}

export async function saveTokens(t: Tokens): Promise<void> {
  await mkdir(dirname(TOKEN_FILE), { recursive: true, mode: 0o700 });
  await writeFile(TOKEN_FILE, JSON.stringify(t, null, 2), { mode: 0o600 });
  await chmod(TOKEN_FILE, 0o600);
}

async function post(path: string, body: Record<string, string>, token?: string) {
  const res = await fetch(API + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: new URLSearchParams(body),
  });
  const data = (await res.json()) as { status: number; body: any; error?: string };
  if (data.status !== 0) {
    const err = new Error(
      `Withings ${path} status ${data.status}${data.error ? `: ${data.error}` : ""}`,
    );
    (err as any).status = data.status;
    throw err;
  }
  return data.body;
}

/** Exchange an authorization code or a refresh token for new tokens. */
export async function requestToken(
  grant: { code: string } | { refresh_token: string },
): Promise<Tokens> {
  const { clientId, clientSecret, redirectUri } = config();
  const body = await post("/v2/oauth2", {
    action: "requesttoken",
    client_id: clientId,
    client_secret: clientSecret,
    ...("code" in grant
      ? { grant_type: "authorization_code", code: grant.code, redirect_uri: redirectUri }
      : { grant_type: "refresh_token", refresh_token: grant.refresh_token }),
  });
  return {
    access_token: body.access_token,
    refresh_token: body.refresh_token,
    expires_at: Date.now() + body.expires_in * 1000,
    userid: String(body.userid),
  };
}

// Withings rotates refresh tokens, so parallel tool calls must share one refresh, and a call
// whose token was already replaced (here or by another process) must use the saved one.
let refreshing: Promise<Tokens> | undefined;
function refresh(old: Tokens): Promise<Tokens> {
  refreshing ??= (async () => {
    const saved = await loadTokens();
    if (saved.access_token !== old.access_token) return saved;
    const fresh = await requestToken({ refresh_token: saved.refresh_token });
    await saveTokens(fresh);
    return fresh;
  })().finally(() => (refreshing = undefined));
  return refreshing;
}

const INVALID_TOKEN = 401;

/** Authenticated call; follows `more`/`offset` pagination and merges `listKey` arrays. */
export async function call(
  path: string,
  params: Record<string, string>,
  listKey?: string,
): Promise<any> {
  let tokens = await loadTokens();
  if (tokens.expires_at - Date.now() < 5 * 60_000) tokens = await refresh(tokens);

  const once = async (p: Record<string, string>) => {
    try {
      return await post(path, p, tokens.access_token);
    } catch (e: any) {
      if (e.status !== INVALID_TOKEN) throw e;
      tokens = await refresh(tokens);
      return post(path, p, tokens.access_token);
    }
  };

  let body = await once(params);
  if (!listKey) return body;
  const items = [...(body[listKey] ?? [])];
  for (let page = 0; body.more && page < 50; page++) {
    body = await once({ ...params, offset: String(body.offset) });
    items.push(...(body[listKey] ?? []));
  }
  return items;
}

// ---- shaping -------------------------------------------------------------

export const MEASURE_TYPES: Record<number, string> = {
  1: "weight_kg",
  5: "fat_free_mass_kg",
  6: "fat_ratio_pct",
  8: "fat_mass_kg",
  11: "heart_rate_bpm",
  76: "muscle_mass_kg",
  77: "hydration_kg",
  88: "bone_mass_kg",
  91: "pulse_wave_velocity_ms",
  155: "vascular_age",
  168: "extracellular_water_kg",
  169: "intracellular_water_kg",
  170: "visceral_fat_index",
  226: "bmr_kcal",
  227: "metabolic_age",
};

/** YYYY-MM-DD (local midnight) → unix seconds. */
export function toUnix(ymd: string, endOfDay = false): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) throw new Error(`Expected YYYY-MM-DD, got "${ymd}"`);
  const d = new Date(`${ymd}T${endOfDay ? "23:59:59" : "00:00:00"}`);
  if (isNaN(+d)) throw new Error(`Invalid date "${ymd}"`);
  return String(Math.floor(+d / 1000));
}

/** One row per weigh-in, values scaled (value × 10^unit), named by MEASURE_TYPES. */
export function flattenMeasures(groups: any[]): Record<string, string | number>[] {
  return groups
    .filter((g) => g.category === 1) // real measurements, not user goals
    .map((g) => {
      const row: Record<string, string | number> = { time: new Date(g.date * 1000).toISOString() };
      for (const m of g.measures) {
        const name = MEASURE_TYPES[m.type] ?? `type_${m.type}`;
        row[name] = Math.round(m.value * 10 ** m.unit * 100) / 100;
      }
      return row;
    })
    .toSorted((a, b) => String(a.time).localeCompare(String(b.time)));
}
