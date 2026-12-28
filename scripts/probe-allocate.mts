/**
 * Probe for the exact-rational allocate(): verify hand-derived expectations,
 * compare against the previous 10^15-grid implementation to document the
 * material difference, and check performance for pathological weight spreads.
 */
import { allocate } from "../src/lib/finance/money";

// --- Old grid implementation (for comparison only) ---
function allocateGrid(total: number, weights: number[]): number[] {
  if (!Number.isSafeInteger(total)) throw new RangeError("overflow");
  const clean = weights.map((w) => (Number.isFinite(w) && w > 0 ? w : 0));
  const positives = clean.filter((w) => w > 0);
  if (positives.length === 0 || total === 0) return clean.map(() => 0);
  const sign = total < 0 ? -1n : 1n;
  const absTotal = BigInt(Math.abs(total));
  const maxWeight = positives.reduce((a, b) => Math.max(a, b), 0);
  const SCALE = 10n ** 15n;
  const scaled = clean.map((w) => (w > 0 ? BigInt(Math.round((w / maxWeight) * Number(SCALE))) : 0n));
  const weightSum = scaled.reduce((a, b) => a + b, 0n);
  if (weightSum === 0n) return clean.map(() => 0);
  const floors = scaled.map((n) => (absTotal * n) / weightSum);
  let remainder = Number(absTotal - floors.reduce((a, b) => a + b, 0n));
  const fracs = scaled
    .map((n, i) => ({ i, frac: (absTotal * n) % weightSum }))
    .sort((a, b) => (a.frac > b.frac ? -1 : a.frac < b.frac ? 1 : a.i - b.i));
  for (const { i } of fracs) {
    if (remainder <= 0) break;
    floors[i]! += 1n;
    remainder -= 1;
  }
  return floors.map((f) => Number(sign * f));
}

