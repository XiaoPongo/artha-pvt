p='src/lib/transactions/interpreter/rules.ts'
s=open(p).read()
a='''  const hits: Array<{ kw: Keyword; index: number }> = [];
  for (const kw of KEYWORDS) {
    if (kw.weak) continue;
    const cat'''
b='''  const hits: Array<{ kw: Keyword; index: number }> = [];
  for (const kw of KEYWORDS) {
    const cat'''
assert a in s; s=s.replace(a,b,1)
a='''const RECURRING = /\\b(?:every (?:week|month|year)|monthly|weekly|yearly|annually|annual)\\b/;'''
b='''const RECURRING = /\\b(?:every (?:week|month|year)|(?:per|a) (?:week|month|year)|monthly|weekly|yearly|annually|annual)\\b/;'''
assert a in s, "recurring"; s=s.replace(a,b,1)
open(p,'w').write(s)
print("ok")
