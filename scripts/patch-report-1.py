p='src/lib/reporting/engine.ts'
s=open(p).read()
a='''  const recentTotal = sum([0]) + [...leaves].filter((r) => r.flow === "expense" && r.tx.date >= recentStart && r.tx.date <= recentEnd && r.subcategoryId && DISCRETIONARY_SUBCATEGORIES.has(r.subcategoryId)).reduce((a, r) => a + r.amountMinor, 0);
  void recentTotal;
  const recentMonthlyMinor'''
b='''  const recentMonthlyMinor'''
assert a in s; s=s.replace(a,b)
a='''  const index = new Map(buckets.map((b, i) => [b.key, i]));
  const out: TrendBucket[] = buckets.map((b) => ({ ...b, incomeMinor: 0, expenseMinor: 0, refundsMinor: 0 }));
  for (const row of leaves) {
    if (row.tx.date < period.start || row.tx.date > period.end) continue;
    const bucketKey = days <= 45 ? row.tx.date : days <= 183 ? buckets.find((b) => row.tx.date >= b.start && row.tx.date <= b.end)?.key : monthKeyOf(row.tx.date);
    const i = bucketKey ? index.get(bucketKey) : undefined;
    if (i === undefined) continue;'''
b='''  const index = new Map(buckets.map((b, i) => [b.key, i]));
  // For weekly buckets every day is mapped to its bucket up front.
  const dayIndex = new Map<string, number>();
  if (days > 45 && days <= 183) {
    buckets.forEach((b, i) => {
      for (let date = b.start; date <= b.end; date = addDays(date, 1)) dayIndex.set(date, i);
    });
  }
  const out: TrendBucket[] = buckets.map((b) => ({ ...b, incomeMinor: 0, expenseMinor: 0, refundsMinor: 0 }));
  for (const row of leaves) {
    if (row.tx.date < period.start || row.tx.date > period.end) continue;
    const i = days <= 45 ? index.get(row.tx.date) : days <= 183 ? dayIndex.get(row.tx.date) : index.get(monthKeyOf(row.tx.date));
    if (i === undefined) continue;'''
assert a in s; s=s.replace(a,b)
open(p,'w').write(s)
print("ok")
