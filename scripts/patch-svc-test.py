p='src/lib/transactions/service.test.ts'
s=open(p).read()
a='''import { createSplit, createTransaction, deleteTransaction, detectNothing, listTransactions, updateTransaction } from "./service";

// Kept local to the test: a thin wrapper so the import list above stays honest.
export async function detectNothing() {
  return getDb().audit.count();
}
'''
b='''import { createSplit, createTransaction, deleteTransaction, listTransactions, updateTransaction } from "./service";
'''
assert a in s; s=s.replace(a,b)
open(p,'w').write(s)
print("ok")
