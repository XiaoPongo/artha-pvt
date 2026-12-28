p='src/lib/reporting/engine.test.ts'
s=open(p).read()
a='''    const valuations = [{ id: "v1", accountId: "bank", date: "2026-02-28", valueMinor: 1, createdAt: 0, note: null }];
    void valuations;
'''
assert a in s; s=s.replace(a,'')
s=s.replace('it("tracks month-end net worth with manual valuations and virtual goals"','it("tracks month-end net worth including virtual goals"')
open(p,'w').write(s)
print("ok")
