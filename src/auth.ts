// One-time sign-in: prints the Withings consent URL, you paste back the URL you were redirected to.
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { AUTHORIZE_URL, SCOPES, TOKEN_FILE, config, requestToken, saveTokens } from "./withings.ts";

const { clientId, redirectUri } = config();
const state = randomUUID();
const url = new URL(AUTHORIZE_URL);
url.search = new URLSearchParams({
  response_type: "code",
  client_id: clientId,
  scope: SCOPES,
  redirect_uri: redirectUri,
  state,
}).toString();

console.log(`1. Allow access in your browser (opening it now):\n\n${url}\n`);
if (process.platform === "darwin") execFile("open", [url.href]);
console.log("2. Your browser lands on your redirect URI (the page may not load; that is fine).");
const rl = createInterface({ input: process.stdin, output: process.stdout });
let pasted: URL | undefined;
// ponytail: re-prompt instead of crashing on an empty or partial paste
while (!pasted?.searchParams.get("code")) {
  const input = (await rl.question("3. Paste that full URL here: ")).trim();
  pasted = URL.canParse(input) ? new URL(input) : undefined;
  if (!pasted?.searchParams.get("code"))
    console.log("   That is not the address with ?code= in it. Copy the whole address bar.");
}
rl.close();

if (pasted.searchParams.get("state") !== state) throw new Error("State mismatch: start again.");
await saveTokens(await requestToken({ code: pasted.searchParams.get("code")! }));
console.log(`Signed in. Tokens saved to ${TOKEN_FILE} (mode 600).`);
