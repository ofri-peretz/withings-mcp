#!/bin/sh
# One-time setup on a Mac: Keychain -> Withings sign-in -> register with Claude Code.
# Re-run on each Mac (each one signs in on its own; Withings rotates refresh tokens).
set -eu
cd "$(dirname "$0")/.."
REDIRECT=${WITHINGS_REDIRECT_URI:-https://withings.wellness.ofriperetz.dev/}
kc() { security find-generic-password -s withings-mcp -a "$1" -w 2>/dev/null; }

# -w as the last option makes `security` prompt, so values never hit argv or shell history.
for item in client_id client_secret; do
  kc "$item" >/dev/null || { echo "Enter the Withings $item:"; security add-generic-password -U -s withings-mcp -a "$item" -w; }
done

[ -d node_modules ] || npm ci --ignore-scripts
WITHINGS_CLIENT_ID=$(kc client_id) WITHINGS_CLIENT_SECRET=$(kc client_secret) WITHINGS_REDIRECT_URI=$REDIRECT node src/auth.ts

claude mcp remove withings -s user >/dev/null 2>&1 || true
claude mcp add withings -s user -- sh -c "WITHINGS_CLIENT_ID=\$(security find-generic-password -s withings-mcp -a client_id -w) WITHINGS_CLIENT_SECRET=\$(security find-generic-password -s withings-mcp -a client_secret -w) WITHINGS_REDIRECT_URI=$REDIRECT exec node '$PWD/src/index.ts'"
claude mcp list | grep withings
