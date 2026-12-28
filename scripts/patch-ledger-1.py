p='src/lib/finance/ledger.ts'
s=open(p).read()
a='''    const dayDiff = Math.abs(Date.UTC(0, 0, 0) - Date.UTC(0, 0, 0)) + Math.abs(dateOrdinal(tx.date) - dateOrdinal(candidate.date));'''
b='''    const dayDiff = Math.abs(dateOrdinal(tx.date) - dateOrdinal(candidate.date));'''
assert a in s; s=s.replace(a,b)
a='''function addDaysKey(key: string, days: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + days));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
}

'''
assert a in s; s=s.replace(a,'')
s=s.replace('addDaysKey(','addDays(')
a='''import { sum } from "./money";'''
b='''import { addDays } from "@/lib/utils/date";
import { sum } from "./money";'''
assert a in s; s=s.replace(a,b)
open(p,'w').write(s)
print("ok")
