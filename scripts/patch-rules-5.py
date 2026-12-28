p='src/config/merchants.ts'
s=open(p).read()
a='  type: "cash" | "wallet" | "credit_card" | "savings" | "current" | null;'
b='  type: "cash" | "wallet" | "credit_card" | "savings" | "current" | "investment" | null;'
assert a in s; s=s.replace(a,b); open(p,'w').write(s)

p='src/config/categories.ts'
s=open(p).read()
lines=s.split('\n')
# line 386 (1-indexed) holds `], ["profit"])` for business; drop the weak profit there
i=385
assert lines[i].strip()=='], ["profit"])', lines[i]
lines[i]=lines[i].replace('["profit"]','[]')
open(p,'w').write('\n'.join(lines))

p='src/lib/transactions/interpreter/types.ts'
s=open(p).read()
a='export type AmbiguityKind ='
assert a in s
s=s.replace(a,'export type AmbiguityKind = "split" | ',1)
open(p,'w').write(s)

p='src/lib/transactions/interpreter/rules.ts'
s=open(p).read()
a='''function findMerchant(text: string): { name: string; span: Span } | null {'''
b='''/** Every distinct category that matches, so a multi-purpose input can be flagged for splitting. */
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

function findMerchant(text: string): { name: string; span: Span } | null {'''
assert a in s; s=s.replace(a,b,1)
a='''  if (!amount && type !== "unclear") {'''
b='''  // "2000 for rent and food": two different purposes and no verb, so ask
  // whether to split instead of silently filing the whole amount under one.
  if (type === "expense" && category && !EXPENSE_VERB.test(rest)) {
    const parents = findAllCategories(rest, "expense");
    if (parents.length >= 2) {
      ambiguity = "split";
      const names = parents.map((p) => categoryById(p.categoryId)?.label ?? p.categoryId);
      question = `Should this be split between ${names.slice(0, 3).join(" and ")}, or does it belong to one of them?`;
    }
  }
  if (!amount && type !== "unclear") {'''
assert a in s; s=s.replace(a,b,1)
open(p,'w').write(s)
print("ok")
