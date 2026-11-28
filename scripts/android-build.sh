#!/usr/bin/env bash
set -euo pipefail

APP_DIR="$(pwd)"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROFILE="${1:-production}"
SUBMIT="${2:-}"

export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}"

# Credenciais do posthog-cli (upload de source maps/dSYM). O `eas build --local`
# copia só o que está no git, então o .env.posthog precisa ir pelo ambiente.
if [[ -f "$ROOT/.env.posthog" ]]; then
  set -a
  source "$ROOT/.env.posthog"
  set +a
fi

eas build -p android --profile "$PROFILE" --local

if [[ "$SUBMIT" == "--submit" ]]; then
  bash "$ROOT/scripts/android-submit.sh" "$APP_DIR"
fi
