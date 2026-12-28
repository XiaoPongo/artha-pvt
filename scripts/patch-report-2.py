p='src/lib/reporting/engine.ts'
s=open(p).read()
a='''      return { kind, label: `FY ${fy.fyLabel}`, ...span, previous: { ...before, label: `FY ${Number(fy.fyLabel.split("–")[0]) - 1}–${Number(fy.fyLabel.split("–")[1]) - 1}` } };'''
b='''      return { kind, label: fy.label, ...span, previous: { ...before, label: `FY ${Number(fy.fyLabel.split("–")[0]) - 1}–${String(Number(fy.fyLabel.split("–")[1]) - 1).slice(2)}` } };'''
assert a in s; s=s.replace(a,b)
a='''      for (const child of children) {
        const isCost = tx.type === "loan_repayment" && !!child.categoryId && categoryById(child.categoryId)?.kind === "expense";
        out.push({ tx: child, flow: isCost ? "expense" : flowClassOf(tx.type), amountMinor: child.amountMinor, categoryId: child.categoryId, subcategoryId: child.subcategoryId, splitParentId: tx.id });
      }'''
b='''      for (const child of children) {
        const isCost = tx.type === "loan_repayment" && !!child.categoryId && categoryById(child.categoryId)?.kind === "expense";
        // Parts inherit the parent's merchant so a split bill still ranks under its store.
        const tx = child.tx.merchant ? child : { ...child, tx: { ...child.tx, merchant: tx.merchant } };
        out.push({ tx: tx.tx, flow: isCost ? "expense" : flowClassOf(tx.type), amountMinor: child.amountMinor, categoryId: child.categoryId, subcategoryId: child.subcategoryId, splitParentId: tx.id });
      }'''
assert a in s; s=s.replace(a,b)
a='''/** Top merchants by spending. Rows without a merchant are grouped under "Other". */
export function merchantBreakdown(leaves: LeafRow[], limit = 20): MerchantBucket[] {'''
b='''/**
 * Top merchants by spending. Rows without a merchant are grouped under
 * "Other", which is listed after the named merchants whatever its total.
 */
export function merchantBreakdown(leaves: LeafRow[], limit = 20): MerchantBucket[] {'''
assert a in s; s=s.replace(a,b)
a='''  const grand = sum([...map.values()].map((e) => e.amount));
  return [...map.entries()]
    .sort((a, b) => b[1].amount - a[1].amount)
    .slice(0, limit)
    .map(([merchant, e]) => ({'''
b='''  const grand = sum([...map.values()].map((e) => e.amount));
  const toBucket = ([merchant, e]: [string, { amount: number; count: number; categoryId: string | null; lastDate: string }]): MerchantBucket => ({'''
assert a in s; s=s.replace(a,b)
a='''      categoryId: e.categoryId,
      categoryLabel: e.categoryId ? (categoryById(e.categoryId)?.label ?? null) : null,
      lastDate: e.lastDate
    }));
}'''
b='''      categoryId: e.categoryId,
      categoryLabel: e.categoryId ? (categoryById(e.categoryId)?.label ?? null) : null,
      lastDate: e.lastDate
    });
  const named = [...map.entries()].filter(([merchant]) => merchant !== "Other").sort((a, b) => b[1].amount - a[1].amount).slice(0, limit).map(toBucket);
  const other = map.get("Other");
  return other ? [...named, toBucket(["Other", other])] : named;
}'''
assert a in s; s=s.replace(a,b)
open(p,'w').write(s)

p='src/lib/reporting/engine.test.ts'
s=open(p).read()
reps=[
 ('''    expect(custom.previous).toMatchObject({ start: "2026-02-23", end: "2026-03-04" });''','''    expect(custom.previous).toMatchObject({ start: "2026-02-22", end: "2026-03-04" });'''),
 ('''    expect(t.expenseCount).toBe(6);''','''    expect(t.expenseCount).toBe(7);'''),
 ('''    expect(merchants[0]!.merchant).toBe("DMart");
    expect(merchants[0]!.amountMinor).toBe(350000);
    expect(merchants.map((m) => m.merchant)).toContain("Other");''','''    expect(merchants[0]!.merchant).toBe("DMart");
    expect(merchants[0]!.amountMinor).toBe(350000);
    // The split inherits its parent's store; unnamed rows are listed last.
    expect(merchants.find((m) => m.merchant === "Big Bazaar")!.amountMinor).toBe(100000);
    expect(merchants[merchants.length - 1]!.merchant).toBe("Other");
    expect(merchants[merchants.length - 1]!.amountMinor).toBe(2000000 + 5000);'''),
 ('''    expect(li.recentMonthlyMinor).toBe(40000);
    expect(li.priorMonthlyMinor).toBe(0);
    expect(li.change).toBeNull();
    expect(li.drivers[0]).toMatchObject({ subcategoryId: "dining_out", changeMinor: 40000 });''','''    // Dining out once (₹1,200) plus three months of streaming (₹299 each), per month.
    expect(li.recentMonthlyMinor).toBe((120000 + 29900 * 3) / 3);
    expect(li.priorMonthlyMinor).toBe(0);
    expect(li.change).toBeNull();
    expect(li.drivers[0]).toMatchObject({ subcategoryId: "dining_out", changeMinor: 40000 });
    expect(li.drivers[1]).toMatchObject({ subcategoryId: "streaming", changeMinor: 29900 });'''),
]
for a,b in reps:
    assert a in s, a[:60]
    s=s.replace(a,b)
open(p,'w').write(s)
print("ok")
