import { parseWithRules } from "../src/lib/transactions/interpreter/rules";
import { BENCHMARK_ACCOUNTS, BENCHMARK_TODAY } from "../src/lib/ai/benchmark/dataset";
const ctx = { today: BENCHMARK_TODAY, accounts: BENCHMARK_ACCOUNTS.map((name) => ({ name, type: "savings" as const })) };
for (const text of ["2000 for rent and food.", "Spotify 119 per month.", "rent and food 2000", "paid 2000 for rent and food"]) {
  const e = parseWithRules(text, ctx);
  console.log(text, "=>", e.type, e.categoryId, e.ambiguous, e.ambiguity, e.question);
}
