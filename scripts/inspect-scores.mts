/** Prints the lowest-scoring rows of a benchmark result file. Usage: tsx scripts/inspect-scores.mts <file.json> [count] */
import { readFileSync } from "node:fs";
const file = process.argv[2]!;
const count = Number(process.argv[3] ?? 15);
const data = JSON.parse(readFileSync(file, "utf8")) as { scores?: Array<Record<string, unknown>>; rows?: Array<Record<string, unknown>> };
const scores = (data.scores ?? data.rows ?? []) as Array<Record<string, unknown>>;
const bad = scores.filter((s) => s.typeOk === false || s.amountOk === false || s.categoryOk === false || s.dateOk === false || s.recurringOk === false || s.ambiguityFalseAlarm === true || s.valid === false);
console.log(`${scores.length} scores, ${bad.length} imperfect`);
for (const s of bad.slice(0, count)) console.log(JSON.stringify(s));
