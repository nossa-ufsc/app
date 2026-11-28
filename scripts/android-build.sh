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

# O cache do Metro fica no TMPDIR e sobrevive entre builds; ele guarda o caminho da pasta do
# build anterior (já apagada) para os componentes DOM, e o bundle seguinte não acha o arquivo.
rm -rf "${TMPDIR:-/tmp}"/metro-cache "${TMPDIR:-/tmp}"/metro-file-map-*

eas build -p android --profile "$PROFILE" --local

if [[ "$SUBMIT" == "--submit" ]]; then
  bash "$ROOT/scripts/android-submit.sh" "$APP_DIR"
fi
