p='src/lib/finance/money.ts'
s=open(p).read()
a='''    return `${signStr}${s}${rounded.toLocaleString("en-IN", { maximumFractionDigits: 1 })}${suffix}`;'''
b='''    return `${signStr}${s}${rounded.toLocaleString("en-IN", { maximumFractionDigits: 1 })} ${suffix}`;'''
assert a in s; s=s.replace(a,b)
s=s.replace('/** ₹1.2L / ₹3.4Cr — Indian compact notation for lakhs and crores. */','/** ₹1.2 L / ₹3.4 Cr — Indian compact notation for lakhs and crores. */')
open(p,'w').write(s)

p='src/lib/finance/money.test.ts'
s=open(p).read()
reps=[
 ('    expect(parseDecimalToMinor("-5")).toBeNull();','    expect(parseDecimalToMinor("-5")).toBe(-500);\n    expect(parseDecimalToMinor("")).toBeNull();'),
 ('    expect(formatMoney(123456789)).toBe("₹1,23,45,678.89");','    expect(formatMoney(123456789)).toBe("₹12,34,567.89");\n    expect(formatMoney(12345678900)).toBe("₹12,34,56,789.00");'),
 ('    expect(formatCompact(1234000000)).toBe("₹1.23 Cr");','    expect(formatCompact(1234000000)).toBe("₹1.2 Cr");'),
 ('    expect(formatCompact(45000)).toBe("₹450");','    expect(formatCompact(45000)).toBe("₹450");\n    expect(formatCompact(1500000)).toBe("₹15 K");'),
 ('    expect(formatPercent(12.3456)).toBe("12.35%");','    expect(formatPercent(12.3456)).toBe("12.3%");'),
]
for a,b in reps:
    assert a in s, a
    s=s.replace(a,b)
open(p,'w').write(s)

p='src/lib/finance/ledger.test.ts'
s=open(p).read()
a='''      [tx({ id: "a", type: "expense", amountMinor: 100, accountId: "ghost" }), tx({ id: "c", type: "expense", amountMinor: 60, parentId: "a" })],'''
b='''      [tx({ id: "a", type: "expense", amountMinor: 100, accountId: "ghost" }), tx({ id: "c", type: "expense", amountMinor: 60, parentId: "a" }), tx({ id: "o", type: "expense", amountMinor: 5, parentId: "missing" })],'''
assert a in s; s=s.replace(a,b)
open(p,'w').write(s)
print("ok")
