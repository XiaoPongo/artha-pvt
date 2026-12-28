p='src/lib/finance/bills.ts'
s=open(p).read()
a='''/** Due dates of a bill between two dates (inclusive), in order. */
export function occurrences(bill: Bill, from: string, to: string): string[] {'''
b='''/** The recurrence fields shared by bills and recurring series. */
export type ScheduleLike = Pick<Bill, "frequency" | "interval" | "dueDay" | "dueMonth" | "weekday" | "startDate" | "endDate">;

/** Due dates of a schedule between two dates (inclusive), in order. */
export function occurrences(bill: ScheduleLike, from: string, to: string): string[] {'''
assert a in s; s=s.replace(a,b)
a='''export function nextDueDate(bill: Bill, payments: BillPayment[], from: string): string | null {
  const paid = new Set(payments.filter((p) => p.billId === bill.id).map((p) => p.dueDate));'''
b='''export function nextDueDate(bill: Bill, payments: BillPayment[], from: string): string | null {
  const paid = new Set(payments.filter((p) => p.billId === bill.id).map((p) => p.dueDate));'''
assert a in s
open(p,'w').write(s)
print("ok")
