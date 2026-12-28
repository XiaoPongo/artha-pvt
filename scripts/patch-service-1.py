p='src/lib/transactions/service.ts'
s=open(p).read()
a='''export async function recordAudit(action: AuditAction, entity: string, entityId: string, before: unknown, after: unknown, source: TxSource | "system"): Promise<void> {
  await getDb().audit.add({ id: uid("audit"), at: now(), action, entity, entityId, source, before, after });
}'''
b='''let lastAuditAt = 0;

/**
 * Append-only local audit log. Timestamps are kept strictly increasing even
 * for writes inside the same millisecond so the log always reads in order.
 */
export async function recordAudit(action: AuditAction, entity: string, entityId: string, before: unknown, after: unknown, source: TxSource | "system"): Promise<void> {
  const at = Math.max(now(), lastAuditAt + 1);
  lastAuditAt = at;
  await getDb().audit.add({ id: uid("audit"), at, action, entity, entityId, source, before, after });
}

/** Turn optional schema fields into the explicit `null` / `[]` the ledger stores. */
function toTransaction(input: TransactionInput, id: string, stamp: number): Transaction {
  return {
    id,
    amountMinor: input.amountMinor,
    currency: input.currency,
    type: input.type,
    categoryId: input.categoryId ?? null,
    subcategoryId: input.subcategoryId ?? null,
    merchant: input.merchant ?? null,
    description: input.description,
    date: input.date,
    time: input.time ?? null,
    accountId: input.accountId,
    counterAccountId: input.counterAccountId ?? null,
    direction: input.direction ?? null,
    tags: input.tags ?? [],
    allocation: input.allocation ?? null,
    note: input.note ?? null,
    parentId: input.parentId ?? null,
    seriesId: input.seriesId ?? null,
    billId: input.billId ?? null,
    goalId: input.goalId ?? null,
    importId: input.importId ?? null,
    source: input.source,
    dedupeKey: input.dedupeKey ?? null,
    createdAt: stamp,
    updatedAt: stamp
  };
}'''
assert a in s; s=s.replace(a,b)
a='''  const stamp = now();
  const id = input.id ?? uid("tx");
  const tx: Transaction = {
    ...input,
    id,
    time: input.time ?? null,
    counterAccountId: input.counterAccountId ?? null,
    direction: input.direction ?? null,
    tags: input.tags ?? [],
    allocation: input.allocation ?? null,
    note: input.note ?? null,
    parentId: input.parentId ?? null,
    seriesId: input.seriesId ?? null,
    billId: input.billId ?? null,
    goalId: input.goalId ?? null,
    importId: input.importId ?? null,
    dedupeKey,
    createdAt: stamp,
    updatedAt: stamp
  };'''
b='''  const stamp = now();
  const id = input.id ?? uid("tx");
  const tx: Transaction = toTransaction({ ...input, dedupeKey }, id, stamp);'''
assert a in s; s=s.replace(a,b)
a='''    duplicates = detectDuplicates({ ...input, dedupeKey }, candidates);'''
b='''    duplicates = detectDuplicates(
      { type: input.type, accountId: input.accountId, amountMinor: input.amountMinor, date: input.date, description: input.description, merchant: input.merchant ?? null, dedupeKey },
      candidates
    );'''
assert a in s; s=s.replace(a,b)
a='''  const next: Transaction = { ...existing, ...parsed.data, dedupeKey, updatedAt: now() };'''
b='''  const next: Transaction = toTransaction({ ...parsed.data, dedupeKey }, id, existing.createdAt);
  next.updatedAt = now();'''
assert a in s; s=s.replace(a,b)
a='''  const children: Transaction[] = parts.map((part, i) => ({
    ...childBase,
    id: uid("tx"),'''
b='''  const children: Transaction[] = parts.map((part, i) => ({
    ...childBase,
    // Sequential ids keep the parts in the order the user entered them.
    id: `${parent.id}/${i + 1}`,'''
assert a in s; s=s.replace(a,b)
open(p,'w').write(s)
print("ok")
