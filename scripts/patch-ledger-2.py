p='src/lib/finance/ledger.ts'
s=open(p).read()
a='''export function postingsFor(tx: Transaction, accounts: Map<string, Account>): Posting[] {
  if (tx.parentId) return [];
  const amount = tx.amountMinor;'''
b='''export function postingsFor(tx: Transaction, accounts: Map<string, Account>, splitParts: Transaction[] = []): Posting[] {
  if (tx.parentId) return [];
  const amount = tx.amountMinor;'''
assert a in s; s=s.replace(a,b)
a='''    case "loan_repayment":
      return [
        { accountId: tx.accountId, deltaMinor: -amount },
        ...(tx.counterAccountId ? [{ accountId: tx.counterAccountId, deltaMinor: -amount }] : [])
      ];'''
b='''    case "loan_repayment": {
      // A repayment split into principal and interest only reduces the loan
      // by the parts that carry no expense category (the rest is a cost).
      const costMinor = sum(splitParts.filter((part) => part.categoryId).map((part) => part.amountMinor));
      const principal = amount - costMinor;
      return [
        { accountId: tx.accountId, deltaMinor: -amount },
        ...(tx.counterAccountId && principal > 0 ? [{ accountId: tx.counterAccountId, deltaMinor: -principal }] : [])
      ];
    }'''
assert a in s; s=s.replace(a,b)
a='''export function computeBalances(txs: Transaction[], accounts: Account[] | Map<string, Account>, opts: BalanceOptions = {}): Map<string, number> {
  const map = Array.isArray(accounts) ? new Map(accounts.map((a) => [a.id, a])) : accounts;
  const balances = new Map<string, number>();
  for (const account of map.values()) balances.set(account.id, account.openingMinor);
  for (const tx of filterByPeriod(txs, opts)) {
    for (const posting of postingsFor(tx, map)) {'''
b='''export function splitPartsByParent(txs: Transaction[]): Map<string, Transaction[]> {
  const map = new Map<string, Transaction[]>();
  for (const tx of txs) {
    if (!tx.parentId) continue;
    const list = map.get(tx.parentId);
    if (list) list.push(tx);
    else map.set(tx.parentId, [tx]);
  }
  return map;
}

export function computeBalances(txs: Transaction[], accounts: Account[] | Map<string, Account>, opts: BalanceOptions = {}): Map<string, number> {
  const map = Array.isArray(accounts) ? new Map(accounts.map((a) => [a.id, a])) : accounts;
  const balances = new Map<string, number>();
  for (const account of map.values()) balances.set(account.id, account.openingMinor);
  const parts = splitPartsByParent(txs);
  for (const tx of filterByPeriod(txs, opts)) {
    for (const posting of postingsFor(tx, map, parts.get(tx.id) ?? [])) {'''
assert a in s; s=s.replace(a,b)
a='''  for (const tx of txs) {
    if (tx.date < start || tx.date > end) continue;
    for (const posting of postingsFor(tx, map)) if (posting.accountId === account.id) byDate.set(tx.date, (byDate.get(tx.date) ?? 0) + posting.deltaMinor);
  }'''
b='''  const parts = splitPartsByParent(txs);
  for (const tx of txs) {
    if (tx.date < start || tx.date > end) continue;
    for (const posting of postingsFor(tx, map, parts.get(tx.id) ?? [])) if (posting.accountId === account.id) byDate.set(tx.date, (byDate.get(tx.date) ?? 0) + posting.deltaMinor);
  }'''
assert a in s; s=s.replace(a,b)
open(p,'w').write(s)
print("ok")
