#!/usr/bin/env sh
# Custom module JSON output for Waybar / Polybar on Linux.

set -eu

JSON="$(vigill statusline --format json 2>/dev/null || true)"
if [ -z "$JSON" ]; then
  printf '{"text":"◈ offline","tooltip":"Vigill unavailable","class":"offline"}\n'
  exit 0
fi

printf '%s' "$JSON" | node -e '
  const fs = require("fs");
  const d = JSON.parse(fs.readFileSync(0, "utf8"));
  const active = Number(d.activeCapsules || 0);
  const green = Number(d.astGreen || 0);
  const drift = Number(d.astDrifted || 0);
  const dead = Number(d.deadEndsCount || 0);
  const scrub = Number(d.secretsScrubbed || 0);
  const inv = Number(d.autoInvariants || 0);
  const text = drift > 0 ? `◈ ${active} · ${drift}⚠` : `◈ ${active} · ${green}✓`;
  const cls = drift > 0 ? "warn" : "ok";
  const tip = [
    `Vigill @ ${d.repoId} (${d.branch})`,
    `Memories: ${active} active (${d.coldCapsules || 0} cold)`,
    `AST: ${green} green · ${drift} drifted`,
    `Dead ends: ${dead} · Scrubbed: ${scrub} · Invariants: ${inv}/32`,
    `Bridge: ${d.bridgeLive ? "live" : "off"} · Cloud: ${d.cloudLinked ? "linked" : "local"}`,
  ].join("\n");
  console.log(JSON.stringify({ text, tooltip: tip, class: cls }));
'
