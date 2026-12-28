// One-time sign-in: opens the Withings consent page and waits. The hosted return page hands the code back
// to this computer by itself; with your own redirect URI, paste the URL you were redirected to.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { createInterface } from "node:readline/promises";
import { AUTHORIZE_URL, SCOPES, TOKEN_FILE, config, requestToken, saveTokens } from "./withings.ts";

const { clientId, redirectUri } = config();
// WITHINGS_TUNNEL is the name in https://<name>.trycloudflare.com, to press Allow on another device.
const tunnel = process.env.WITHINGS_TUNNEL;
const state = `${tunnel ? `away.${tunnel}` : "local"}.${randomUUID()}`;
const url = new URL(AUTHORIZE_URL);
url.search = new URLSearchParams({
  response_type: "code",
  client_id: clientId,
  scope: SCOPES,
  redirect_uri: redirectUri,
  state,
}).toString();

console.log(`1. Allow access in your browser (opening it now):\n\n${url}\n`);
if (process.platform === "darwin" && !tunnel) execFile("open", [url.href]);
console.log(
  "2. Press Allow. If your browser does not finish by itself, paste the address it lands on.",
);

const stop = new AbortController();
const returned = new Promise<URL>((resolve, reject) => {
  const server = createServer((req, res) => {
    const back = new URL(req.url ?? "/", redirectUri);
    const ours = back.searchParams.get("state") === state && back.searchParams.has("code");
    res.writeHead(ours ? 200 : 404, { "content-type": "text/plain", connection: "close" });
    res.end(ours ? "Connected. You can close this tab." : "Nothing here.");
    if (ours) resolve(back);
  });
  server.on("error", reject);
  server.listen(8765, "127.0.0.1");
  stop.signal.addEventListener("abort", () => server.close());
});

async function pasted(): Promise<URL> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  stop.signal.addEventListener("abort", () => rl.close());
  // ponytail: re-prompt instead of crashing on an empty or partial paste
  for (;;) {
    const input = (
      await rl.question("   Address (only if needed): ", { signal: stop.signal })
    ).trim();
    if (URL.canParse(input) && new URL(input).searchParams.has("code")) return new URL(input);
    console.log("   That is not the address with ?code= in it. Copy the whole address bar.");
  }
}

const back = await Promise.race(process.stdin.isTTY ? [returned, pasted()] : [returned]);
stop.abort();
if (back.searchParams.get("state") !== state) throw new Error("State mismatch: start again.");
await saveTokens(await requestToken({ code: back.searchParams.get("code")! }));
console.log(`Signed in. Tokens saved to ${TOKEN_FILE} (mode 600).`);
