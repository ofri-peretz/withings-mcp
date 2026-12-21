// One-time sign-in: prints the Withings consent URL, you paste back the URL you were redirected to.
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

console.log(`1. Open and allow access:\n\n${url}\n`);
console.log("2. Your browser lands on your redirect URI (the page may not load; that is fine).");
const rl = createInterface({ input: process.stdin, output: process.stdout });
const pasted = new URL((await rl.question("3. Paste that full URL here: ")).trim());
rl.close();

if (pasted.searchParams.get("state") !== state) throw new Error("State mismatch: start again.");
const code = pasted.searchParams.get("code");
if (!code) throw new Error("No ?code= in that URL.");

await saveTokens(await requestToken({ code }));
console.log(`Signed in. Tokens saved to ${TOKEN_FILE} (mode 600).`);
