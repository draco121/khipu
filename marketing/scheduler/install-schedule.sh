#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
NODE_BIN="${NODE_BIN:-$(command -v node || echo /home/rajeevchourey/.local/share/node/bin/node)}"
UNIT_DIR="${HOME}/.config/systemd/user"
LOG_DIR="${HOME}/.vigill/logs"
LOG_FILE="${LOG_DIR}/campaign-scheduler.log"
ON_CALENDAR="${CAMPAIGN_ON_CALENDAR:-*-*-* 09:00:00}"

if [[ ! -x "${NODE_BIN}" ]]; then
  echo "Error: node binary not found at ${NODE_BIN}" >&2
  exit 1
fi

mkdir -p "${UNIT_DIR}" "${LOG_DIR}"
touch "${LOG_FILE}"

cat > "${UNIT_DIR}/vigill-campaign-daily.service" <<EOF
[Unit]
Description=Vigill launch-30d Daily Multi-Channel Campaign Runner
After=network-online.target vigill-canvas.service
Wants=network-online.target

[Service]
Type=oneshot
WorkingDirectory=${REPO_ROOT}
Environment=PATH=/home/rajeevchourey/.local/share/node/bin:/home/rajeevchourey/.local/bin:/usr/local/bin:/usr/bin:/bin
EnvironmentFile=-%h/.vigill/canvas.env
EnvironmentFile=-%h/.vigill/elevenlabs.env
ExecStart=${NODE_BIN} ${SCRIPT_DIR}/run-daily.mjs
StandardOutput=append:${LOG_FILE}
StandardError=append:${LOG_FILE}

[Install]
WantedBy=default.target
EOF

cat > "${UNIT_DIR}/vigill-campaign-daily.timer" <<EOF
[Unit]
Description=Daily Schedule for Vigill launch-30d Multi-Channel Campaign

[Timer]
OnCalendar=${ON_CALENDAR}
Persistent=true
RandomizedDelaySec=60
Unit=vigill-campaign-daily.service

[Install]
WantedBy=timers.target
EOF

systemctl --user daemon-reload
systemctl --user enable --now vigill-campaign-daily.timer

echo "Installed and enabled vigill-campaign-daily.timer (${ON_CALENDAR})."
echo "Log file: ${LOG_FILE}"
systemctl --user status vigill-campaign-daily.timer --no-pager || true
