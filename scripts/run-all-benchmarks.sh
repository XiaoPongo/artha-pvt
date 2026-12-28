#!/usr/bin/env bash
# Sequential real-inference benchmarks with the production prompt. Every model
# answers the same every-second dataset row so results pair up row by row.
#
# The WebAssembly heap never shrinks, so a long run is split into fresh
# processes ("chunks") that resume from the per-row progress file. A chunk that
# adds rows is progress even when it is killed. When the kernel kills a chunk
# before it finishes a single row, the rest of that model is measured one row
# per process ("cold"): identical prompt, settings and decoding, with the rows
# flagged in the results so their latency is reported apart from warm rows.
set -u
cd "$(dirname "$0")/.."
mkdir -p benchmark-results/raw
CHUNK=12

rows_done() {
  local file="benchmark-results/raw/$1-q4f16.progress.jsonl"
  if [ -f "$file" ]; then
    wc -l < "$file"
  else
    echo 0
  fi
}

run_chunks() {
  local key="$1"
  shift
  local log="benchmark-results/raw/run-$key.log"
  local before after status stale=0 cold=""
  : > "$log"
  while true; do
    before=$(rows_done "$key")
    echo "[$(date -u +%FT%TZ)] chunk start at $before rows ${cold:+(one row per process)}" >> "$log"
    node --expose-gc --import tsx scripts/run-benchmark.mts "$@" --chunk="$CHUNK" $cold >> "$log" 2>&1
    status=$?
    echo "[$(date -u +%FT%TZ)] exit=$status" >> "$log"
    # Only the run that scored every row exits with 0.
    if [ "$status" -eq 0 ]; then
      echo "[$(date -u +%FT%TZ)] $key complete" >> "$log"
      return 0
    fi
    after=$(rows_done "$key")
    if [ "$after" -gt "$before" ]; then
      stale=0
    else
      stale=$((stale + 1))
    fi
    if [ "$status" -eq 137 ] && [ "$after" -eq "$before" ] && [ -z "$cold" ]; then
      echo "[$(date -u +%FT%TZ)] killed before finishing a row; continuing one row per process" >> "$log"
      cold="--cold=true"
      stale=0
      continue
    fi
    if [ "$stale" -ge 3 ]; then
      echo "[$(date -u +%FT%TZ)] gave up: no progress in three chunks" >> "$log"
      return 1
    fi
  done
}

rm -f benchmark-results/raw/run-ALLDONE.txt benchmark-results/raw/run-FAILED.txt
# Smallest memory need first. The rules baseline needs no model.
if run_chunks rules --rules --stride=2 \
  && run_chunks smol --model=smol --stride=2 --resume \
  && run_chunks gemma --model=gemma --stride=2 --resume \
  && run_chunks qwen --model=qwen --stride=2 --resume; then
  echo "[$(date -u +%FT%TZ)] all done" > benchmark-results/raw/run-ALLDONE.txt
else
  echo "[$(date -u +%FT%TZ)] a run stopped making progress; see run-*.log" > benchmark-results/raw/run-FAILED.txt
fi
