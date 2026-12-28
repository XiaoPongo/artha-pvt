p='src/lib/budgeting/engine.test.ts'
s=open(p).read()
reps=[
 ('''    expect(status.history.map((h) => h.window.start)).toEqual(["2025-10-01", "2025-11-01", "2025-12-01", "2026-01-01", "2026-02-01"]);''',
  '''    expect(status.history.map((h) => h.window.start)).toEqual(["2025-09-01", "2025-10-01", "2025-11-01", "2025-12-01", "2026-01-01", "2026-02-01"]);'''),
 ('''    expect(budgetStatus(budget({ amountMinor: 500000, ...custom, startDate: "2026-02-01", endDate: "2026-02-28" }), rows, "2026-02-10").status).toBe("ok");''',
  '''    expect(budgetStatus(budget({ amountMinor: 700000, ...custom, startDate: "2026-02-01", endDate: "2026-02-28" }), rows, "2026-02-10").status).toBe("ok");'''),
]
for a,b in reps:
    assert a in s, a[:60]
    s=s.replace(a,b)
open(p,'w').write(s)
p='src/lib/finance/engines.test.ts'
s=open(p).read()
a='''    expect(overview.overdue.map((o) => `${o.bill.id}@${o.dueDate}`)).toEqual(["cleaner@2026-03-07", "cleaner@2026-03-14"]);'''
b='''    // Overdue looks back 30 days, so the unpaid cleanings since mid-February are included.
    expect(overview.overdue.map((o) => `${o.bill.id}@${o.dueDate}`)).toEqual(["cleaner@2026-02-21", "cleaner@2026-02-28", "cleaner@2026-03-07", "cleaner@2026-03-14"]);'''
assert a in s; s=s.replace(a,b)
open(p,'w').write(s)
print("ok")
