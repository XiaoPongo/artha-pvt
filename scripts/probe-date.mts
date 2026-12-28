import { parseDatePhrase, resolveDateExpr } from "../src/lib/transactions/interpreter/resolve";
for (const p of ["on 12/03", "12/03", "the 5th", "on the 1st"]) {
  const e = parseDatePhrase(p);
  console.log(p, JSON.stringify(e), e ? resolveDateExpr(e, "2026-03-18") : null);
}
