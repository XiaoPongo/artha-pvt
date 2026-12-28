p='src/lib/validation/schemas.ts'
s=open(p).read()
a='''    tags: z.array(z.string().trim().min(1).max(30)).max(12),'''
b='''    tags: z.array(z.string().trim().min(1).max(30)).max(12).optional(),'''
assert a in s; s=s.replace(a,b)
a='''    dedupeKey: z.string().min(1).nullable()
  })'''
b='''    dedupeKey: z.string().min(1).nullable().optional()
  })'''
assert a in s; s=s.replace(a,b)
a='''const CURRENCY_CODES = Object.keys(CURRENCIES) as [string, ...string[]];'''
b='''const CURRENCY_CODES = Object.keys(CURRENCIES) as [CurrencyCode, ...CurrencyCode[]];'''
assert a in s; s=s.replace(a,b)
a='''import { CURRENCIES } from "@/config/currencies";'''
b='''import { CURRENCIES } from "@/config/currencies";
import type { CurrencyCode } from "@/types/finance";'''
assert a in s; s=s.replace(a,b)
open(p,'w').write(s)

p='src/lib/finance/ledger.ts'
s=open(p).read()
a='''export function detectDuplicates(candidate: Pick<Transaction, "type" | "accountId" | "amountMinor" | "date" | "description" | "merchant" | "dedupeKey">, existing: Transaction[], windowDays = 3): DuplicateMatch[] {'''
b='''export function detectDuplicates(
  candidate: Pick<Transaction, "type" | "accountId" | "amountMinor" | "date" | "description" | "merchant"> & { dedupeKey?: string | null },
  existing: Transaction[],
  windowDays = 3
): DuplicateMatch[] {'''
assert a in s; s=s.replace(a,b)
open(p,'w').write(s)
print("ok")
