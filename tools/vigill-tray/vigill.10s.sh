#!/usr/bin/env sh
# SwiftBar / xbar / Argos menu bar plugin for Vigill.
# Refresh interval: 10s (derived from filename).

set -eu

JSON="$(vigill statusline --format json 2>/dev/null || true)"
if [ -z "$JSON" ]; then
  echo "◈ offline | color=#7f8288"
  echo "---"
  echo "Vigill CLI not found or failed to read ledger"
  exit 0
fi

eval "$(printf '%s' "$JSON" | node -e '
  const fs = require("fs");
  const d = JSON.parse(fs.readFileSync(0, "utf8"));
  const q = (s) => JSON.stringify(String(s ?? ""));
  console.log(`ACTIVE=${Number(d.activeCapsules || 0)}`);
  console.log(`COLD=${Number(d.coldCapsules || 0)}`);
  console.log(`GREEN=${Number(d.astGreen || 0)}`);
  console.log(`DRIFT=${Number(d.astDrifted || 0)}`);
  console.log(`DEAD=${Number(d.deadEndsCount || 0)}`);
  console.log(`SCRUB=${Number(d.secretsScrubbed || 0)}`);
  console.log(`INV=${Number(d.autoInvariants || 0)}`);
  console.log(`CLOUD=${d.cloudLinked ? "linked" : "local"}`);
  console.log(`BRIDGE=${d.bridgeLive ? "live" : "off"}`);
  console.log(`OBJ=${q(d.workstreamObjective || "")}`);
')"

if [ "$DRIFT" -gt 0 ]; then
  echo "◈ $ACTIVE · ${DRIFT}⚠ | color=#e5511e"
else
  echo "◈ $ACTIVE · ${GREEN}✓"
fi

echo "---"
echo "Memories: $ACTIVE active ($COLD cold) | font=JetBrainsMono-Regular size=12"
echo "AST anchors: $GREEN green · $DRIFT drifted | font=JetBrainsMono-Regular size=12"
echo "Dead ends guarded: $DEAD | font=JetBrainsMono-Regular size=12"
echo "Secrets scrubbed: $SCRUB | font=JetBrainsMono-Regular size=12"
echo "Auto-invariants: $INV / 32 | font=JetBrainsMono-Regular size=12"
echo "Bridge: $BRIDGE · Cloud: $CLOUD | font=JetBrainsMono-Regular size=12"

if [ -n "$OBJ" ]; then
  echo "---"
  echo "Workstream: $OBJ"
fi

echo "---"
echo "Open Local Console | bash=vigill param1=ui terminal=true"
echo "Sync Workspace Now | bash=vigill param1=sync terminal=false refresh=true"
echo "Run Local Dream | bash=vigill param1=dream param2=run param3=--mode param4=local param5=--force terminal=true"
