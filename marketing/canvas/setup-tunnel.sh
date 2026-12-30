#!/usr/bin/env bash
set -euo pipefail

# Provision named Cloudflare Tunnel (`vigill-canvas`) -> canvas.vigill.dev
# Prerequisites:
#   1. Run `cloudflared tunnel login` (writes ~/.cloudflared/cert.pem)
#   2. Optional for automated Access policy setup: export CF_API_TOKEN with
#      Account:Cloudflare Tunnel:Edit, Zone:DNS:Edit, and Account:Access:Edit.

CLOUDFLARED_BIN="${CLOUDFLARED_BIN:-$(command -v cloudflared || echo /home/rajeevchourey/.local/bin/cloudflared)}"
CF_DIR="${HOME}/.cloudflared"
TUNNEL_NAME="${TUNNEL_NAME:-vigill-canvas}"
HOSTNAME="${CANVAS_HOSTNAME:-canvas.vigill.dev}"
ORIGIN_URL="${CANVAS_ORIGIN_URL:-http://127.0.0.1:7440}"
UNIT_DIR="${HOME}/.config/systemd/user"
CANVAS_ENV="${HOME}/.vigill/canvas.env"

if [[ ! -x "${CLOUDFLARED_BIN}" ]]; then
  echo "Error: cloudflared not found at ${CLOUDFLARED_BIN}" >&2
  exit 1
fi

if [[ ! -f "${CF_DIR}/cert.pem" ]]; then
  echo "Cloudflare origin certificate missing at ${CF_DIR}/cert.pem." >&2
  echo "Complete Cloudflare login first via: ${CLOUDFLARED_BIN} tunnel login" >&2
  exit 2
fi

mkdir -p "${CF_DIR}" "${UNIT_DIR}"

TUNNEL_ID="$("${CLOUDFLARED_BIN}" tunnel list --output json | node -e "
  const fs = require('fs');
  const rows = JSON.parse(fs.readFileSync(0, 'utf8'));
  const active = r => !r.deleted_at || r.deleted_at.startsWith('0001-01-01');
  const found = Array.isArray(rows) ? rows.find(r => r.name === '${TUNNEL_NAME}' && active(r)) : null;
  if (found) process.stdout.write(found.id);
")"

if [[ -z "${TUNNEL_ID}" ]]; then
  echo "Creating named tunnel '${TUNNEL_NAME}'..."
  "${CLOUDFLARED_BIN}" tunnel create "${TUNNEL_NAME}"
  TUNNEL_ID="$("${CLOUDFLARED_BIN}" tunnel list --output json | node -e "
    const fs = require('fs');
    const rows = JSON.parse(fs.readFileSync(0, 'utf8'));
    const active = r => !r.deleted_at || r.deleted_at.startsWith('0001-01-01');
    const found = Array.isArray(rows) ? rows.find(r => r.name === '${TUNNEL_NAME}' && active(r)) : null;
    if (found) process.stdout.write(found.id);
  ")"
fi

if [[ -z "${TUNNEL_ID}" ]]; then
  echo "Failed to resolve tunnel ID for ${TUNNEL_NAME}" >&2
  exit 1
fi

CREDS_FILE="${CF_DIR}/${TUNNEL_ID}.json"
CONFIG_FILE="${CF_DIR}/${TUNNEL_NAME}.yml"

cat > "${CONFIG_FILE}" <<EOF
tunnel: ${TUNNEL_ID}
credentials-file: ${CREDS_FILE}

ingress:
  - hostname: ${HOSTNAME}
    service: ${ORIGIN_URL}
  - service: http_status:404
EOF
chmod 600 "${CONFIG_FILE}"

echo "Routing DNS ${HOSTNAME} -> tunnel ${TUNNEL_ID}..."
"${CLOUDFLARED_BIN}" tunnel --config "${CONFIG_FILE}" route dns --overwrite-dns "${TUNNEL_NAME}" "${HOSTNAME}"

cat > "${UNIT_DIR}/vigill-canvas-tunnel.service" <<EOF
[Unit]
Description=Vigill Live Observation Canvas Cloudflare Tunnel
After=network-online.target vigill-canvas.service
Wants=network-online.target

[Service]
Type=simple
ExecStart=${CLOUDFLARED_BIN} tunnel --config ${CONFIG_FILE} run ${TUNNEL_ID}
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
EOF

systemctl --user daemon-reload
systemctl --user enable --now vigill-canvas-tunnel.service

if [[ -f "${CANVAS_ENV}" ]]; then
  # Notify local canvas server of live tunnel URL
  set -a
  # shellcheck disable=SC1090
  source "${CANVAS_ENV}"
  set +a
  if [[ -n "${CANVAS_AUTH_SECRET:-}" ]]; then
    curl -fsS -X POST "http://127.0.0.1:7440/api/internal/upsert" \
      -H "Authorization: Bearer ${CANVAS_AUTH_SECRET}" \
      -H "Content-Type: application/json" \
      -d "{\"tunnelUrl\":\"https://${HOSTNAME}\",\"tunnelStatus\":\"connected\",\"message\":\"Named Cloudflare tunnel ${TUNNEL_NAME} active at https://${HOSTNAME}\"}" >/dev/null || true
  fi
fi

echo "Tunnel ${TUNNEL_NAME} (${TUNNEL_ID}) configured for https://${HOSTNAME}."
echo "Ensure Cloudflare Zero Trust Access protects https://${HOSTNAME} (allowlist rajeevchourey786@gmail.com / @vigill.dev) and set CF_ACCESS_TEAM_DOMAIN + CF_ACCESS_AUD in ${CANVAS_ENV}."
