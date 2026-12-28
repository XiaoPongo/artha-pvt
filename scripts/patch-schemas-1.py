import re
p='src/lib/validation/schemas.ts'
s=open(p).read()
n=s.count('.nullable(),')
s=s.replace('.nullable(),','.nullable().optional(),')
s=s.replace('const timeSchema = z.string().regex(/^([01]\\d|2[0-3]):[0-5]\\d$/, "Use HH:mm").nullable().optional();','const timeSchema = z.string().regex(/^([01]\\d|2[0-3]):[0-5]\\d$/, "Use HH:mm").nullable().optional();')
open(p,'w').write(s)
print(n)
