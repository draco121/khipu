#!/usr/bin/env bash
# Mirror a GitHub Release tag into the Cloudflare R2 bucket `vigill-releases`
# and update `latest.txt` (zero duplicate storage; stays well inside R2 free tier).
#
# Usage:
#   ./cloud/upload-release-r2.sh v0.1.1
#   ./cloud/upload-release-r2.sh v0.1.1 --no-latest
set -euo pipefail

TAG="${1:-}"
SET_LATEST=1
if [ "${2:-}" = "--no-latest" ]; then
  SET_LATEST=0
fi

if [ -z "$TAG" ]; then
  echo "Usage: $0 <tag> [--no-latest]" >&2
  exit 1
fi

BUCKET="${VIGILL_R2_BUCKET:-vigill-releases}"
export PATH="$HOME/.local/share/node/bin:$PATH"

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "==> Downloading release ${TAG} assets via gh..."
gh release download "$TAG" -D "$TMP"

echo "==> Uploading assets to R2 bucket ${BUCKET}/${TAG}/..."
for file in "$TMP"/*; do
  name="$(basename "$file")"
  case "$name" in
    *.tar.gz) ct="application/gzip" ;;
    *.zip)    ct="application/zip" ;;
    *)        ct="text/plain; charset=utf-8" ;;
  esac
  echo "  -> ${TAG}/${name} (${ct})"
  wrangler r2 object put "${BUCKET}/${TAG}/${name}" --file "$file" --content-type "$ct" --remote
done

if [ "$SET_LATEST" = "1" ]; then
  printf '%s\n' "$TAG" > "$TMP/latest.txt"
  echo "==> Updating ${BUCKET}/latest.txt -> ${TAG}"
  wrangler r2 object put "${BUCKET}/latest.txt" --file "$TMP/latest.txt" --content-type "text/plain; charset=utf-8" --remote
fi

echo "==> Done. Verify at: https://vigill.dev/releases/latest"
