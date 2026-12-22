#!/usr/bin/env bash
# One-command deploy to Khipu Cloud on Google Cloud Run (Antigravity Free Starter Tier).
# Run from your local machine after `gcloud auth login` with your personal Google Account.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ID="${KHIPU_GCP_PROJECT:-marklar-aegis-ztpdm}"
REGION="${KHIPU_GCP_REGION:-asia-east1}"
SERVICE="${KHIPU_CLOUD_RUN_SERVICE:-khipu-cloud}"

cd "$SCRIPT_DIR"

if [ -f "../install.sh" ]; then
  cp ../install.sh public/install.sh
fi

echo "==> Checking Express server syntax..."
node --check server.js

echo "==> Building production Vite frontend..."
npm install --no-audit --no-fund
npm run build

BILLING_ARGS=()
if [ -n "${CLOUDSDK_AUTH_ACCESS_TOKEN:-}${CLOUDSDK_AUTH_ACCESS_TOKEN_FILE:-}" ]; then
  BILLING_ARGS=(--billing-project="${PROJECT_ID}")
fi

echo "==> Deploying ${SERVICE} to Cloud Run (${PROJECT_ID} / ${REGION}, Starter Tier flags)..."
CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud alpha run deploy "${SERVICE}" \
  --project="${PROJECT_ID}" \
  "${BILLING_ARGS[@]}" \
  --source . \
  --no-build \
  --base-image=nodejs22 \
  --run-upload \
  --region="${REGION}" \
  --allow-unauthenticated \
  --max=1 \
  --no-cpu-boost \
  --labels=managed-by=antigravity \
  --quiet

echo "==> Verifying live health endpoint..."
SERVICE_URL="$(gcloud run services describe "${SERVICE}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --format='value(status.url)' \
  --quiet)"
echo "Live URL: ${SERVICE_URL}"
curl -fsS "${SERVICE_URL}/api/health" && echo ""
