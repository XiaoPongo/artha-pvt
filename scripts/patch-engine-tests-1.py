p='src/lib/budgeting/engine.test.ts'
s=open(p).read()
reps=[
 ('''    expect(previousWindows(budget({ amountMinor: 1 }), anchor, 2).map((w) => w.start)).toEqual(["2026-02-01", "2026-01-01"]);''',
  '''    expect(previousWindows(budget({ amountMinor: 1 }), anchor, 2).map((w) => w.start)).toEqual(["2026-01-01", "2026-02-01"]);'''),
 ('''    expect(status.history[0]).toMatchObject({ window: { start: "2026-02-01" }, spentMinor: 200000, limitMinor: 500000 });''',
  '''    expect(status.history.map((h) => h.window.start)).toEqual(["2025-10-01", "2025-11-01", "2025-12-01", "2026-01-01", "2026-02-01"]);
    expect(status.history.find((h) => h.window.start === "2026-02-01")).toMatchObject({ spentMinor: 200000, limitMinor: 500000 });'''),
 ('''  tx("expense", 350000, "2026-03-03", "food", { allocation: "Home" }),''',
  '''  tx("expense", 350000, "2026-03-03", "food", { subcategoryId: "groceries", allocation: "Home" }),'''),
 ('''    expect(budgetStatus(budget({ amountMinor: 1, ...custom, startDate: "2026-02-01", endDate: "2026-02-28" }), rows, "2026-02-10").status).toBe("ok");''',
  '''    expect(budgetStatus(budget({ amountMinor: 500000, ...custom, startDate: "2026-02-01", endDate: "2026-02-28" }), rows, "2026-02-10").status).toBe("ok");'''),
]
for a,b in reps:
    assert a in s, a[:60]
    s=s.replace(a,b)
open(p,'w').write(s)

p='src/lib/finance/engines.test.ts'
s=open(p).read()
reps=[
 ('''    expect(nextDueDate(rent, [], anchor)).toBe("2026-03-01");''',
  '''    // The earliest unpaid due date on or after the given day.
    expect(nextDueDate(rent, [], anchor)).toBe("2026-04-01");
    expect(nextDueDate(rent, [], "2026-02-15")).toBe("2026-03-01");'''),
 ('''    expect(overview.upcoming.map((o) => `${o.bill.id}@${o.dueDate}`)).toEqual(["cleaner@2026-03-21", "cleaner@2026-03-28"]);''',
  '''    expect(overview.upcoming.map((o) => `${o.bill.id}@${o.dueDate}`)).toEqual(["cleaner@2026-03-21", "cleaner@2026-03-28", "rent@2026-04-01", "salary@2026-04-01"]);'''),
 ('''    // Rent (1 Apr) and tuition (5 Apr) fall due within 30 days; insurance is due in June.
    expect(overview.nextPaymentsMinor).toBe(1800000 + 4500);''',
  '''    // Rent (1 Apr), the cleaner (weekly) and tuition (5 Apr) fall due within
    // 30 days; insurance is due in June and salary is income, not a commitment.
    expect(overview.nextPaymentsMinor).toBe(1800000 + 4500 + 3000);'''),
 ('''    expect(monthsToTarget(100000, 0, 10000, 0.12)).toBeLessThan(10);''',
  '''    expect(monthsToTarget(100000, 95000, 1000, 0)).toBe(5);
    expect(monthsToTarget(100000, 95000, 1000, 0.12)).toBeLessThan(5);'''),
]
for a,b in reps:
    assert a in s, a[:60]
    s=s.replace(a,b)
open(p,'w').write(s)
print("ok")
