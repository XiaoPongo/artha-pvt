#!/usr/bin/env bash
# The model cache was wiped by a sandbox recycle and Hugging Face began
# returning 429 to this network. This loop retries the benchmark chain every
# few minutes; every attempt resumes from the per-row progress files, so any
# successful attempt continues where the last left off.
set -u
cd "$(dirname "$0")/.."
for attempt in $(seq 1 12); do
  echo "[$(date -u +%FT%TZ)] attempt $attempt" >> benchmark-results/raw/retry.log
  bash scripts/run-all-benchmarks.sh
  if [ -f benchmark-results/raw/run-ALLDONE.txt ]; then
    echo "[$(date -u +%FT%TZ)] complete" >> benchmark-results/raw/retry.log
    exit 0
  fi
  sleep 300
done
echo "[$(date -u +%FT%TZ)] gave up after 12 attempts" >> benchmark-results/raw/retry.log
