# withings-mcp

A local [MCP](https://modelcontextprotocol.io) server that lets an AI assistant read **your own**
Withings data: scale and body composition, daily activity, sleep, workouts and devices.

It runs on your machine over stdio. There is no hosted backend, no account with us, and nothing
between you and Withings.

## Guarantees

| Guarantee                     | What it means                                                                                                         |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| **No analytics or telemetry** | No tracking scripts, no usage events, no error-reporting service.                                                     |
| **No logs**                   | The server writes nothing to disk or to stderr. Its stdout carries only the MCP protocol.                             |
| **No saved health data**      | Your measurements pass from Withings to your MCP client in memory and are never written to disk.                      |
| **One file, on your machine** | The only file written is your OAuth token at `~/.config/withings-mcp/tokens.json`, mode `600`. Delete it to sign out. |
| **Two hosts only**            | It talks to `account.withings.com` (sign-in) and `wbsapi.withings.net` (data). Nothing else.                          |
| **Read-only**                 | Every tool only reads. Nothing in your Withings account is changed.                                                   |
| **Two runtime dependencies**  | `@modelcontextprotocol/sdk` and `zod`. Installs with `npm ci --ignore-scripts`.                                       |

These are enforced, not just promised: [`test/withings.test.ts`](test/withings.test.ts) fails if the
source contains any other host, any logging call in the server, any file write other than the token
file, or any new runtime dependency. CI runs it on every push.

What happens to the data **after** it reaches your MCP client (for example Claude and its
conversation history) is up to that client, not this server.

## Tools

| Tool                | Returns                                                                                                                                                                    |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get_body_measures` | One row per weigh-in: weight, fat %, fat mass, fat-free mass, muscle, hydration, bone, visceral fat, BMR, metabolic age, pulse wave velocity, vascular age. Values scaled. |
| `get_activity`      | Daily steps, distance, calories, active minutes by intensity, heart-rate zones.                                                                                            |
| `get_sleep_summary` | Nightly sleep stages, score, efficiency, wake-ups, heart rate, HRV, breathing rate.                                                                                        |
| `get_workouts`      | Workouts from Withings devices or synced apps.                                                                                                                             |
| `get_devices`       | Linked devices, battery and last sync.                                                                                                                                     |

Dates are `YYYY-MM-DD`. Long ranges are paged automatically.

Body fat from a bioimpedance scale is an estimate (expect up to about ±10%). Compare weekly
averages and trends, not single readings.

## Setup

Requires Node.js 24 or newer. It runs the TypeScript source directly; there is no build step.

1. **Create a Withings developer app** at <https://developer.withings.com/dashboard/> (free). Set a
   callback URL. Any `https` URL you control works: the page does not need to load, because you copy
   the address out of your browser.
2. **Install and sign in:**

   ```bash
   git clone https://github.com/ofri-peretz/withings-mcp && cd withings-mcp
   npm ci --ignore-scripts
   export WITHINGS_CLIENT_ID=... WITHINGS_CLIENT_SECRET=... WITHINGS_REDIRECT_URI=https://withings.wellness.ofriperetz.dev
   npm run auth
   ```

   Allow access on the page that opens; the terminal finishes by itself. If it doesn't, or you use your own
   redirect URI, paste the URL your browser landed on.

3. **Add it to your MCP client.** Claude Code:

   ```bash
   claude mcp add withings \
     -e WITHINGS_CLIENT_ID=... -e WITHINGS_CLIENT_SECRET=... -e WITHINGS_REDIRECT_URI=https://withings.wellness.ofriperetz.dev \
     -- node /absolute/path/to/withings-mcp/src/index.ts
   ```

   Claude Desktop (`claude_desktop_config.json`):

   ```json
   {
     "mcpServers": {
       "withings": {
         "command": "node",
         "args": ["/absolute/path/to/withings-mcp/src/index.ts"],
         "env": {
           "WITHINGS_CLIENT_ID": "...",
           "WITHINGS_CLIENT_SECRET": "...",
           "WITHINGS_REDIRECT_URI": "https://..."
         }
       }
     }
   }
   ```

The client secret is needed at runtime because Withings expires the access token every few hours and
the refresh call requires it. Set `WITHINGS_TOKEN_FILE` to keep the token elsewhere.

## Develop

```bash
npm run check      # oxfmt, oxlint, tsrs typecheck, vitest (incl. the guarantees test)
```

## Credits

Started from [akutishevsky/withings-mcp](https://github.com/akutishevsky/withings-mcp) (MIT), a
hosted, multi-user server. This version keeps its Withings API mapping and removes the hosted parts:

- Supabase storage, including its tool-usage analytics table.
- The Google Analytics tag and the landing page.
- The HTTP server, the rate limiter and the OAuth proxy.

## License

MIT

## Callback page

`docs/` is a static page served by GitHub Pages at <https://withings.wellness.ofriperetz.dev>. Use it
as your app's callback URL, or any https URL you own. It makes no network requests and loads nothing
from other sites. It shows the address Withings sent you back to, with a copy button, and hands it on
to the sign-in that started it: this server on your computer, your own app, or your computer through a
temporary localhost.run tunnel (`WITHINGS_TUNNEL`). The code is useless without your client secret.

## One-command setup (macOS)

```bash
npm run setup
```

Stores the client ID and secret in the macOS Keychain (prompted, never on the command line), signs in once, and registers the server with Claude Code, which reads the Keychain at start. Run it once per Mac. Set `WITHINGS_REDIRECT_URI` first to use your own callback URL.
