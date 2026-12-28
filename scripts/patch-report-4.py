p='src/lib/reporting/engine.ts'
s=open(p).read()
a='''        const part = child.tx.merchant ? child : { ...child, tx: { ...child.tx, merchant: tx.merchant } };
        out.push({ tx: part.tx, flow: isCost ? "expense" : flowClassOf(tx.type), amountMinor: child.amountMinor, categoryId: child.categoryId, subcategoryId: child.subcategoryId, splitParentId: tx.id });'''
b='''        const merchant = child.merchant ?? tx.merchant;
        const part = merchant === child.merchant ? child : { ...child, merchant };
        out.push({ tx: part, flow: isCost ? "expense" : flowClassOf(tx.type), amountMinor: child.amountMinor, categoryId: child.categoryId, subcategoryId: child.subcategoryId, splitParentId: tx.id });'''
assert a in s; s=s.replace(a,b)
open(p,'w').write(s)
print("ok")
