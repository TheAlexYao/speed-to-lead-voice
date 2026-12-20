#!/usr/bin/env bash
# Run a command with Speed to Lead Voice secrets loaded from Bitwarden Secrets Manager (BWS).
#
# Usage: scripts/with-bws-env.sh <command> [args...]
#   e.g. scripts/with-bws-env.sh npm run dev
#
# - A variable that is already set (shell env) is never overwritten; .env still works through dotenv.
# - If bws, jq or an access token is missing, the command runs unchanged with the current env.
# - Token lookup order: $BWS_ACCESS_TOKEN, ~/.config/bws/access-token, macOS Keychain item "bws-access-token".
# - Optional: $BWS_PROJECT_ID limits the lookup to one BWS project.
# - Secret values are held in memory only. Nothing here prints, logs or writes a value to disk.
#   Secret JSON reaches jq through a pipe (no here-string temp file), and BWS_ACCESS_TOKEN is
#   removed from the environment before the wrapped command starts.
set -euo pipefail

# App variable -> BWS secret key (SERPER_API_KEY and SERPAPI_KEY are optional, for npm run scrape-ads)
MAP='
TWILIO_ACCOUNT_SID   STLV_TWILIO_ACCOUNT_SID
TWILIO_AUTH_TOKEN    STLV_TWILIO_AUTH_TOKEN
TWILIO_PHONE_NUMBER  STLV_TWILIO_PHONE_NUMBER
CEREBRAS_API_KEY     STLV_CEREBRAS_API_KEY
GEMINI_API_KEY       STLV_GEMINI_API_KEY
ELEVENLABS_VOICE_ID  STLV_ELEVENLABS_VOICE_ID
CONVEX_URL           STLV_CONVEX_URL
CONVEX_DEPLOY_KEY    STLV_CONVEX_DEPLOY_KEY
PUBLIC_BASE_URL      STLV_PUBLIC_BASE_URL
STLV_TRIGGER_SECRET  STLV_TRIGGER_SECRET
STLV_DASHBOARD_PASSWORD STLV_DASHBOARD_PASSWORD
SERPER_API_KEY       STLV_SERPER_API_KEY
SERPAPI_KEY          STLV_SERPAPI_KEY
'

if [ "$#" -eq 0 ]; then
  echo "usage: $0 <command> [args...]" >&2
  exit 64
fi

note() { echo "[bws-env] $*" >&2; }

token="${BWS_ACCESS_TOKEN:-}"
if [ -z "$token" ] && [ -r "$HOME/.config/bws/access-token" ]; then
  token="$(cat "$HOME/.config/bws/access-token")"
fi
if [ -z "$token" ] && command -v security >/dev/null 2>&1; then
  token="$(security find-generic-password -s bws-access-token -w 2>/dev/null || true)"
fi

if ! command -v bws >/dev/null 2>&1 || ! command -v jq >/dev/null 2>&1 || [ -z "$token" ]; then
  note "bws, jq or access token not available; running with current env only"
  unset BWS_ACCESS_TOKEN
  exec "$@"
fi

# One list call; JSON stays in a shell variable, never on screen or disk.
if [ -n "${BWS_PROJECT_ID:-}" ]; then
  secrets_json="$(BWS_ACCESS_TOKEN="$token" bws secret list "$BWS_PROJECT_ID" -o json 2>/dev/null || true)"
else
  secrets_json="$(BWS_ACCESS_TOKEN="$token" bws secret list -o json 2>/dev/null || true)"
fi
unset token

if [ -z "$secrets_json" ]; then
  note "bws secret list returned nothing (bad token or no access); running with current env only"
  unset BWS_ACCESS_TOKEN
  exec "$@"
fi

loaded=() missing=()
while read -r app_var bws_key; do
  [ -z "$app_var" ] && continue
  if [ -n "${!app_var:-}" ]; then
    continue # already set: keep it
  fi
  value="$(printf '%s' "$secrets_json" | jq -r --arg k "$bws_key" 'first(.[] | select(.key == $k) | .value) // empty' 2>/dev/null || true)"
  if [ -n "$value" ]; then
    export "$app_var=$value"
    loaded+=("$app_var")
  else
    missing+=("$bws_key")
  fi
done <<<"$MAP"
unset secrets_json value

# Names only.
[ "${#loaded[@]}" -gt 0 ] && note "loaded from BWS: ${loaded[*]}"
[ "${#missing[@]}" -gt 0 ] && note "not found in BWS (and not set): ${missing[*]}"

unset BWS_ACCESS_TOKEN
exec "$@"
