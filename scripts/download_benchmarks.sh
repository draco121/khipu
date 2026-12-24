#!/usr/bin/env bash
# Idempotently download public AI memory benchmark datasets into .bench_cache/
# Benchmarks: LongMemEval (S + Oracle), LoCoMo-10, PersonaMem-v1 (32k), MemoryAgentBench (4 splits)
set -euo pipefail

CACHE_DIR="${1:-.bench_cache}"
mkdir -p "$CACHE_DIR"

fetch_if_missing() {
  local url="$1"
  local dest="$2"
  if [ -s "$dest" ]; then
    echo "[cached] $dest ($(wc -c < "$dest") bytes)"
    return 0
  fi
  echo "[fetch]  $dest <- $url"
  curl -fsSL --retry 3 --retry-delay 2 -o "${dest}.tmp" "$url"
  mv -f "${dest}.tmp" "$dest"
  echo "[saved]  $dest ($(wc -c < "$dest") bytes)"
}

# 1. LongMemEval (cleaned S + Oracle)
fetch_if_missing \
  "https://huggingface.co/datasets/xiaowu0162/longmemeval-cleaned/resolve/main/longmemeval_s_cleaned.json" \
  "$CACHE_DIR/longmemeval_s_cleaned.json"
fetch_if_missing \
  "https://huggingface.co/datasets/xiaowu0162/longmemeval-cleaned/resolve/main/longmemeval_oracle.json" \
  "$CACHE_DIR/longmemeval_oracle.json"

# 2. LoCoMo-10
fetch_if_missing \
  "https://raw.githubusercontent.com/snap-research/locomo/main/data/locomo10.json" \
  "$CACHE_DIR/locomo10.json"

# 3. PersonaMem-v1 (32k)
fetch_if_missing \
  "https://huggingface.co/datasets/bowen-upenn/PersonaMem-v1/resolve/main/questions_32k.csv" \
  "$CACHE_DIR/personamem_questions_32k.csv"
fetch_if_missing \
  "https://huggingface.co/datasets/bowen-upenn/PersonaMem-v1/resolve/main/shared_contexts_32k.jsonl" \
  "$CACHE_DIR/personamem_contexts_32k.jsonl"

# 4. MemoryAgentBench (all 4 official splits via HuggingFace Datasets Server API)
MAB_OUT="$CACHE_DIR/memory_agent_bench.json"
if [ -s "$MAB_OUT" ]; then
  echo "[cached] $MAB_OUT ($(wc -c < "$MAB_OUT") bytes)"
else
  echo "[fetch]  $MAB_OUT (4 splits via HF Datasets Server API)"
  python3 - "$MAB_OUT" <<'PY'
import json, sys, time, requests

out_path = sys.argv[1]
splits = [
    "Accurate_Retrieval",
    "Conflict_Resolution",
    "Long_Range_Understanding",
    "Test_Time_Learning",
]
base = "https://datasets-server.huggingface.co/rows"
dataset = {}

for split in splits:
    rows = []
    offset = 0
    total = None
    while True:
        params = {
            "dataset": "ai-hyz/MemoryAgentBench",
            "config": "default",
            "split": split,
            "offset": offset,
            "length": 100,
        }
        last_err = None
        for attempt in range(4):
            try:
                r = requests.get(base, params=params, timeout=60)
                if r.status_code == 429:
                    time.sleep(2 ** (attempt + 1))
                    continue
                r.raise_for_status()
                payload = r.json()
                break
            except Exception as e:
                last_err = e
                time.sleep(1.5 * (attempt + 1))
        else:
            raise RuntimeError(f"Failed fetching {split} offset={offset}: {last_err}")

        batch = payload.get("rows", [])
        if total is None:
            total = payload.get("num_rows_total", 0)
        if not batch:
            break
        for item in batch:
            rows.append(item["row"])
        offset += len(batch)
        if offset >= total:
            break
    dataset[split] = rows
    print(f"  split {split}: {len(rows)} rows (total={total})")

tmp = out_path + ".tmp"
with open(tmp, "w", encoding="utf-8") as f:
    json.dump(dataset, f)
import os
os.replace(tmp, out_path)
print(f"[saved]  {out_path} ({os.path.getsize(out_path)} bytes)")
PY
fi

echo "==> All public benchmark datasets ready in $CACHE_DIR"
