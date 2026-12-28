p='src/lib/transactions/interpreter/resolve.ts'
s=open(p).read()
a='''  const p = phrase.trim().toLowerCase().replace(/[.,]+$/, "");'''
b='''  const p = phrase.trim().toLowerCase().replace(/[.,]+$/, "").replace(/^(?:on\\s+)?(?:the\\s+)/, "");'''
assert a in s; s=s.replace(a,b)
open(p,'w').write(s)
p='src/lib/transactions/interpreter/rules.test.ts'
s=open(p).read()
a='''    expect(parseWithRules("Bought a car for 12.5 lakh", ctx).amountMinor).toBe(1250000000);'''
b='''    expect(parseWithRules("Bought a car for 12.5 lakh", ctx).amountMinor).toBe(125000000);'''
assert a in s; s=s.replace(a,b)
open(p,'w').write(s)
print("ok")
