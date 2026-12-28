import re
p='src/lib/transactions/interpreter/rules.ts'
s=open(p).read()
a='(?:home|personal|car|education|vehicle|bike|gold|business) loan (?:of [\\w.]+ )?(?:sanctioned|approved|disbursed)'
b='(?:home|personal|car|education|vehicle|bike|gold|business) loan\\b.*\\b(?:sanctioned|approved|disbursed)'
assert a in s; s=s.replace(a,b)
open(p,'w').write(s)

p='src/config/categories.ts'
s=open(p).read()
a='''        "children", "son", "daughter", "baby products", "first cry", "firstcry", "mothercare"
      ]),'''
b='''        "children", "baby products", "first cry", "firstcry", "mothercare"
      ], ["son", "daughter"]),'''
assert a in s; s=s.replace(a,b)
a='"car service", "bike service", "servicing", "repair", "car repair", "bike repair",'
b='"car service", "bike service", "servicing", "car repair", "bike repair", "vehicle repair",'
assert a in s; s=s.replace(a,b)
a='"maid", "cook", "cleaning", "plumber", "electrician", "carpenter", "home repair", "repairs",'
b='"maid", "cook", "cleaning", "plumber", "electrician", "carpenter", "home repair", "repair", "repairs",'
assert a in s; s=s.replace(a,b)
a='''        "salary", "paycheck", "pay cheque", "wages", "stipend", "tankhwah", "vetan", "salary credited", "payday", "in-hand",
        "in hand", " credited"
      ], ["pay", "income"]),'''
b='''        "salary", "paycheck", "pay cheque", "wages", "stipend", "tankhwah", "vetan", "salary credited", "payday", "in-hand",
        "in hand", " credited", "salary advance", "advance from work"
      ], ["pay", "income", "advance"]),'''
assert a in s; s=s.replace(a,b)
open(p,'w').write(s)
print("ok")
