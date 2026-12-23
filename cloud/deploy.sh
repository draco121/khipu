#!/usr/bin/env bash
# One-command deploy to Vigill Cloud on Cloudflare Workers + D1.
# Run after `wrangler login`.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

if [ -f "../install.sh" ]; then
  cp ../install.sh public/install.sh
fi
if [ -f "../install.ps1" ]; then
  cp ../install.ps1 public/install.ps1
fi

echo "==> Checking Cloudflare Worker syntax..."
node --check worker/index.js

echo "==> Building production Vite frontend..."
npm install --no-package-lock --no-audit --no-fund
npm run build

echo "==> Applying D1 SQLite schema..."
wrangler d1 execute khipu-cloud-db --remote --file=./schema.sql --yes

echo "==> Deploying Worker + Static Assets to Cloudflare..."
wrangler deploy

echo "==> Verifying live health endpoint..."
curl -fsS "https://vigill.dev/api/health" && echo ""
