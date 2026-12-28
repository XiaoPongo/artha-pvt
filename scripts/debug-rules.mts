/** Prints the dataset rows the deterministic parser gets wrong. Development aid for the Model Lab. */
import { BENCHMARK_ACCOUNTS, BENCHMARK_ROWS, BENCHMARK_TODAY } from "../src/lib/ai/benchmark/dataset";
import { scoreRow } from "../src/lib/ai/benchmark/scoring";
import { parseWithRules } from "../src/lib/transactions/interpreter/rules";
import { majorToMinor } from "../src/lib/finance/money";

const filter = process.argv[2] ?? "amount";
let shown = 0;
for (const row of BENCHMARK_ROWS) {
  const extraction = parseWithRules(row.input, { today: BENCHMARK_TODAY, accounts: BENCHMARK_ACCOUNTS.map((name) => ({ name, type: "savings" as const })) });
  const score = scoreRow(row, extraction, true);
  const wrong =
    filter === "amount"
      ? score.amountOk === false
      : filter === "false"
        ? score.ambiguityFalseAlarm
        : filter === "type"
          ? score.typeOk === false
          : filter === "category"
            ? score.categoryOk === false
            : filter === "date"
              ? score.dateOk === false
              : filter === "ambiguous"
                ? score.ambiguityOk === false
                : filter === "recurring"
                  ? score.recurringOk === false
                  : filter === "all"
                    ? score.valid === false || score.typeOk === false || score.amountOk === false || score.categoryOk === false || score.dateOk === false || score.recurringOk === false || score.ambiguityOk === false || score.ambiguityFalseAlarm
                    : false;
  if (!wrong) continue;
  if (shown++ > 60) break;
  const e = row.expected;
  console.log(
    `${row.id} | ${row.input}\n   got: type=${extraction.type} amount=${extraction.amountMinor} cat=${extraction.categoryId}/${extraction.subcategoryId} date=${JSON.stringify(extraction.dateExpr)} amb=${extraction.ambiguous}(${extraction.ambiguity}) pay=${extraction.paymentHint} merch=${extraction.merchant} desc="${extraction.description}"\n   exp: type=${e.type} amount=${e.amount === null ? null : majorToMinor(e.amount)} cat=${e.category}/${e.subcategory} date=${e.date} pay=${e.payment} merch=${e.merchant} amb=${e.ambiguous}`
  );
}
console.log(`shown ${shown}`);
