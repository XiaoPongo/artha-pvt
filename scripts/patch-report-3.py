p='src/lib/reporting/engine.ts'
s=open(p).read()
a='''        const tx = child.tx.merchant ? child : { ...child, tx: { ...child.tx, merchant: tx.merchant } };
        out.push({ tx: tx.tx, flow: isCost ? "expense" : flowClassOf(tx.type), amountMinor: child.amountMinor, categoryId: child.categoryId, subcategoryId: child.subcategoryId, splitParentId: tx.id });'''
b='''        const part = child.tx.merchant ? child : { ...child, tx: { ...child.tx, merchant: tx.merchant } };
        out.push({ tx: part.tx, flow: isCost ? "expense" : flowClassOf(tx.type), amountMinor: child.amountMinor, categoryId: child.categoryId, subcategoryId: child.subcategoryId, splitParentId: tx.id });'''
assert a in s; s=s.replace(a,b)
open(p,'w').write(s)
print("ok")
