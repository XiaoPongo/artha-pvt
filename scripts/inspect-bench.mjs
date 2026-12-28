// Summarises a raw benchmark run: token counts, latency, and sample outputs.
//   node scripts/inspect-bench.mjs benchmark-results/raw/smol-q4f16.progress.jsonl [samples]
import { readFileSync } from "node:fs";

const [file, sampleArg] = process.argv.slice(2);
const samples = Number(sampleArg ?? 6);
const rows = readFileSync(file, "utf8")
  .split("\n")
  .filter((line) => line.trim() && line.startsWith("{") && !line.includes('"type":"start"'))
  .map((line) => JSON.parse(line));
if (!rows.length) {
  console.log("no rows");
  process.exit(0);
}
const stat = (values) => {
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  const at = (p) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
  return { n: sorted.length, min: at(0), p25: at(0.25), p50: at(0.5), p75: at(0.75), p90: at(0.9), max: at(sorted.length - 1), mean: Math.round(sorted.reduce((sum, value) => sum + value, 0) / sorted.length) };
};
console.log(file);
console.log("tokens   ", JSON.stringify(stat(rows.map((row) => row.tokens))));
console.log("latencyMs", JSON.stringify(stat(rows.map((row) => row.latencyMs))));
console.log("ttftMs   ", JSON.stringify(stat(rows.map((row) => row.ttftMs))));
const tps = rows.filter((row) => row.tokens > 3 && row.ttftMs !== null).map((row) => ((row.tokens - 1) * 1000) / (row.latencyMs - row.ttftMs));
console.log("decode tok/s (rows with >3 tokens)", JSON.stringify(stat(tps)));
const json = rows.filter((row) => {
  try {
    const text = row.text.replace(/```json|```/g, "").trim();
    const start = text.indexOf("{");
    return start >= 0 && JSON.parse(text.slice(start, text.lastIndexOf("}") + 1)) && typeof row.valid !== "boolean" ? true : row.valid !== false;
  } catch {
    return false;
  }
}).length;
console.log(`parseable JSON: ${json}/${rows.length}`);
const byTokens = [0, 5, 20, 40, 60, 80, 110, 999].map((edge, index, list) => {
  const low = index === 0 ? 0 : list[index - 1] + 1;
  const group = rows.filter((row) => row.tokens >= low && row.tokens <= edge);
  return group.length ? `${low}-${edge}: ${group.length} rows, mean ${Math.round(group.reduce((sum, row) => sum + row.latencyMs, 0) / group.length)} ms` : null;
});
console.log(byTokens.filter(Boolean).join(" | "));
const short = [...rows].sort((a, b) => a.tokens - b.tokens).slice(0, samples / 2);
const long = [...rows].sort((a, b) => b.tokens - a.tokens).slice(0, samples / 2);
for (const row of [...short, ...long]) {
  console.log(`--- ${row.id} tokens=${row.tokens} ${row.latencyMs}ms\n${String(row.text).slice(0, 260)}`);
}
