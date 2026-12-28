p='src/types/finance.ts'
s=open(p).read()
a='''  strategy: BudgetStrategy;
  rollover: boolean;'''
b='''  strategy: BudgetStrategy;
  /** For savings-first budgets: the amount set aside before any spending. */
  savingsMinor: number | null;
  rollover: boolean;'''
assert a in s; s=s.replace(a,b)
open(p,'w').write(s)

p='src/lib/validation/schemas.ts'
s=open(p).read()
a='''    strategy: z.enum(["simple", "zero_based", "savings_first"]),
    rollover: z.boolean(),'''
b='''    strategy: z.enum(["simple", "zero_based", "savings_first"]),
    savingsMinor: z.number().int().min(0).nullable().optional(),
    rollover: z.boolean(),'''
assert a in s; s=s.replace(a,b)
open(p,'w').write(s)

p='src/lib/transactions/service.ts'
s=open(p).read()
a='''    tags: parentInput.tags ?? [],
    allocation: "split",
    note: parentInput.note ?? null,'''
b='''    tags: parentInput.tags ?? [],
    allocation: parentInput.allocation ?? null,
    note: parentInput.note ?? null,'''
assert a in s; s=s.replace(a,b)
open(p,'w').write(s)
print("ok")
