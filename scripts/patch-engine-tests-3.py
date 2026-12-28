p='src/lib/finance/engines.test.ts'
s=open(p).read()
a='''    // Overdue looks back 30 days, so the unpaid cleanings since mid-February are included.
    expect(overview.overdue.map((o) => `${o.bill.id}@${o.dueDate}`)).toEqual(["cleaner@2026-02-21", "cleaner@2026-02-28", "cleaner@2026-03-07", "cleaner@2026-03-14"]);'''
b='''    // Overdue looks back 30 days: the unpaid cleanings since mid-February and
    // the March salary that has not been marked as received.
    expect(overview.overdue.map((o) => `${o.bill.id}@${o.dueDate}`)).toEqual(["cleaner@2026-02-21", "cleaner@2026-02-28", "salary@2026-03-01", "cleaner@2026-03-07", "cleaner@2026-03-14"]);'''
assert a in s; s=s.replace(a,b)
open(p,'w').write(s)
print("ok")
