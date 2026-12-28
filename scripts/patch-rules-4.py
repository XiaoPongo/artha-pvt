p='src/config/merchants.ts'
s=open(p).read()
a='  { match: ["debit card"], name: "Debit card", type: "savings" },'
b='  { match: ["debit card"], name: "Debit card", type: "savings" },\n  { match: ["demat", "broker", "mutual fund", "groww", "zerodha", "coin", "kuvera"], name: "Investment", type: "investment" },'
assert a in s; s=s.replace(a,b)
open(p,'w').write(s)
print("ok")
