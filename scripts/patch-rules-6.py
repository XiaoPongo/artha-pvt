p='src/lib/transactions/interpreter/rules.ts'
s=open(p).read()
a='''/** Every distinct category that matches, so a multi-purpose input can be flagged for splitting. */
function findAllCategories(text: string, kind: "expense" | "income"): Keyword[] {
  const found = new Map<string, Keyword>();
  for (const kw of KEYWORDS) {
    if (kw.weak) continue;
    const cat = CATEGORIES.find((c) => c.id === kw.categoryId);
    if (!cat || cat.kind !== kind) continue;
    if (!found.has(kw.categoryId) && keywordAt(text, kw.keyword) !== -1) found.set(kw.categoryId, kw);
  }
  return [...found.values()];
}
'''
b='''/**
 * Distinct categories whose keyword is joined to another category's keyword by
 * a connector ("rent and food"), so a multi-purpose input can be offered as a
 * split. Collisions inside one phrase ("ice cream", "flight book") do not count.
 */
function findSplitCandidates(text: string, kind: "expense" | "income"): Keyword[] {
  const hits: Array<{ kw: Keyword; index: number }> = [];
  for (const kw of KEYWORDS) {
    if (kw.weak) continue;
    const cat = CATEGORIES.find((c) => c.id === kw.categoryId);
    if (!cat || cat.kind !== kind) continue;
    const index = keywordAt(text, kw.keyword);
    if (index !== -1) hits.push({ kw, index });
  }
  const connector = /\\b(?:and|aur|or|ya|plus|\\+)\\b/;
  const found = new Map<string, Keyword>();
  for (const a of hits) {
    for (const b of hits) {
      if (a.kw.categoryId === b.kw.categoryId || a.index === b.index) continue;
      const [lo, hi] = a.index < b.index ? [a, b] : [b, a];
      const between = text.slice(lo.index + lo.kw.keyword.length, hi.index);
      if (!connector.test(between)) continue;
      found.set(a.kw.categoryId, a.kw);
      found.set(b.kw.categoryId, b.kw);
    }
  }
  return [...found.values()];
}
'''
assert a in s; s=s.replace(a,b,1)
a='''  if (type === "expense" && category && !EXPENSE_VERB.test(rest)) {
    const parents = findAllCategories(rest, "expense");'''
b='''  if (type === "expense" && category && !EXPENSE_VERB.test(rest)) {
    const parents = findSplitCandidates(rest, "expense");'''
assert a in s; s=s.replace(a,b,1)
open(p,'w').write(s)

p='scripts/debug-rules.mts'
s=open(p).read()
a='''                ? score.ambiguityOk === false
                : false;'''
b='''                ? score.ambiguityOk === false
                : filter === "recurring"
                  ? score.recurringOk === false
                  : filter === "all"
                    ? score.valid === false || score.typeOk === false || score.amountOk === false || score.categoryOk === false || score.dateOk === false || score.recurringOk === false || score.ambiguityOk === false || score.ambiguityFalseAlarm
                    : false;'''
assert a in s; s=s.replace(a,b,1)
open(p,'w').write(s)
print("ok")