let failures = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}: ${JSON.stringify(actual)}${ok ? "" : ` (expected ${JSON.stringify(expected)})`}`);
}
function sum(parts: number[]): number {
  return parts.reduce((a, b) => a + b, 0);
}

const MAX = Number.MAX_SAFE_INTEGER;
const TOTAL_9E15 = 9_000_000_000_000_000;

// Existing pinned expectations must be unchanged.
check("10000 by [1,1,1]", allocate(10000, [1, 1, 1]), [3334, 3333, 3333]);
check("999 by [1,2,7]", allocate(999, [1, 2, 7]), [100, 200, 699]);
check("101 by [97,2,1]", allocate(101, [97, 2, 1]), [98, 2, 1]);
check("100 by [0.1,0.2,0.7] (parts)", allocate(100, [0.1, 0.2, 0.7]).join(","), [10, 20, 70].join(","));
check("2 by [1,1,1] tie -> index order", allocate(2, [1, 1, 1]), [1, 1, 0]);
check("MAX by [2,1]", allocate(MAX, [2, 1]), [6004799503160661, 3002399751580330]);
check("MAX by [1,1,1]", allocate(MAX, [1, 1, 1]), [3002399751580331, 3002399751580330, 3002399751580330]);

// The cases the old grid got materially wrong (weights are plain integers,
// i.e. the real split-transaction path).
check("9e15 by [8999999999999998,1,1]", allocate(TOTAL_9E15, [8999999999999998, 1, 1]), [8999999999999998, 1, 1]);
check("  (old grid)", allocateGrid(TOTAL_9E15, [8999999999999998, 1, 1]), [TOTAL_9E15, 0, 0]);
check("9e15 by [1e15,1,1,1,1]", allocate(TOTAL_9E15, [1e15, 1, 1, 1, 1]), [8999999999999964, 9, 9, 9, 9]);
check("  (old grid, ratio 1e-15 survives the grid)", allocateGrid(TOTAL_9E15, [1e15, 1, 1, 1, 1]), [8999999999999964, 9, 9, 9, 9]);
check("9e15 by [1e15,0.1]", allocate(TOTAL_9E15, [1e15, 0.1]), [8999999999999999, 1]);
check("  (old grid)", allocateGrid(TOTAL_9E15, [1e15, 0.1]), [TOTAL_9E15, 0]);

// Very small positive weights: share below one unit rounds to 0 (correct
// rounding, not weight zeroing); sum stays exact.
check("10 by [1,1e-300]", allocate(10, [1, 1e-300]), [10, 0]);
check("2 by [1, 5e-324] subnormal", allocate(2, [1, 5e-324]), [2, 0]);
check("1e6 by [1e6,1,1,1,1]", allocate(1_000_000, [1e6, 1, 1, 1, 1]), [999996, 1, 1, 1, 1]);

// Negative and zero totals.
check("-100 by [1,1,1]", allocate(-100, [1, 1, 1]), [-34, -33, -33]);
check("-9e15 by [1e15,1,1,1,1] (sum)", sum(allocate(-TOTAL_9E15, [1e15, 1, 1, 1, 1])), -TOTAL_9E15);
check("-9e15 smalls", allocate(-TOTAL_9E15, [1e15, 1, 1, 1, 1]).slice(1), [-9, -9, -9, -9]);
check("0 by [1,2]", allocate(0, [1, 2]), [0, 0]);

// Non-positive / non-finite weights stay treated as zero.
check("100 by [0,-5,50,NaN]", allocate(100, [0, -5, 50, Number.NaN]), [0, 0, 100, 0]);

// 1e12 by [1e15,1,1e-9] must still sum exactly (existing hardening test case).
check("1e12 by [1e15,1,1e-9] (sum)", sum(allocate(1_000_000_000_000, [1e15, 1, 1e-9])), 1_000_000_000_000);

// Overflow guard still refuses unsafe totals.
try {
  allocate(2 ** 53, [1, 1]);
  console.log("FAIL unsafe total did not throw");
  failures++;
} catch (e) {
  console.log("ok   unsafe total throws RangeError:", (e as Error).constructor.name);
}

// Deterministic exact-sum property sweep (fixed LCG, no flakiness).
let seed = 123456789;
const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296);
let sweepFails = 0;
let sweepCases = 0;
for (let i = 0; i < 5000; i++) {
  const n = 1 + Math.floor(rand() * 6);
  const magnitude = 10 ** Math.floor(rand() * 16);
  const weights = Array.from({ length: n }, () => (rand() < 0.15 ? 0 : Math.max(5e-324, rand() * magnitude)));
  // With no positive weight at all, every part is 0 by documented design
  // (existing behaviour, asserted separately below); the exact-sum invariant
  // applies once at least one weight is positive.
  if (!weights.some((w) => w > 0)) continue;
  sweepCases++;
  const total = Math.floor(rand() * 2 * magnitude) * (rand() < 0.25 ? -1 : 1);
  if (!Number.isSafeInteger(total)) continue;
  try {
    const parts = allocate(total, weights);
    if (sum(parts) !== total || parts.some((p) => !Number.isSafeInteger(p))) {
      sweepFails++;
      console.log("FAIL sweep", { total, weights, parts });
    }
  } catch (err) {
    // Only the unsafe-total guard may throw; total is safe here.
    sweepFails++;
    console.log("FAIL sweep threw", err, { total, weights });
  }
}
console.log(`${sweepFails === 0 ? "ok  " : "FAIL"} exact-sum sweep over ${sweepCases} random cases (${sweepFails} failures)`);

// All-zero weights: documented passthrough (total cannot be placed anywhere).
check("83 by [0,0] stays all-zero (documented)", allocate(83, [0, 0]), [0, 0]);

// Performance: pathological exponent spread must stay fast.
const t0 = performance.now();
for (let i = 0; i < 1000; i++) allocate(TOTAL_9E15, [1e300, 1e-300, 5e-324, 123.456]);
const ms = performance.now() - t0;
console.log(`${ms < 1000 ? "ok  " : "WARN"} pathological spread x1000 in ${ms.toFixed(1)}ms`);

console.log(failures === 0 && sweepFails === 0 ? "\nALL PROBES PASSED" : `\n${failures + sweepFails} PROBE FAILURES`);
